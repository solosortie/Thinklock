#!/usr/bin/env python3
"""ThinkLock launcher, local sync server, and installer for Linux, Windows and macOS.
Needs Python 3.8+.

    python3 thinklock.py install [--autostart]
    python3 thinklock.py                        (open the app)
    python3 thinklock.py --browser              (force Chromium app mode)
    python3 thinklock.py borderless [--undo]    (KDE Plasma: toggle KWin borderless rule)
    python3 thinklock.py uninstall
"""
import functools
import getpass
import http.server
import importlib.util
import json
import os
import platform as py_platform
import plistlib
import secrets
import shlex
import shutil
import struct
import subprocess
import sys
import time
import urllib.request
import webbrowser
from pathlib import Path

PORT = int(os.environ.get("THINKLOCK_PORT", "4188"))
URL = f"http://127.0.0.1:{PORT}/"
ALLOWED_HOSTS = {f"127.0.0.1:{PORT}", f"localhost:{PORT}"}
ALLOWED_ORIGINS = {f"http://127.0.0.1:{PORT}", f"http://localhost:{PORT}"}

HOME = Path.home()
HERE = Path(__file__).resolve().parent
WINDOWS = sys.platform == "win32"
MAC = sys.platform == "darwin"
LINUX = not (WINDOWS or MAC)

if WINDOWS:
    DATA = Path(os.environ.get("LOCALAPPDATA", HOME / "AppData/Local")) / "ThinkLock"
elif MAC:
    DATA = HOME / "Library/Application Support/ThinkLock"
else:
    DATA = Path(os.environ.get("XDG_DATA_HOME", HOME / ".local/share")) / "thinklock"
SHARE = DATA.parent

SCHEDULE_FILE = DATA / "schedule.json"
DISMISS_FILE = DATA / "dismiss.json"
LINUX_STATUS_FILE = Path("/run/thinklockd/status.json")
LINUX_SERVICE_FILE = Path("/etc/systemd/system/thinklockd.service")
LOCAL_STATUS_FILE = DATA / "wake-status.json"
MAX_BODY_BYTES = 256 * 1024

SESSION_TOKEN = secrets.token_urlsafe(24)


def web_root():
    for candidate in (HERE / "web", HERE / "dist"):
        if (candidate / "index.html").is_file():
            return candidate
    sys.exit("No built app found. Run: npm install && npm run build")


def atomic_write_json(path: Path, payload: dict):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    if LINUX or MAC:
        try:
            os.chmod(tmp, 0o600)
        except OSError:
            pass
    for attempt in range(2):
        try:
            tmp.replace(path)
            return
        except PermissionError:
            if attempt == 0 and WINDOWS:
                time.sleep(0.05)
                continue
            raise


def resolve_system_dir() -> Path:
    for candidate in (DATA / "system", HERE / "system"):
        if candidate.is_dir():
            return candidate
    return DATA / "system"


def resolve_shell_script() -> Path:
    for candidate in (DATA / "desktop_shell.py", HERE / "desktop_shell.py"):
        if candidate.is_file():
            return candidate
    return HERE / "desktop_shell.py"


def detect_qt_shell() -> str:
    """Return 'PySide6', 'PyQt6', or '' depending on WebEngine availability."""
    if not resolve_shell_script().is_file():
        return ""
    for lib in ("PySide6", "PyQt6"):
        try:
            if (
                importlib.util.find_spec(lib)
                and importlib.util.find_spec(f"{lib}.QtWebEngineWidgets")
                and importlib.util.find_spec(f"{lib}.QtWebChannel")
            ):
                return lib
        except (ImportError, ModuleNotFoundError, ValueError):
            continue
    return ""


def _parse_linux_distro() -> str:
    os_release = Path("/etc/os-release")
    try:
        info = {}
        for line in os_release.read_text(encoding="utf-8", errors="replace").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            info[k] = v.strip().strip('"').strip("'")
        pretty = info.get("PRETTY_NAME") or info.get("NAME") or ""
        if len(pretty) > 28 and info.get("NAME"):
            ver = info.get("VERSION_ID", "")
            return f"{info['NAME']} {ver}".strip()
        return pretty or "Linux"
    except OSError:
        return "Linux"


def detect_os_label(has_systemd: bool = False) -> str:
    if LINUX:
        distro = _parse_linux_distro()
        init = "systemd" if has_systemd else "no systemd"
        return f"{distro} · {init}"
    if WINDOWS:
        try:
            winver = sys.getwindowsversion()
            win_name = "Windows 11" if winver.build >= 22000 else f"Windows {py_platform.release()}"
            return f"{win_name} (build {winver.build})"
        except AttributeError:
            return f"Windows {py_platform.release()}".strip()
    mac_ver = py_platform.mac_ver()[0]
    return f"macOS {mac_ver}".strip() if mac_ver else "macOS"


def detect_audio_tool() -> str:
    if WINDOWS:
        return "winsound"
    if MAC:
        return "afplay"
    for name in ("pw-play", "paplay", "aplay"):
        if shutil.which(name):
            return name
    return ""


def detect_rtc_path() -> str:
    if not LINUX:
        return ""
    for candidate in ("/dev/rtc0", "/dev/rtc"):
        if Path(candidate).exists():
            return candidate
    return ""


def is_kde_plasma() -> bool:
    if not LINUX:
        return False
    desktop = (os.environ.get("XDG_CURRENT_DESKTOP", "") + " " + os.environ.get("DESKTOP_SESSION", "")).lower()
    return "kde" in desktop or "plasma" in desktop or bool(shutil.which("kwriteconfig6"))


def detect_host_capabilities():
    platform_id = "windows" if WINDOWS else "darwin" if MAC else "linux"
    has_systemd = bool(LINUX and shutil.which("systemctl"))
    os_label = detect_os_label(has_systemd)
    sys_dir = resolve_system_dir()
    audio_tool = detect_audio_tool()
    rtc_path = detect_rtc_path()
    qt_shell = detect_qt_shell()
    kde = is_kde_plasma()

    if LINUX:
        install_script = sys_dir / "install-wake.sh"
        uninstall_script = sys_dir / "uninstall-wake.sh"
        script_exists = install_script.is_file()
        install_cmd = f"sudo {shlex.quote(str(install_script))}"
        status_cmd = "sudo systemctl status thinklockd"
        uninstall_cmd = f"sudo {shlex.quote(str(uninstall_script))}"
        service_file = str(LINUX_SERVICE_FILE)
        supported = has_systemd
        can_one_click = bool(has_systemd and script_exists and shutil.which("pkexec"))
        shell_install_cmd = "sudo pacman -S --needed python-pyqt6-webengine"
    elif WINDOWS:
        install_script = sys_dir / "install-windows.ps1"
        uninstall_script = sys_dir / "uninstall-windows.ps1"
        script_exists = install_script.is_file()
        install_cmd = f'powershell -ExecutionPolicy Bypass -File "{install_script}"'
        status_cmd = "Get-ScheduledTask -TaskName ThinkLockAwake"
        uninstall_cmd = f'powershell -ExecutionPolicy Bypass -File "{uninstall_script}"'
        service_file = "Task Scheduler: ThinkLockAwake"
        supported = True
        can_one_click = bool(script_exists)
        shell_install_cmd = "pip install PySide6"
    else:
        install_script = sys_dir / "install-macos.sh"
        uninstall_script = sys_dir / "uninstall-macos.sh"
        script_exists = install_script.is_file()
        install_cmd = f"bash {shlex.quote(str(install_script))}"
        status_cmd = "launchctl list | grep local.thinklock.awake"
        uninstall_cmd = f"bash {shlex.quote(str(uninstall_script))}"
        service_file = str(HOME / "Library/LaunchAgents/local.thinklock.awake.plist")
        supported = True
        can_one_click = bool(script_exists)
        shell_install_cmd = "pip3 install PySide6"

    return {
        "serverManaged": True,
        "platform": platform_id,
        "osLabel": os_label,
        "hasSystemd": has_systemd,
        "supported": supported,
        "canOneClick": can_one_click,
        "audioTool": audio_tool,
        "rtcPath": rtc_path,
        "shellAvailable": bool(qt_shell),
        "shellLib": qt_shell,
        "shellInstallCmd": shell_install_cmd,
        "isKde": kde,
        "dataDir": str(DATA),
        "scheduleFile": str(SCHEDULE_FILE),
        "serviceFile": service_file,
        "installScript": str(install_script),
        "uninstallScript": str(uninstall_script),
        "scriptExists": script_exists,
        "installCmd": install_cmd,
        "statusCmd": status_cmd,
        "uninstallCmd": uninstall_cmd,
        "launcherCmd": "py thinklock.py" if WINDOWS else "python3 thinklock.py",
    }


def read_wake_status():
    base = detect_host_capabilities()
    base.update({
        "active": False,
        "sleepCapable": False,
        "nextWakeAt": None,
        "ringing": None,
        "backend": None,
    })
    status_path = LINUX_STATUS_FILE if LINUX else LOCAL_STATUS_FILE
    try:
        raw = json.loads(status_path.read_text(encoding="utf-8"))
        updated = raw.get("updatedAt", 0)
        fresh = (int(time.time() * 1000) - updated) < 20_000
        base["active"] = bool(raw.get("active") and fresh)
        base["sleepCapable"] = bool(raw.get("sleepCapable", LINUX or WINDOWS) and base["active"])
        base["nextWakeAt"] = raw.get("nextWakeAt")
        base["ringing"] = raw.get("ringing")
        base["backend"] = raw.get("backend")
    except (OSError, json.JSONDecodeError, ValueError):
        pass
    return base


def _run_awake_action(action: str):
    """Run strictly fixed OS installer or uninstaller scripts (never accepts client args)."""
    sys_dir = resolve_system_dir()
    if LINUX:
        script = sys_dir / ("install-wake.sh" if action == "install" else "uninstall-wake.sh")
        if not script.is_file():
            return False, f"Missing script: {script}"
        pkexec = shutil.which("pkexec")
        if not pkexec:
            return False, "pkexec not found. Run the command below in your terminal."
        bash = shutil.which("bash") or "/usr/bin/bash"
        cmd = [pkexec, bash, str(script)]
        if action == "install":
            cmd += ["--user", getpass.getuser()]
    elif WINDOWS:
        script = sys_dir / ("install-windows.ps1" if action == "install" else "uninstall-windows.ps1")
        if not script.is_file():
            return False, f"Missing script: {script}"
        cmd = ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(script)]
    else:
        script = sys_dir / ("install-macos.sh" if action == "install" else "uninstall-macos.sh")
        if not script.is_file():
            return False, f"Missing script: {script}"
        cmd = ["/bin/bash", str(script)]

    try:
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=90)
        out = (res.stdout or res.stderr or "").strip()
        if res.returncode == 0:
            return True, out or ("ThinkLock AWAKE enabled." if action == "install" else "ThinkLock AWAKE removed.")
        # pkexec cancelled returns 126 or 127
        if LINUX and res.returncode in (126, 127):
            return False, "Permission prompt cancelled."
        return False, out.splitlines()[-1] if out else f"Command exited with status {res.returncode}."
    except subprocess.TimeoutExpired:
        return False, "Timed out waiting for setup."
    except OSError as exc:
        return False, str(exc)


def apply_kwin_borderless_rule(remove: bool = False):
    """Add or remove a KWin borderless rule for ThinkLock's Chromium app window."""
    if not LINUX:
        return False, "KDE window rules apply to Linux KDE Plasma only."
    kwrite = shutil.which("kwriteconfig6") or shutil.which("kwriteconfig5")
    if not kwrite:
        return False, "kwriteconfig6 not found."

    group = "thinklock-frameless"
    if remove:
        # Mark rule disabled cleanly via kwriteconfig
        subprocess.run([kwrite, "--file", "kwinrulesrc", "--group", group, "--key", "noborder", "false"], check=False)
        subprocess.run([kwrite, "--file", "kwinrulesrc", "--group", group, "--key", "noborderrule", "0"], check=False)
    else:
        settings = {
            "Description": "ThinkLock borderless window",
            "wmclass": "chrome-127.0.0.1__-Default|thinklock",
            "wmclasscomplete": "false",
            "wmclassmatch": "3",  # regex match
            "noborder": "true",
            "noborderrule": "2",  # force
        }
        for key, val in settings.items():
            subprocess.run([kwrite, "--file", "kwinrulesrc", "--group", group, "--key", key, val], check=False)
        # Ensure rule group is registered inside [General] rules= list
        kread = shutil.which("kreadconfig6") or shutil.which("kreadconfig5")
        existing = ""
        if kread:
            existing = subprocess.run(
                [kread, "--file", "kwinrulesrc", "--group", "General", "--key", "rules"],
                capture_output=True, text=True
            ).stdout.strip()
        groups = [g.strip() for g in existing.split(",") if g.strip()]
        if group not in groups:
            groups.append(group)
            subprocess.run([kwrite, "--file", "kwinrulesrc", "--group", "General", "--key", "rules", ",".join(groups)], check=False)
            subprocess.run([kwrite, "--file", "kwinrulesrc", "--group", "General", "--key", "count", str(len(groups))], check=False)

    qdbus = shutil.which("qdbus6") or shutil.which("qdbus")
    if qdbus:
        subprocess.run([qdbus, "org.kde.KWin", "/KWin", "reconfigure"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    msg = "KDE borderless rule removed." if remove else "KDE borderless rule applied. Use Alt+Drag to move (or install QtWebEngine for sky dragging + rounded corners)."
    return True, msg



def write_system_clipboard(text: str):
    """Copy text using native OS clipboard tools as a fallback for restricted webviews."""
    candidates = []
    if WINDOWS:
        candidates.append(["clip"])
    elif MAC:
        candidates.append(["pbcopy"])
    else:
        if os.environ.get("WAYLAND_DISPLAY") and shutil.which("wl-copy"):
            candidates.append(["wl-copy"])
        if shutil.which("xclip"):
            candidates.append(["xclip", "-selection", "clipboard"])
        if shutil.which("xsel"):
            candidates.append(["xsel", "--clipboard", "--input"])
        if shutil.which("wl-copy") and ["wl-copy"] not in candidates:
            candidates.append(["wl-copy"])

    data = text.encode("utf-16-le") if WINDOWS else text.encode("utf-8")
    for cmd in candidates:
        if not shutil.which(cmd[0]):
            continue
        try:
            res = subprocess.run(cmd, input=data, capture_output=True, timeout=5)
            if res.returncode == 0:
                return True, f"Copied via {cmd[0]}"
        except (OSError, subprocess.TimeoutExpired):
            continue
    return False, "No system clipboard helper available."


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".css": "text/css",
        ".svg": "image/svg+xml",
        ".webmanifest": "application/manifest+json",
    }

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def _send_json(self, code: int, payload: dict):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _is_same_origin(self, require_token: bool = False) -> bool:
        host = (self.headers.get("Host") or "").lower()
        if host not in ALLOWED_HOSTS:
            return False
        origin = self.headers.get("Origin")
        if origin and origin.lower() not in ALLOWED_ORIGINS:
            return False
        fetch_site = (self.headers.get("Sec-Fetch-Site") or "").lower()
        if fetch_site == "cross-site":
            return False
        if require_token:
            token = self.headers.get("X-ThinkLock-Token") or ""
            if not secrets.compare_digest(token, SESSION_TOKEN):
                return False
        return True

    def _read_json_body(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            return None
        if length <= 0 or length > MAX_BODY_BYTES:
            return None
        try:
            return json.loads(self.rfile.read(length).decode("utf-8"))
        except (OSError, UnicodeDecodeError, json.JSONDecodeError):
            return None

    def _route(self):
        return self.path.split("?", 1)[0]

    def do_GET(self):
        route = self._route()
        if route == "/api/session":
            if not self._is_same_origin(require_token=False):
                self._send_json(403, {"ok": False, "error": "Forbidden"})
                return
            self._send_json(200, {"token": SESSION_TOKEN})
            return
        if route == "/api/wake-status":
            if not self._is_same_origin(require_token=False):
                self._send_json(403, {"ok": False, "error": "Forbidden"})
                return
            self._send_json(200, read_wake_status())
            return
        super().do_GET()

    def do_POST(self):
        route = self._route()
        if route in ("/api/schedule", "/api/dismiss", "/api/copy", "/api/awake/install", "/api/awake/uninstall", "/api/window-rule"):
            # Sensitive routes strictly require session token
            needs_token = route in ("/api/copy", "/api/awake/install", "/api/awake/uninstall", "/api/window-rule")
            if not self._is_same_origin(require_token=needs_token):
                self._send_json(403, {"ok": False, "error": "Blocked cross-origin request"})
                return

        if route == "/api/schedule":
            data = self._read_json_body()
            if not isinstance(data, dict):
                self._send_json(400, {"ok": False, "error": "Invalid JSON"})
                return
            data["syncedAt"] = int(time.time() * 1000)
            try:
                atomic_write_json(SCHEDULE_FILE, data)
            except OSError as exc:
                self._send_json(500, {"ok": False, "error": str(exc)})
                return
            self._send_json(200, {"ok": True, "wake": read_wake_status()})
            return

        if route == "/api/dismiss":
            try:
                atomic_write_json(DISMISS_FILE, {"at": int(time.time() * 1000)})
            except OSError as exc:
                self._send_json(500, {"ok": False, "error": str(exc)})
                return
            self._send_json(200, {"ok": True})
            return

        if route == "/api/copy":
            body = self._read_json_body()
            text = body.get("text") if isinstance(body, dict) else None
            if not isinstance(text, str) or len(text) > 65_536:
                self._send_json(400, {"ok": False, "error": "Invalid text"})
                return
            ok, msg = write_system_clipboard(text)
            self._send_json(200 if ok else 500, {"ok": ok, "message": msg})
            return

        if route == "/api/awake/install":
            ok, message = _run_awake_action("install")
            self._send_json(200 if ok else 500, {"ok": ok, "message": message, "wake": read_wake_status()})
            return

        if route == "/api/awake/uninstall":
            ok, message = _run_awake_action("uninstall")
            self._send_json(200 if ok else 500, {"ok": ok, "message": message, "wake": read_wake_status()})
            return

        if route == "/api/window-rule":
            body = self._read_json_body() or {}
            ok, message = apply_kwin_borderless_rule(remove=bool(body.get("remove")))
            self._send_json(200 if ok else 500, {"ok": ok, "message": message})
            return

        self._send_json(404, {"ok": False, "error": "Not found"})

    def log_message(self, *args):
        pass


def serve():
    handler = functools.partial(Handler, directory=str(web_root()))
    http.server.ThreadingHTTPServer(("127.0.0.1", PORT), handler).serve_forever()


def is_serving():
    try:
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with opener.open(URL, timeout=1) as response:
            return b"<title>ThinkLock</title>" in response.read(4096)
    except OSError:
        return False


def start_server():
    if is_serving():
        return
    options = {"stdin": subprocess.DEVNULL, "stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL}
    if WINDOWS:
        options["creationflags"] = subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP
    else:
        options["start_new_session"] = True
    subprocess.Popen([sys.executable, str(Path(__file__).resolve()), "serve"], **options)
    for _ in range(50):
        time.sleep(0.1)
        if is_serving():
            return
    sys.exit(f"Could not start on port {PORT}. Is something else using it? Try THINKLOCK_PORT=4190.")


def find_browser():
    if WINDOWS:
        roots = [os.environ.get(k) for k in ("PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA")]
        tails = [
            "Google/Chrome/Application/chrome.exe",
            "BraveSoftware/Brave-Browser/Application/brave.exe",
            "Microsoft/Edge/Application/msedge.exe",
        ]
        paths = [Path(r) / t for t in tails for r in roots if r]
    elif MAC:
        names = ["Google Chrome", "Chromium", "Brave Browser", "Microsoft Edge"]
        paths = [base / f"{n}.app/Contents/MacOS/{n}" for n in names for base in (Path("/Applications"), HOME / "Applications")]
    else:
        names = ["chromium", "google-chrome-stable", "brave", "brave-browser", "vivaldi-stable", "microsoft-edge-stable", "chromium-browser"]
        paths = [Path(p) for p in map(shutil.which, names) if p]
    return next((str(p) for p in paths if p.is_file()), None)


def open_app(force_browser: bool = False):
    start_server()
    if not force_browser and detect_qt_shell():
        shell = resolve_shell_script()
        icon = DATA / "web/icons/thinklock-256.png"
        if not icon.is_file():
            icon = web_root() / "icons/thinklock-256.png"
        options = {"stdin": subprocess.DEVNULL, "stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL}
        if WINDOWS:
            options["creationflags"] = subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP
        else:
            options["start_new_session"] = True
        subprocess.Popen([sys.executable, str(shell), URL, str(DATA), str(icon)], **options)
        return

    browser = find_browser()
    if not browser:
        print("No Chromium-based browser found, opening in your default browser instead.")
        webbrowser.open(URL)
        return
    flags = [
        f"--app={URL}",
        f"--user-data-dir={DATA / 'profile'}",
        "--class=thinklock",
        "--window-size=436,744",
        "--no-first-run",
        "--no-default-browser-check",
        "--autoplay-policy=no-user-gesture-required",
        "--disable-background-timer-throttling",
        "--disable-renderer-backgrounding",
        "--disable-backgrounding-occluded-windows",
    ]
    subprocess.Popen([browser, *flags], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


# ---------- install ----------
def shortcut_paths():
    if WINDOWS:
        programs = Path(os.environ["APPDATA"]) / "Microsoft/Windows/Start Menu/Programs"
        return programs / "ThinkLock.lnk", programs / "Startup/ThinkLock.lnk"
    if MAC:
        return HOME / "Applications/ThinkLock.app", HOME / "Library/LaunchAgents/local.thinklock.plist"
    config = Path(os.environ.get("XDG_CONFIG_HOME", HOME / ".config"))
    return SHARE / "applications/thinklock.desktop", config / "autostart/thinklock.desktop"


def copy_platform_system_files():
    """Copy the wake backend matching the host OS plus the desktop shell."""
    src_dir = HERE / "system"
    dst_dir = DATA / "system"
    if src_dir.is_dir() and src_dir.resolve() != dst_dir.resolve():
        shutil.rmtree(dst_dir, ignore_errors=True)
        dst_dir.mkdir(parents=True, exist_ok=True)
        if WINDOWS:
            files = ("windows_wake.py", "install-windows.ps1", "install-windows.bat", "uninstall-windows.ps1")
        elif MAC:
            files = ("macos_wake.py", "install-macos.sh", "uninstall-macos.sh")
        else:
            files = ("thinklockd.py", "install-wake.sh", "uninstall-wake.sh")
        for name in files:
            src = src_dir / name
            if src.is_file():
                dst = dst_dir / name
                shutil.copy2(src, dst)
                if not WINDOWS:
                    os.chmod(dst, 0o755)

    shell_src = HERE / "desktop_shell.py"
    shell_dst = DATA / "desktop_shell.py"
    if shell_src.is_file() and shell_src.resolve() != shell_dst.resolve():
        shutil.copy2(shell_src, shell_dst)
        if not WINDOWS:
            os.chmod(shell_dst, 0o755)


def install_linux(entry, autostart, want_autostart):
    for size in (16, 32, 48, 64, 128, 256, 512):
        target = SHARE / f"icons/hicolor/{size}x{size}/apps/thinklock.png"
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(DATA / f"web/icons/thinklock-{size}.png", target)
    scalable = SHARE / "icons/hicolor/scalable/apps/thinklock.svg"
    scalable.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy(DATA / "web/favicon.svg", scalable)

    command = HOME / ".local/bin/thinklock"
    command.parent.mkdir(parents=True, exist_ok=True)
    command.write_text(f"#!/bin/sh\nexec python3 {shlex.quote(str(DATA / 'thinklock.py'))} \"$@\"\n")
    command.chmod(0o755)

    wm_class = "thinklock" if detect_qt_shell() else "chrome-127.0.0.1__-Default"
    desktop = (
        "[Desktop Entry]\nType=Application\nName=ThinkLock\nComment=Alarm, timer and stopwatch\n"
        f'Exec="{command}"\nIcon=thinklock\nTerminal=false\nCategories=Utility;Clock;\n'
        f"StartupWMClass={wm_class}\n"
    )
    for path in [entry] + ([autostart] if want_autostart else []):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(desktop)
    for refresh in ("kbuildsycoca6", "update-desktop-database"):
        if shutil.which(refresh):
            args = [str(entry.parent)] if refresh == "update-desktop-database" else []
            subprocess.run([refresh, *args], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def install_mac(app, agent, want_autostart):
    macos, resources = app / "Contents/MacOS", app / "Contents/Resources"
    macos.mkdir(parents=True, exist_ok=True)
    resources.mkdir(parents=True, exist_ok=True)
    run = macos / "ThinkLock"
    run.write_text(f"#!/bin/sh\nexec {shlex.quote(sys.executable)} {shlex.quote(str(DATA / 'thinklock.py'))}\n")
    run.chmod(0o755)
    chunks = b""
    for kind, size in ((b"ic07", 128), (b"ic08", 256), (b"ic09", 512)):
        png = (DATA / f"web/icons/thinklock-{size}.png").read_bytes()
        chunks += kind + struct.pack(">I", len(png) + 8) + png
    (resources / "thinklock.icns").write_bytes(b"icns" + struct.pack(">I", len(chunks) + 8) + chunks)
    info = {
        "CFBundleName": "ThinkLock",
        "CFBundleIdentifier": "local.thinklock",
        "CFBundleExecutable": "ThinkLock",
        "CFBundleIconFile": "thinklock",
        "CFBundlePackageType": "APPL",
    }
    (app / "Contents/Info.plist").write_bytes(plistlib.dumps(info))
    if want_autostart:
        agent.parent.mkdir(parents=True, exist_ok=True)
        agent.write_bytes(plistlib.dumps({"Label": "local.thinklock", "ProgramArguments": [str(run)], "RunAtLoad": True}))


def install_windows(entry, autostart, want_autostart):
    pythonw = Path(sys.executable).with_name("pythonw.exe")
    target = pythonw if pythonw.exists() else Path(sys.executable)
    quote = lambda value: "'" + str(value).replace("'", "''") + "'"
    for link in [entry] + ([autostart] if want_autostart else []):
        link.parent.mkdir(parents=True, exist_ok=True)
        script = (
            f"$s = (New-Object -ComObject WScript.Shell).CreateShortcut({quote(link)}); "
            f"$s.TargetPath = {quote(target)}; "
            f"$s.Arguments = {quote(chr(34) + str(DATA / 'thinklock.py') + chr(34))}; "
            f"$s.IconLocation = {quote(DATA / 'web/icons/thinklock.ico')}; $s.Save()"
        )
        subprocess.run(["powershell", "-NoProfile", "-Command", script], check=True)


def install(want_autostart):
    source = web_root()
    if source != DATA / "web":
        shutil.rmtree(DATA / "web", ignore_errors=True)
        shutil.copytree(source, DATA / "web")
        shutil.copy(Path(__file__).resolve(), DATA / "thinklock.py")
    copy_platform_system_files()
    entry, autostart = shortcut_paths()
    setup = install_windows if WINDOWS else install_mac if MAC else install_linux
    setup(entry, autostart, want_autostart)
    print(f"ThinkLock installed. Open it from your app menu{' (also starts at login)' if want_autostart else ''}.")
    if not detect_qt_shell():
        caps = detect_host_capabilities()
        print(f"Tip: for a frameless rounded draggable card window, install QtWebEngine: {caps['shellInstallCmd']}")
    if LINUX and shutil.which("systemctl"):
        print("Open Settings > AWAKE inside ThinkLock, or run:")
        print(f"  sudo {shlex.quote(str(DATA / 'system/install-wake.sh'))}")
    elif WINDOWS:
        print("Open Settings > AWAKE inside ThinkLock, or run:")
        print(f'  powershell -ExecutionPolicy Bypass -File "{DATA / "system/install-windows.ps1"}"')
    elif MAC:
        print("Open Settings > AWAKE inside ThinkLock, or run:")
        print(f"  bash {shlex.quote(str(DATA / 'system/install-macos.sh'))}")


def uninstall():
    for path in shortcut_paths():
        if path.is_dir():
            shutil.rmtree(path)
        elif path.exists():
            path.unlink()
    if LINUX:
        for icon in SHARE.glob("icons/hicolor/*/apps/thinklock.*"):
            icon.unlink()
        command = HOME / ".local/bin/thinklock"
        if command.exists():
            command.unlink()
    shutil.rmtree(DATA / "web", ignore_errors=True)
    shutil.rmtree(DATA / "system", ignore_errors=True)
    if (DATA / "desktop_shell.py").exists():
        (DATA / "desktop_shell.py").unlink()
    print(f"Removed. Your alarms are still in {DATA / 'profile'}; delete that folder to erase them.")


if __name__ == "__main__":
    args = sys.argv[1:]
    action = args[0] if args and not args[0].startswith("-") else "open"
    if action == "open":
        open_app(force_browser="--browser" in args)
    elif action == "serve":
        serve()
    elif action == "install":
        install("--autostart" in args)
    elif action == "borderless":
        ok, msg = apply_kwin_borderless_rule(remove="--undo" in args)
        print(msg)
        sys.exit(0 if ok else 1)
    elif action == "uninstall":
        uninstall()
    else:
        sys.exit(__doc__)
