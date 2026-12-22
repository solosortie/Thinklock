#!/usr/bin/env python3
"""ThinkLock AWAKE agent for macOS (runs via LaunchAgent).

Plays synthesized ThinkLock WAV tones via afplay, spawns caffeinate while
ringing or within the final 60s before a scheduled alarm, and publishes
heartbeat status to ~/Library/Application Support/ThinkLock/wake-status.json.
Note: waking a fully sleeping Mac on schedule requires pmset with admin rights.
"""
import argparse
import json
import math
import os
import shutil
import signal
import struct
import subprocess
import sys
import tempfile
import time
import wave
from pathlib import Path

DATA = Path.home() / "Library/Application Support/ThinkLock"
SCHEDULE_FILE = DATA / "schedule.json"
DISMISS_FILE = DATA / "dismiss.json"
STATUS_FILE = DATA / "wake-status.json"
PID_FILE = DATA / "wake.pid"

GRACE_MS = 15 * 60 * 1000
RING_MAX_SEC = 10 * 60
KEEP_AWAKE_WINDOW_SEC = 60

TONES = {
    "sunrise": ([(392.0, 0.0, 1.0), (493.88, 0.19, 1.0), (587.33, 0.38, 1.0), (783.99, 0.57, 1.1)], 2.1),
    "twinbell": ([(2093.0 if i % 2 == 0 else 1760.0, i * 0.055, 0.09) for i in range(16)], 1.4),
    "chime": ([(1046.5, 0.0, 1.25), (783.99, 0.42, 1.25)], 2.0),
    "pulse": ([(987.77, i * 0.14, 0.09) for i in range(4)], 1.1),
}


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


def extract_events(schedule_data, now_ms=None):
    if not isinstance(schedule_data, dict):
        return []
    now_ms = int(time.time() * 1000) if now_ms is None else int(now_ms)
    settings = schedule_data.get("settings") if isinstance(schedule_data.get("settings"), dict) else {}
    default_tone = settings.get("tone") if settings.get("tone") in TONES else "sunrise"
    events = []
    for a in (schedule_data.get("alarms") or [])[:100]:
        if isinstance(a, dict) and a.get("enabled") and isinstance(a.get("nextAt"), (int, float)):
            if a["nextAt"] > now_ms - GRACE_MS:
                tone = a.get("tone") if a.get("tone") in TONES else default_tone
                events.append((int(a["nextAt"]), f"a-{a.get('id')}-{int(a['nextAt'])}", str(a.get("label") or "Alarm")[:80], tone))
    for s in (schedule_data.get("snoozes") or [])[:50]:
        if isinstance(s, dict) and isinstance(s.get("at"), (int, float)) and s["at"] > now_ms - GRACE_MS:
            tone = s.get("tone") if s.get("tone") in TONES else default_tone
            events.append((int(s["at"]), f"s-{s.get('id')}-{int(s['at'])}", str(s.get("label") or "Snoozed alarm")[:80], tone))
    timer = schedule_data.get("timer")
    if isinstance(timer, dict) and timer.get("status") == "running" and isinstance(timer.get("endAt"), (int, float)):
        if timer["endAt"] > now_ms - GRACE_MS:
            events.append((int(timer["endAt"]), f"t-{int(timer['endAt'])}", "Timer finished", default_tone))
    events.sort(key=lambda x: x[0])
    return events


def write_status(active: bool, next_wake_ms=None, ringing=None):
    try:
        DATA.mkdir(parents=True, exist_ok=True)
        tmp = STATUS_FILE.with_suffix(".tmp")
        tmp.write_text(
            json.dumps({
                "active": active,
                "sleepCapable": False,
                "pid": os.getpid(),
                "updatedAt": int(time.time() * 1000),
                "nextWakeAt": next_wake_ms,
                "ringing": ringing,
                "backend": "launchagent-caffeinate",
            }),
            encoding="utf-8",
        )
        tmp.replace(STATUS_FILE)
    except OSError:
        pass


def dismissed_since(since_ms):
    try:
        d = json.loads(DISMISS_FILE.read_text(encoding="utf-8"))
        return d.get("at", 0) >= since_ms
    except (OSError, json.JSONDecodeError):
        return False


def main():
    parser = argparse.ArgumentParser(description="ThinkLock AWAKE macOS agent")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        print(json.dumps({
            "afplay": bool(shutil.which("afplay")),
            "caffeinate": bool(shutil.which("caffeinate")),
            "pmset": bool(shutil.which("pmset")),
        }))
        return

    if sys.platform != "darwin":
        sys.exit("macos_wake.py runs on macOS only.")

    DATA.mkdir(parents=True, exist_ok=True)
    PID_FILE.write_text(str(os.getpid()), encoding="utf-8")
    running = True
    handled = {}
    caffeinate_proc = None

    def ensure_caffeinate(enable: bool):
        nonlocal caffeinate_proc
        if enable:
            if caffeinate_proc is None or caffeinate_proc.poll() is not None:
                caff = shutil.which("caffeinate")
                if caff:
                    caffeinate_proc = subprocess.Popen(
                        [caff, "-i", "-s", "-t", str(RING_MAX_SEC + KEEP_AWAKE_WINDOW_SEC)],
                        stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                    )
        else:
            if caffeinate_proc and caffeinate_proc.poll() is None:
                caffeinate_proc.terminate()
            caffeinate_proc = None

    def stop_handler(*_):
        nonlocal running
        running = False

    signal.signal(signal.SIGTERM, stop_handler)
    signal.signal(signal.SIGINT, stop_handler)

    def ring(label: str, tone: str, volume: int):
        started_ms = int(time.time() * 1000)
        afplay = shutil.which("afplay")
        ensure_caffeinate(True)
        write_status(True, ringing=label)
        try:
            with tempfile.TemporaryDirectory(prefix="thinklock-") as tmpdir:
                wav_path = Path(tmpdir) / "alarm.wav"
                write_wav(wav_path, tone, volume)
                deadline = time.time() + RING_MAX_SEC
                while running and time.time() < deadline and not dismissed_since(started_ms - 2000):
                    if afplay:
                        proc = subprocess.Popen([afplay, str(wav_path)], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                        while proc.poll() is None:
                            if not running or dismissed_since(started_ms - 2000):
                                proc.terminate()
                                return
                            time.sleep(0.25)
                    else:
                        time.sleep(1.5)
                    time.sleep(0.35)
        finally:
            ensure_caffeinate(False)

    write_status(True, next_wake_ms=None)
    try:
        while running:
            try:
                data = json.loads(SCHEDULE_FILE.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                data = {}
            settings = data.get("settings") if isinstance(data.get("settings"), dict) else {}
            volume = int(settings.get("volume", 80)) if isinstance(settings.get("volume"), (int, float)) else 80
            volume = max(10, min(100, volume))
            now_ms = int(time.time() * 1000)
            cutoff = now_ms - GRACE_MS * 2
            handled = {k: v for k, v in handled.items() if v >= cutoff}
            events = [ev for ev in extract_events(data, now_ms) if ev[1] not in handled]
            if not events:
                ensure_caffeinate(False)
                write_status(True, next_wake_ms=None)
                time.sleep(4)
                continue
            at_ms, key, label, tone = events[0]
            wait_sec = (at_ms - now_ms) / 1000.0
            if wait_sec <= 0:
                handled[key] = now_ms
                ring(label, tone, volume)
            else:
                ensure_caffeinate(wait_sec <= KEEP_AWAKE_WINDOW_SEC)
                write_status(True, next_wake_ms=at_ms)
                time.sleep(min(4.0, max(0.5, wait_sec)))
    finally:
        ensure_caffeinate(False)
        write_status(False)
        try:
            if PID_FILE.exists() and PID_FILE.read_text(encoding="utf-8").strip() == str(os.getpid()):
                PID_FILE.unlink()
        except OSError:
            pass


if __name__ == "__main__":
    main()
