#!/usr/bin/env python3
"""Frameless, rounded, draggable desktop card shell for ThinkLock.

Uses PySide6 or PyQt6 with QtWebEngine if installed:
  - Arch Linux: sudo pacman -S --needed python-pyqt6-webengine
  - Windows / macOS: pip install PySide6

Drag from the top bar or empty sky area; resize from the bottom-right corner.
"""
import json
import sys
from pathlib import Path

try:
    from PySide6 import QtCore, QtGui, QtWebChannel, QtWebEngineCore, QtWebEngineWidgets, QtWidgets
    QT_LIB = "PySide6"
    Slot = QtCore.Slot
    Signal = QtCore.Signal
except ImportError:
    try:
        from PyQt6 import QtCore, QtGui, QtWebChannel, QtWebEngineCore, QtWebEngineWidgets, QtWidgets
        QT_LIB = "PyQt6"
        Slot = QtCore.pyqtSlot
        Signal = QtCore.pyqtSignal
    except ImportError:
        sys.exit("QtWebEngine not found. Install python-pyqt6-webengine (Arch) or PySide6 (pip).")

QWebEngineView = QtWebEngineWidgets.QWebEngineView
QWebEnginePage = QtWebEngineCore.QWebEnginePage
QWebEngineProfile = QtWebEngineCore.QWebEngineProfile
QWebEngineScript = QtWebEngineCore.QWebEngineScript
QWebEngineSettings = QtWebEngineCore.QWebEngineSettings
QWebChannel = QtWebChannel.QWebChannel
Qt = QtCore.Qt


def _load_window_state(state_path: Path) -> dict:
    try:
        return json.loads(state_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}


def _save_window_state(state_path: Path, data: dict):
    try:
        state_path.parent.mkdir(parents=True, exist_ok=True)
        state_path.write_text(json.dumps(data), encoding="utf-8")
    except OSError:
        pass


class ThinkLockPage(QWebEnginePage):
    def javaScriptConsoleMessage(self, level, message, lineNumber, sourceID):
        if level == QWebEnginePage.JavaScriptConsoleMessageLevel.ErrorMessageLevel:
            print(f"[ThinkLock JS] {sourceID}:{lineNumber}: {message}", file=sys.stderr, flush=True)


class ThinkLockBridge(QtCore.QObject):
    pinChanged = Signal(bool)

    def __init__(self, window, state_path: Path, initial_pin: bool = False):
        super().__init__(window)
        self._window = window
        self._state_path = state_path
        self._pinned = initial_pin
        self._drag_offset = None

    @Slot(int, int, result=bool)
    def startDrag(self, screen_x: int, screen_y: int) -> bool:
        """Start native OS move if supported; otherwise arm coordinate drag fallback."""
        self._drag_offset = None
        handle = self._window.windowHandle()
        if handle is not None and hasattr(handle, "startSystemMove"):
            if handle.startSystemMove():
                return True
        pos = self._window.pos()
        self._drag_offset = (screen_x - pos.x(), screen_y - pos.y())
        return False

    @Slot(int, int)
    def moveDrag(self, screen_x: int, screen_y: int):
        if self._drag_offset is None:
            return
        ox, oy = self._drag_offset
        self._window.move(int(screen_x - ox), int(screen_y - oy))

    @Slot()
    def endDrag(self):
        self._drag_offset = None
        if sys.platform != "linux":
            pos = self._window.pos()
            state = _load_window_state(self._state_path)
            state.update({"x": pos.x(), "y": pos.y(), "pinned": self._pinned})
            _save_window_state(self._state_path, state)

    @Slot()
    def startResize(self):
        handle = self._window.windowHandle()
        if handle is not None and hasattr(handle, "startSystemResize"):
            edges = Qt.Edge.RightEdge | Qt.Edge.BottomEdge
            handle.startSystemResize(edges)

    @Slot()
    def minimize(self):
        QtCore.QTimer.singleShot(0, self._window.showMinimized)

    @Slot()
    def closeWindow(self):
        def _do_close():
            self._window.close()
            QtWidgets.QApplication.quit()
        QtCore.QTimer.singleShot(0, _do_close)

    @Slot(result=bool)
    def togglePin(self) -> bool:
        self._pinned = not self._pinned
        try:
            self._window.setWindowFlag(Qt.WindowType.WindowStaysOnTopHint, self._pinned)
        except Exception:
            flags = self._window.windowFlags()
            if self._pinned:
                flags |= Qt.WindowType.WindowStaysOnTopHint
            else:
                flags &= ~Qt.WindowType.WindowStaysOnTopHint
            self._window.setWindowFlags(flags)
        self._window.show()
        self._window.raise_()
        self._window.activateWindow()
        self.pinChanged.emit(self._pinned)
        state = _load_window_state(self._state_path)
        state["pinned"] = self._pinned
        _save_window_state(self._state_path, state)
        return self._pinned

    @Slot(result=bool)
    def isPinned(self) -> bool:
        return self._pinned

    @Slot(str, result=bool)
    def copyText(self, text: str) -> bool:
        try:
            cb = QtWidgets.QApplication.clipboard()
            cb.setText(text, QtGui.QClipboard.Mode.Clipboard)
            return True
        except Exception as exc:
            print(f"[ThinkLock clipboard] {exc}", file=sys.stderr, flush=True)
            return False


class ThinkLockWindow(QtWidgets.QWidget):
    def __init__(self, url: str, data_dir: Path, icon_path: Path):
        super().__init__()
        self._state_path = data_dir / "window.json"
        saved = _load_window_state(self._state_path)
        pinned = bool(saved.get("pinned", False))

        self.setObjectName("ThinkLockCardWindow")
        self.setWindowTitle("ThinkLock")
        flags = Qt.WindowType.FramelessWindowHint | Qt.WindowType.Window
        if pinned:
            flags |= Qt.WindowType.WindowStaysOnTopHint
        self.setWindowFlags(flags)
        self.setAttribute(Qt.WidgetAttribute.WA_TranslucentBackground, True)

        if icon_path.is_file():
            self.setWindowIcon(QtGui.QIcon(str(icon_path)))

        layout = QtWidgets.QVBoxLayout(self)
        layout.setContentsMargins(0, 0, 0, 0)
        layout.setSpacing(0)

        profile_dir = data_dir / "qt-profile"
        profile_dir.mkdir(parents=True, exist_ok=True)
        self._profile = QWebEngineProfile("thinklock", self)
        self._profile.setPersistentStoragePath(str(profile_dir))
        self._profile.setCachePath(str(profile_dir / "cache"))

        self._page = ThinkLockPage(self._profile, self)
        self._page.setBackgroundColor(Qt.GlobalColor.transparent)
        self._page.featurePermissionRequested.connect(self._grant_notifications)

        settings = self._page.settings()
        settings.setAttribute(QWebEngineSettings.WebAttribute.PlaybackRequiresUserGesture, False)
        settings.setAttribute(QWebEngineSettings.WebAttribute.LocalStorageEnabled, True)
        if hasattr(QWebEngineSettings.WebAttribute, "JavascriptCanAccessClipboard"):
            settings.setAttribute(QWebEngineSettings.WebAttribute.JavascriptCanAccessClipboard, True)
        if hasattr(QWebEngineSettings.WebAttribute, "JavascriptCanPaste"):
            settings.setAttribute(QWebEngineSettings.WebAttribute.JavascriptCanPaste, True)

        self._channel = QWebChannel(self._page)
        self._bridge = ThinkLockBridge(self, self._state_path, initial_pin=pinned)
        self._channel.registerObject("thinklockBridge", self._bridge)
        try:
            self._page.setWebChannel(self._channel, QWebEngineScript.ScriptWorldId.MainWorld)
        except TypeError:
            self._page.setWebChannel(self._channel)
        self._install_bridge_script()

        self._view = QWebEngineView(self)
        self._view.setPage(self._page)
        self._view.setAttribute(Qt.WidgetAttribute.WA_TranslucentBackground, True)
        self._view.setStyleSheet("background: transparent;")
        self._view.setContextMenuPolicy(Qt.ContextMenuPolicy.NoContextMenu)
        layout.addWidget(self._view)

        self.resize(436, 760)
        self.setMinimumSize(360, 560)
        if "x" in saved and "y" in saved and sys.platform != "linux":
            self.move(int(saved["x"]), int(saved["y"]))

        sep = "&" if "?" in url else "?"
        self._view.setUrl(QtCore.QUrl(f"{url}{sep}frameless=1"))

    def _grant_notifications(self, origin, feature):
        if origin.host() in ("127.0.0.1", "localhost") and feature == QWebEnginePage.Feature.Notifications:
            self._page.setFeaturePermission(
                origin,
                feature,
                QWebEnginePage.PermissionPolicy.PermissionGrantedByUser,
            )

    def _install_bridge_script(self):
        qfile = QtCore.QFile(":/qtwebchannel/qwebchannel.js")
        js_lib = ""
        if qfile.open(QtCore.QIODevice.OpenModeFlag.ReadOnly):
            js_lib = bytes(qfile.readAll()).decode("utf-8", errors="replace")
            qfile.close()
        if not js_lib:
            print("[ThinkLock] Warning: qwebchannel.js resource missing", file=sys.stderr, flush=True)
            return

        wrapper = """
(function() {
  if (window.__thinklockShellInit) return;
  window.__thinklockShellInit = true;

  function markFrameless() {
    if (document.documentElement) {
      document.documentElement.dataset.frameless = 'true';
    }
  }
  markFrameless();

  function connectChannel(attempt) {
    if (typeof QWebChannel === 'undefined' || typeof qt === 'undefined' || !qt.webChannelTransport) {
      if (attempt < 40) {
        setTimeout(function() { connectChannel(attempt + 1); }, 25);
      } else {
        console.error('ThinkLock shell: qt.webChannelTransport unavailable');
      }
      return;
    }
    new QWebChannel(qt.webChannelTransport, function(channel) {
      const b = channel.objects.thinklockBridge;
      if (!b) {
        console.error('ThinkLock shell: thinklockBridge missing');
        return;
      }
      const callPromise = function(fn, args) {
        return new Promise(function(resolve) {
          try {
            fn.apply(b, args.concat([function(result) { resolve(result); }]));
          } catch (err) {
            console.error('ThinkLock shell call failed', err);
            resolve(false);
          }
        });
      };
      window.thinklockShell = {
        startDrag: function(sx, sy) { return callPromise(b.startDrag, [Math.round(sx || 0), Math.round(sy || 0)]); },
        moveDrag: function(sx, sy) { b.moveDrag(Math.round(sx || 0), Math.round(sy || 0)); },
        endDrag: function() { b.endDrag(); },
        startResize: function() { b.startResize(); },
        minimize: function() { b.minimize(); },
        close: function() { b.closeWindow(); },
        togglePin: function() { return callPromise(b.togglePin, []); },
        isPinned: function() { return callPromise(b.isPinned, []); },
        copyText: function(text) { return callPromise(b.copyText, [String(text)]); }
      };
      b.pinChanged.connect(function(val) {
        window.dispatchEvent(new CustomEvent('thinklock:pin', { detail: Boolean(val) }));
      });
      markFrameless();
      window.dispatchEvent(new CustomEvent('thinklock:shell-ready'));
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', markFrameless, { once: true });
  }
  connectChannel(0);
})();
"""
        script = QWebEngineScript()
        script.setName("thinklock_shell")
        # DocumentReady guarantees document.documentElement exists before touching dataset.
        script.setInjectionPoint(QWebEngineScript.InjectionPoint.DocumentReady)
        script.setWorldId(QWebEngineScript.ScriptWorldId.MainWorld)
        script.setRunsOnSubFrames(False)
        script.setSourceCode(js_lib + "\n" + wrapper)
        self._page.scripts().insert(script)

    def closeEvent(self, event):
        if sys.platform != "linux":
            pos = self.pos()
            state = _load_window_state(self._state_path)
            state.update({"x": pos.x(), "y": pos.y(), "pinned": self._bridge.isPinned()})
            _save_window_state(self._state_path, state)
        super().closeEvent(event)


def main():
    if len(sys.argv) < 3:
        sys.exit("Usage: desktop_shell.py <url> <data_dir> [icon_path]")
    url = sys.argv[1]
    data_dir = Path(sys.argv[2])
    icon_path = Path(sys.argv[3]) if len(sys.argv) > 3 else data_dir / "web/icons/thinklock-256.png"

    app = QtWidgets.QApplication(sys.argv[:1])
    app.setApplicationName("ThinkLock")
    if hasattr(app, "setDesktopFileName"):
        app.setDesktopFileName("thinklock")
    if icon_path.is_file():
        app.setWindowIcon(QtGui.QIcon(str(icon_path)))

    win = ThinkLockWindow(url, data_dir, icon_path)
    win.show()
    sys.exit(app.exec())


if __name__ == "__main__":
    main()
