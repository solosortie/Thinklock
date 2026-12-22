#!/usr/bin/env bash
set -euo pipefail

REPO_OWNER_NAME="${THINKLOCK_REPO_SLUG:-solosortie/thinklock}"
REPO_URL="${THINKLOCK_REPO:-https://github.com/${REPO_OWNER_NAME}.git}"
REF="${THINKLOCK_REF:-main}"
TARBALL_URL="${THINKLOCK_TARBALL:-https://github.com/${REPO_OWNER_NAME}/archive/refs/heads/${REF}.tar.gz}"
DIST_ZIP_URL="${THINKLOCK_WEB_ZIP:-https://github.com/${REPO_OWNER_NAME}/releases/latest/download/thinklock-dist.zip}"
SRC_DIR="${THINKLOCK_SRC:-${XDG_DATA_HOME:-${HOME:-}/.local/share}/thinklock-src}"
DATA_DIR="${XDG_DATA_HOME:-${HOME:-}/.local/share}/thinklock"

DO_AWAKE=1
DO_AUTOSTART=1
DO_RUN=1
WITH_CARD=0

usage() {
  cat <<'EOF'
Usage: install-linux.sh [options]
  --no-awake       Skip setting up the systemd AWAKE service
  --no-autostart   Do not launch ThinkLock at login
  --no-run         Install only, do not open the app afterwards
  --with-card      Also install QtWebEngine for the frameless rounded card window
  -h, --help       Show this help
EOF
}

log() { printf '[thinklock] %s\n' "$*" >&2; }
warn() { printf '[thinklock] note: %s\n' "$*" >&2; }

detect_pm() {
  for pm in pacman apt-get dnf zypper apk; do
    if command -v "$pm" >/dev/null 2>&1; then
      echo "$pm"
      return
    fi
  done
  echo ""
}

can_sudo() {
  if [[ $(id -u) -eq 0 ]]; then
    return 0
  fi
  if command -v sudo >/dev/null 2>&1; then
    sudo -n true >/dev/null 2>&1 && return 0
    [[ -r /dev/tty ]] && return 0
  fi
  return 1
}

run_root() {
  if [[ $(id -u) -eq 0 ]]; then
    "$@"
  else
    sudo "$@"
  fi
}

install_pkg() {
  local pm="$1"; shift
  case "$pm" in
    pacman) run_root pacman -S --needed --noconfirm "$@" ;;
    apt-get)
      run_root apt-get update -qq
      run_root apt-get install -y --no-install-recommends "$@"
      ;;
    dnf) run_root dnf install -y "$@" ;;
    zypper) run_root zypper --non-interactive install "$@" ;;
    apk) run_root apk add --no-cache "$@" ;;
    *) return 1 ;;
  esac
}

python_ok() {
  command -v python3 >/dev/null 2>&1 && python3 -c 'import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)'
}

node_ok() {
  command -v node >/dev/null 2>&1 && command -v npm >/dev/null 2>&1 && node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 18 ? 0 : 1)'
}

has_chromium() {
  for bin in chromium google-chrome-stable brave brave-browser vivaldi-stable microsoft-edge-stable chromium-browser; do
    command -v "$bin" >/dev/null 2>&1 && return 0
  done
  return 1
}

has_qt_shell() {
  python3 -c 'import importlib.util, sys
for lib in ("PySide6", "PyQt6"):
    try:
        if importlib.util.find_spec(lib) and importlib.util.find_spec(f"{lib}.QtWebEngineWidgets") and importlib.util.find_spec(f"{lib}.QtWebChannel"):
            sys.exit(0)
    except Exception:
        pass
sys.exit(1)'
}

fetch_file() {
  local url="$1" out="$2"
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL "$url" -o "$out"
  elif command -v wget >/dev/null 2>&1; then
    wget -qO "$out" "$url"
  else
    return 1
  fi
}

fetch_source() {
  local self_path="${BASH_SOURCE[0]:-}"
  if [[ -n "$self_path" && -f "$self_path" ]]; then
    local maybe_root
    maybe_root="$(cd "$(dirname "$self_path")/.." && pwd)"
    if [[ -f "$maybe_root/thinklock.py" && -f "$maybe_root/package.json" ]]; then
      echo "$maybe_root"
      return 0
    fi
  fi

  mkdir -p "$(dirname "$SRC_DIR")"
  if command -v git >/dev/null 2>&1; then
    if [[ -d "$SRC_DIR/.git" ]]; then
      log "Updating $SRC_DIR"
      git -C "$SRC_DIR" pull --ff-only >/dev/null 2>&1 || warn "Could not fast-forward existing clone, continuing with local copy."
    else
      rm -rf "$SRC_DIR"
      log "Cloning $REPO_URL"
      git clone --depth 1 --branch "$REF" "$REPO_URL" "$SRC_DIR" >&2
    fi
    echo "$SRC_DIR"
    return 0
  fi

  if ! command -v tar >/dev/null 2>&1; then
    warn "Neither git nor tar found. Install git or tar and re-run."
    exit 1
  fi
  local tmp_tar
  tmp_tar="$(mktemp)"
  log "Downloading source archive"
  fetch_file "$TARBALL_URL" "$tmp_tar" || { rm -f "$tmp_tar"; warn "Download failed: $TARBALL_URL"; exit 1; }
  rm -rf "$SRC_DIR"
  mkdir -p "$SRC_DIR"
  tar -xzf "$tmp_tar" --strip-components=1 -C "$SRC_DIR"
  rm -f "$tmp_tar"
  echo "$SRC_DIR"
}

prepare_dist() {
  local root="$1" pm="$2"
  if [[ -f "$root/dist/index.html" ]]; then
    return 0
  fi

  # Prefer prebuilt release artifact when published (avoids requiring Node.js)
  local tmp_zip tmp_dir
  tmp_zip="$(mktemp)"
  if fetch_file "$DIST_ZIP_URL" "$tmp_zip" 2>/dev/null; then
    tmp_dir="$(mktemp -d)"
    if python3 -m zipfile -e "$tmp_zip" "$tmp_dir" 2>/dev/null; then
      if [[ -f "$tmp_dir/dist/index.html" ]]; then
        rm -rf "$root/dist"
        mv "$tmp_dir/dist" "$root/dist"
        rm -rf "$tmp_zip" "$tmp_dir"
        log "Downloaded prebuilt frontend bundle"
        return 0
      elif [[ -f "$tmp_dir/index.html" ]]; then
        rm -rf "$root/dist"
        mkdir -p "$root/dist"
        cp -R "$tmp_dir"/. "$root/dist/"
        rm -rf "$tmp_zip" "$tmp_dir"
        log "Downloaded prebuilt frontend bundle"
        return 0
      fi
    fi
    rm -rf "$tmp_dir"
  fi
  rm -f "$tmp_zip"

  if ! node_ok; then
    if [[ -n "$pm" ]] && can_sudo; then
      log "Installing Node.js via $pm"
      case "$pm" in
        pacman) install_pkg "$pm" nodejs npm ;;
        apt-get) install_pkg "$pm" nodejs npm ;;
        dnf) install_pkg "$pm" nodejs npm ;;
        zypper) install_pkg "$pm" nodejs npm ;;
        apk) install_pkg "$pm" nodejs npm ;;
      esac
    fi
  fi

  if ! node_ok; then
    warn "Node.js 18+ and npm are required to build the frontend."
    exit 1
  fi

  log "Building frontend"
  (
    cd "$root"
    if [[ -f package-lock.json ]]; then
      npm ci --no-audit --no-fund || npm install --no-audit --no-fund
    else
      npm install --no-audit --no-fund
    fi
    npm run build
  )
}

main() {
  for arg in "$@"; do
    case "$arg" in
      --no-awake) DO_AWAKE=0 ;;
      --no-autostart) DO_AUTOSTART=0 ;;
      --no-run) DO_RUN=0 ;;
      --with-card) WITH_CARD=1 ;;
      -h|--help) usage; exit 0 ;;
      *) warn "Unknown option: $arg"; usage; exit 1 ;;
    esac
  done

  [[ "${THINKLOCK_NO_AWAKE:-0}" == "1" ]] && DO_AWAKE=0
  [[ "${THINKLOCK_NO_AUTOSTART:-0}" == "1" ]] && DO_AUTOSTART=0
  [[ "${THINKLOCK_NO_RUN:-0}" == "1" ]] && DO_RUN=0
  [[ "${THINKLOCK_WITH_CARD:-0}" == "1" ]] && WITH_CARD=1

  local pm
  pm="$(detect_pm)"

  if ! python_ok; then
    if [[ -n "$pm" ]] && can_sudo; then
      log "Installing Python 3 via $pm"
      case "$pm" in
        pacman) install_pkg "$pm" python ;;
        apt-get|dnf|zypper|apk) install_pkg "$pm" python3 ;;
      esac
    fi
  fi
  if ! python_ok; then
    warn "Python 3.8+ is required."
    exit 1
  fi

  local root
  root="$(fetch_source)"
  prepare_dist "$root" "$pm"

  if [[ "$WITH_CARD" -eq 1 ]] && ! has_qt_shell && [[ -n "$pm" ]] && can_sudo; then
    log "Installing QtWebEngine for frameless rounded card window"
    case "$pm" in
      pacman) install_pkg "$pm" python-pyqt6-webengine || warn "QtWebEngine install skipped." ;;
      apt-get) install_pkg "$pm" python3-pyqt6.qtwebengine python3-pyqt6.qtwebchannel || warn "QtWebEngine install skipped." ;;
      dnf) install_pkg "$pm" python3-pyqt6-webengine || warn "QtWebEngine install skipped." ;;
      zypper) install_pkg "$pm" python3-PyQt6-WebEngine || warn "QtWebEngine install skipped." ;;
      *) warn "Install PySide6 manually for the frameless card shell." ;;
    esac
  fi

  if ! has_qt_shell && ! has_chromium; then
    if [[ -n "$pm" ]] && can_sudo; then
      log "Installing Chromium via $pm"
      install_pkg "$pm" chromium || warn "Could not install Chromium automatically; default browser will be used."
    else
      warn "No Chromium-based browser detected; ThinkLock will fall back to your default browser."
    fi
  fi

  local install_args=(install)
  [[ "$DO_AUTOSTART" -eq 1 ]] && install_args+=(--autostart)
  log "Installing ThinkLock to $DATA_DIR"
  python3 "$root/thinklock.py" "${install_args[@]}"

  if [[ "$DO_AWAKE" -eq 1 ]]; then
    if command -v systemctl >/dev/null 2>&1; then
      local wake_script="$DATA_DIR/system/install-wake.sh"
      [[ -f "$wake_script" ]] || wake_script="$root/system/install-wake.sh"
      local target_user="${SUDO_USER:-${USER:-$(id -un)}}"
      if [[ "$target_user" != "root" ]] && can_sudo; then
        log "Enabling AWAKE systemd service for $target_user"
        if ! run_root bash "$wake_script" --user "$target_user"; then
          warn "AWAKE setup skipped. Run later: sudo bash '$wake_script' --user '$target_user'"
        fi
      else
        warn "Run later to enable AWAKE: sudo bash '$wake_script' --user '$target_user'"
      fi
    else
      warn "systemd not found; AWAKE daemon skipped (alarms ring while awake)."
    fi
  fi

  if [[ "$DO_RUN" -eq 1 ]]; then
    if [[ -n "${DISPLAY:-}" || -n "${WAYLAND_DISPLAY:-}" ]]; then
      log "Starting ThinkLock"
      nohup python3 "$DATA_DIR/thinklock.py" </dev/null >/dev/null 2>&1 &
      disown >/dev/null 2>&1 || true
    else
      log "Installed. No GUI session detected; start with: thinklock"
    fi
  fi

  log "Done."
}

main "$@"
