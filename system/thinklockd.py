#!/usr/bin/env python3
"""ThinkLock AWAKE service for Linux (runs as root under systemd).

Wakes the laptop from suspend (lid closed included) for each scheduled alarm,
snooze, or running timer, holds a systemd-logind inhibitor lock while waking
and ringing so a closed lid does not re-suspend the machine, and plays the
alarm tone through the user's audio session (PipeWire / PulseAudio / ALSA).

All files read from the user's data folder are treated as untrusted input.
"""
import argparse
import ctypes
import ctypes.util
import json
import math
import os
import pwd
import select
import shutil
import signal
import stat
import struct
import subprocess
import sys
import tempfile
import time
import wave
from pathlib import Path

GRACE_SEC = 15 * 60
EARLY_SEC = 20
RING_MAX_SEC = 10 * 60
POLL_INTERVAL_SEC = 4
MAX_JSON_BYTES = 256 * 1024

CLOCK_REALTIME_ALARM = 8
TFD_CLOEXEC = 0o2000000
TFD_TIMER_ABSTIME = 1

STATUS_DIR = Path("/run/thinklockd")
STATUS_FILE = STATUS_DIR / "status.json"

TONES = {
    "sunrise": ([(392.0, 0.0, 1.0), (493.88, 0.19, 1.0), (587.33, 0.38, 1.0), (783.99, 0.57, 1.1)], 2.1),
    "twinbell": ([(2093.0 if i % 2 == 0 else 1760.0, i * 0.055, 0.09) for i in range(16)], 1.4),
    "chime": ([(1046.5, 0.0, 1.25), (783.99, 0.42, 1.25)], 2.0),
    "pulse": ([(987.77, i * 0.14, 0.09) for i in range(4)], 1.1),
}


class _Timespec(ctypes.Structure):
    _fields_ = [("tv_sec", ctypes.c_long), ("tv_nsec", ctypes.c_long)]


class _Itimerspec(ctypes.Structure):
    _fields_ = [("it_interval", _Timespec), ("it_value", _Timespec)]


def _load_libc():
    name = ctypes.util.find_library("c") or "libc.so.6"
    libc = ctypes.CDLL(name, use_errno=True)
    libc.timerfd_create.argtypes = [ctypes.c_int, ctypes.c_int]
    libc.timerfd_create.restype = ctypes.c_int
    libc.timerfd_settime.argtypes = [
        ctypes.c_int,
        ctypes.c_int,
        ctypes.POINTER(_Itimerspec),
        ctypes.POINTER(_Itimerspec),
    ]
    libc.timerfd_settime.restype = ctypes.c_int
    return libc


def create_alarm_timerfd():
    """Return (libc, fd) for CLOCK_REALTIME_ALARM timerfd, or (None, None) if unavailable."""
    try:
        libc = _load_libc()
        fd = libc.timerfd_create(CLOCK_REALTIME_ALARM, TFD_CLOEXEC)
        if fd < 0:
            return None, None
        return libc, fd
    except OSError:
        return None, None


def arm_timerfd(libc, fd, epoch_sec):
    if libc is None or fd is None:
        return False
    spec = _Itimerspec()
    if epoch_sec is not None:
        spec.it_value.tv_sec = max(1, int(epoch_sec))
        spec.it_value.tv_nsec = 0
    return libc.timerfd_settime(fd, TFD_TIMER_ABSTIME, ctypes.byref(spec), None) == 0


def read_untrusted_json(path: Path, expected_uid: int):
    """Safely read a regular JSON file owned by expected_uid without following symlinks."""
    try:
        flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
        fd = os.open(str(path), flags)
    except OSError:
        return None
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode):
            return None
        if expected_uid is not None and st.st_uid != expected_uid:
            return None
        if st.st_size > MAX_JSON_BYTES:
            return None
        raw = os.read(fd, MAX_JSON_BYTES + 1)
        if len(raw) > MAX_JSON_BYTES:
            return None
        data = json.loads(raw.decode("utf-8"))
        return data if isinstance(data, dict) else None
    except (OSError, UnicodeDecodeError, json.JSONDecodeError):
        return None
    finally:
        os.close(fd)


def extract_events(schedule_data, now_ms=None):
    """Extract sorted upcoming/due wake events from schedule JSON."""
    if not isinstance(schedule_data, dict):
        return []
    now_ms = int(time.time() * 1000) if now_ms is None else int(now_ms)
    settings = schedule_data.get("settings") if isinstance(schedule_data.get("settings"), dict) else {}
    default_tone = settings.get("tone") if settings.get("tone") in TONES else "sunrise"
    events = []

    alarms = schedule_data.get("alarms")
    if isinstance(alarms, list):
        for a in alarms[:100]:
            if not isinstance(a, dict) or not a.get("enabled"):
                continue
            next_at = a.get("nextAt")
            if isinstance(next_at, (int, float)) and next_at > now_ms - GRACE_SEC * 1000:
                tone = a.get("tone") if a.get("tone") in TONES else default_tone
                label = str(a.get("label") or "Alarm")[:80]
                events.append({
                    "key": f"a-{a.get('id')}-{int(next_at)}",
                    "at": int(next_at),
                    "label": label,
                    "tone": tone,
                })

    snoozes = schedule_data.get("snoozes")
    if isinstance(snoozes, list):
        for s in snoozes[:50]:
            if not isinstance(s, dict):
                continue
            at = s.get("at")
            if isinstance(at, (int, float)) and at > now_ms - GRACE_SEC * 1000:
                tone = s.get("tone") if s.get("tone") in TONES else default_tone
                label = str(s.get("label") or "Snoozed alarm")[:80]
                events.append({
                    "key": f"s-{s.get('id')}-{int(at)}",
                    "at": int(at),
                    "label": label,
                    "tone": tone,
                })

    timer = schedule_data.get("timer")
    if isinstance(timer, dict) and timer.get("status") == "running":
        end_at = timer.get("endAt")
        if isinstance(end_at, (int, float)) and end_at > now_ms - GRACE_SEC * 1000:
            events.append({
                "key": f"t-{int(end_at)}",
                "at": int(end_at),
                "label": "Timer finished",
                "tone": default_tone,
            })

    events.sort(key=lambda e: e["at"])
    return events


def write_wav(path: Path, tone: str, volume_pct: int = 80):
    notes, total = TONES.get(tone, TONES["sunrise"])
    rate = 44100
    n_samples = int(rate * total)
    vol = max(0.05, min(1.0, volume_pct / 100.0))
    buf = [0.0] * n_samples

    for freq, start, length in notes:
        i0 = max(0, int(start * rate))
        i1 = min(n_samples, int((start + length) * rate))
        dur = max(1, i1 - i0)
        attack = max(1, int(0.02 * rate))
        for i in range(i0, i1):
            t = (i - i0) / rate
            env = min(1.0, (i - i0) / attack) * math.exp(-3.2 * (i - i0) / dur)
            buf[i] += math.sin(2.0 * math.pi * freq * t) * env * 0.35 * vol

    frames = bytearray()
    for sample in buf:
        clamped = max(-0.95, min(0.95, sample))
        frames += struct.pack("<h", int(clamped * 32767))

    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(rate)
        wf.writeframes(bytes(frames))


def candidate_players():
    players = []
    for name in ("pw-play", "paplay", "aplay"):
        found = shutil.which(name)
        if found:
            players.append((name, found))
    return players


def play_as_user(wav_path: Path, pw_entry, player=None):
    if player is None:
        players = candidate_players()
        if not players:
            return None
        player = players[0]
    name, binary = player
    runtime_dir = f"/run/user/{pw_entry.pw_uid}"
    env = {
        "PATH": "/usr/local/bin:/usr/bin:/bin",
        "HOME": pw_entry.pw_dir,
        "USER": pw_entry.pw_name,
        "XDG_RUNTIME_DIR": runtime_dir,
    }
    bus = Path(runtime_dir) / "bus"
    if bus.exists():
        env["DBUS_SESSION_BUS_ADDRESS"] = f"unix:path={bus}"
    cmd = [binary, "-q", str(wav_path)] if name == "aplay" else [binary, str(wav_path)]

    def demote():
        try:
            os.initgroups(pw_entry.pw_name, pw_entry.pw_gid)
        except OSError:
            os.setgid(pw_entry.pw_gid)
        os.setuid(pw_entry.pw_uid)

    try:
        return subprocess.Popen(
            cmd,
            env=env,
            preexec_fn=demote if os.geteuid() == 0 else None,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    except OSError:
        return None


def start_inhibitor(reason="ThinkLock alarm ringing"):
    inhibit = shutil.which("systemd-inhibit")
    if not inhibit:
        return None
    try:
        return subprocess.Popen(
            [
                inhibit,
                "--what=handle-lid-switch:sleep:idle",
                "--who=ThinkLock",
                f"--why={reason}",
                "--mode=block",
                "sleep",
                str(RING_MAX_SEC + EARLY_SEC + 30),
            ],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    except OSError:
        return None


def write_status(active: bool, next_wake_ms=None, ringing_label=None, backend="timerfd-alarm", sleep_capable=True):
    try:
        STATUS_DIR.mkdir(parents=True, exist_ok=True)
        os.chmod(STATUS_DIR, 0o755)
        tmp = STATUS_DIR / "status.json.tmp"
        payload = {
            "active": active,
            "sleepCapable": sleep_capable,
            "pid": os.getpid(),
            "updatedAt": int(time.time() * 1000),
            "nextWakeAt": next_wake_ms,
            "ringing": ringing_label,
            "backend": backend,
        }
        tmp.write_text(json.dumps(payload), encoding="utf-8")
        os.chmod(tmp, 0o644)
        tmp.replace(STATUS_FILE)
    except OSError:
        pass


class ThinkLockDaemon:
    def __init__(self, username: str):
        self.pw = pwd.getpwnam(username)
        self.data_dir = Path(self.pw.pw_dir) / ".local/share/thinklock"
        self.schedule_file = self.data_dir / "schedule.json"
        self.dismiss_file = self.data_dir / "dismiss.json"
        self.handled = {}
        self.running = True
        self.stop_ring_flag = False
        self.reload_flag = False
        self.libc, self.tfd = create_alarm_timerfd()
        self.backend = "timerfd-alarm" if self.tfd is not None else "poll-fallback"
        self.sleep_capable = self.tfd is not None

    def _prune_handled(self, now_ms: int):
        cutoff = now_ms - GRACE_SEC * 2000
        self.handled = {k: ts for k, ts in self.handled.items() if ts >= cutoff}

    def _dismissed_since(self, since_ms: int) -> bool:
        data = read_untrusted_json(self.dismiss_file, self.pw.pw_uid)
        if not data:
            return False
        at = data.get("at")
        return isinstance(at, (int, float)) and at >= since_ms

    def _play_burst(self, wav_path: Path, started_ms: int) -> bool:
        players = candidate_players()
        if not players:
            time.sleep(1.5)
            return True
        for player in players:
            t0 = time.monotonic()
            proc = play_as_user(wav_path, self.pw, player=player)
            if not proc:
                continue
            while proc.poll() is None:
                if not self.running or self.stop_ring_flag or self._dismissed_since(started_ms - 2000):
                    proc.terminate()
                    return False
                time.sleep(0.25)
            if proc.returncode == 0 or (time.monotonic() - t0) > 0.6:
                return True
        time.sleep(1.0)
        return True

    def _ring(self, event, volume: int):
        self.stop_ring_flag = False
        started_ms = int(time.time() * 1000)
        inhibitor = start_inhibitor(f"Alarm: {event['label']}")
        write_status(True, next_wake_ms=None, ringing_label=event["label"], backend=self.backend, sleep_capable=self.sleep_capable)

        with tempfile.TemporaryDirectory(prefix="thinklock-") as tmpdir:
            os.chmod(tmpdir, 0o755)
            wav_path = Path(tmpdir) / "alarm.wav"
            write_wav(wav_path, event["tone"], volume)
            os.chmod(wav_path, 0o644)

            deadline = time.time() + RING_MAX_SEC
            while self.running and not self.stop_ring_flag and time.time() < deadline:
                if self._dismissed_since(started_ms - 2000):
                    break
                if not self._play_burst(wav_path, started_ms):
                    break
                time.sleep(0.35)

        if inhibitor and inhibitor.poll() is None:
            inhibitor.terminate()
            try:
                inhibitor.wait(timeout=2)
            except subprocess.TimeoutExpired:
                inhibitor.kill()

    def run(self):
        signal.signal(signal.SIGTERM, lambda *_: setattr(self, "running", False))
        signal.signal(signal.SIGINT, lambda *_: setattr(self, "running", False))
        signal.signal(signal.SIGHUP, lambda *_: setattr(self, "reload_flag", True))
        signal.signal(signal.SIGUSR1, lambda *_: setattr(self, "stop_ring_flag", True))

        write_status(True, next_wake_ms=None, ringing_label=None, backend=self.backend, sleep_capable=self.sleep_capable)

        while self.running:
            self.reload_flag = False
            data = read_untrusted_json(self.schedule_file, self.pw.pw_uid)
            settings = data.get("settings", {}) if isinstance(data, dict) else {}
            volume = int(settings.get("volume", 80)) if isinstance(settings.get("volume"), (int, float)) else 80
            volume = max(10, min(100, volume))

            now_ms = int(time.time() * 1000)
            self._prune_handled(now_ms)
            events = [e for e in extract_events(data, now_ms) if e["key"] not in self.handled]

            due = [e for e in events if e["at"] <= now_ms]
            if due:
                ev = due[0]
                self.handled[ev["key"]] = now_ms
                self._ring(ev, volume)
                continue

            next_ev = events[0] if events else None
            if next_ev:
                wake_sec = max(time.time() + 1, next_ev["at"] / 1000.0 - EARLY_SEC)
                arm_timerfd(self.libc, self.tfd, wake_sec)
                write_status(True, next_wake_ms=next_ev["at"], ringing_label=None, backend=self.backend, sleep_capable=self.sleep_capable)

                until_alarm = next_ev["at"] / 1000.0 - time.time()
                if 0 < until_alarm <= EARLY_SEC + 2:
                    inh = start_inhibitor("Preparing scheduled alarm")
                    end_wait = time.time() + min(until_alarm, EARLY_SEC + 2)
                    while self.running and not self.reload_flag and time.time() < end_wait:
                        time.sleep(0.25)
                    if inh and inh.poll() is None:
                        inh.terminate()
                        try:
                            inh.wait(timeout=2)
                        except subprocess.TimeoutExpired:
                            inh.kill()
                    continue
            else:
                arm_timerfd(self.libc, self.tfd, None)
                write_status(True, next_wake_ms=None, ringing_label=None, backend=self.backend, sleep_capable=self.sleep_capable)

            if self.tfd is not None:
                rlist, _, _ = select.select([self.tfd], [], [], POLL_INTERVAL_SEC)
                if rlist:
                    try:
                        os.read(self.tfd, 8)
                    except OSError:
                        pass
            else:
                time.sleep(POLL_INTERVAL_SEC)

        write_status(False, next_wake_ms=None, ringing_label=None, backend=self.backend, sleep_capable=self.sleep_capable)
        if self.tfd is not None:
            os.close(self.tfd)


def main():
    parser = argparse.ArgumentParser(description="ThinkLock AWAKE Linux service")
    parser.add_argument("--user", help="Linux username whose ThinkLock alarms to wake for")
    parser.add_argument("--self-test", action="store_true", help="Check RTC alarm timerfd and audio tools")
    args = parser.parse_args()
    if args.self_test:
        _, fd = create_alarm_timerfd()
        players = [name for name, _ in candidate_players()]
        inhibit = bool(shutil.which("systemd-inhibit"))
        if fd is not None:
            os.close(fd)
        print(json.dumps({
            "timerfdAlarm": fd is not None,
            "audioPlayers": players,
            "systemdInhibit": inhibit,
        }))
        sys.exit(0 if (fd is not None or inhibit) else 1)
    if not args.user:
        parser.error("--user is required")
    ThinkLockDaemon(args.user).run()


if __name__ == "__main__":
    main()
