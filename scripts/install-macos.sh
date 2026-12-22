#!/usr/bin/env bash
set -euo pipefail

REPO_OWNER_NAME="${THINKLOCK_REPO_SLUG:-solosortie/thinklock}"
REPO_URL="${THINKLOCK_REPO:-https://github.com/${REPO_OWNER_NAME}.git}"
REF="${THINKLOCK_REF:-main}"
TARBALL_URL="${THINKLOCK_TARBALL:-https://github.com/${REPO_OWNER_NAME}/archive/refs/heads/${REF}.tar.gz}"
DIST_ZIP_URL="${THINKLOCK_WEB_ZIP:-https://github.com/${REPO_OWNER_NAME}/releases/latest/download/thinklock-dist.zip}"
SRC_DIR="${THINKLOCK_SRC:-${HOME:-}/Library/Application Support/ThinkLock-src}"
DATA_DIR="${HOME:-}/Library/Application Support/ThinkLock"

DO_AWAKE=1
DO_AUTOSTART=1
DO_RUN=1
WITH_CARD=0

usage() {
  cat <<'EOF'
Usage: install-macos.sh [options]
  --no-awake       Skip installing the LaunchAgent AWAKE helper
  --no-autostart   Do not launch ThinkLock at login
  --no-run         Install only, do not open the app afterwards
  --with-card      Also install PySide6 for the frameless rounded card window
  -h, --help       Show this help
EOF
}

log() { printf '[thinklock] %s\n' "$*" >&2; }
warn() { printf '[thinklock] note: %s\n' "$*" >&2; }

python_ok() {
  command -v python3 >/dev/null 2>&1 && python3 -c 'import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)'
}

node_ok() {
  command -v node >/dev/null 2>&1 && command -v npm >/dev/null 2>&1 && node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 18 ? 0 : 1)'
}

has_chromium() {
  for app in "Google Chrome" "Chromium" "Brave Browser" "Microsoft Edge"; do
    [[ -x "/Applications/${app}.app/Contents/MacOS/${app}" || -x "$HOME/Applications/${app}.app/Contents/MacOS/${app}" ]] && return 0
  done
  return 1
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

  local tmp_tar
  tmp_tar="$(mktemp)"
  log "Downloading source archive"
  curl -fsSL "$TARBALL_URL" -o "$tmp_tar"
  rm -rf "$SRC_DIR"
  mkdir -p "$SRC_DIR"
  tar -xzf "$tmp_tar" --strip-components=1 -C "$SRC_DIR"
  rm -f "$tmp_tar"
  echo "$SRC_DIR"
}

prepare_dist() {
  local root="$1"
  if [[ -f "$root/dist/index.html" ]]; then
    return 0
  fi

  local tmp_zip tmp_dir
  tmp_zip="$(mktemp)"
  if curl -fsSL "$DIST_ZIP_URL" -o "$tmp_zip" 2>/dev/null; then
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

  if ! node_ok && command -v brew >/dev/null 2>&1; then
    log "Installing Node.js via Homebrew"
    brew install node
  fi
  if ! node_ok; then
    warn "Node.js 18+ and npm are required to build the frontend. Install Homebrew or Node from https://nodejs.org/."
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

  if ! python_ok && command -v brew >/dev/null 2>&1; then
    log "Installing Python 3 via Homebrew"
    brew install python
  fi
  if ! python_ok; then
    warn "Python 3.8+ is required. Install it from https://www.python.org/ or via Homebrew."
    exit 1
  fi

  local root
  root="$(fetch_source)"
  prepare_dist "$root"

  if [[ "$WITH_CARD" -eq 1 ]]; then
    log "Installing PySide6 for frameless rounded card window"
    python3 -m pip install --user --upgrade PySide6 || warn "PySide6 install skipped."
  fi

  if ! has_chromium; then
    warn "No Chromium-based browser found; ThinkLock will fall back to your default browser."
  fi

  local install_args=(install)
  [[ "$DO_AUTOSTART" -eq 1 ]] && install_args+=(--autostart)
  log "Installing ThinkLock to $DATA_DIR"
  python3 "$root/thinklock.py" "${install_args[@]}"

  if [[ "$DO_AWAKE" -eq 1 ]]; then
    local wake_script="$DATA_DIR/system/install-macos.sh"
    [[ -f "$wake_script" ]] || wake_script="$root/system/install-macos.sh"
    log "Enabling AWAKE LaunchAgent"
    bash "$wake_script" || warn "AWAKE setup skipped. Run later: bash '$wake_script'"
  fi

  if [[ "$DO_RUN" -eq 1 ]]; then
    log "Starting ThinkLock"
    nohup python3 "$DATA_DIR/thinklock.py" </dev/null >/dev/null 2>&1 &
    disown >/dev/null 2>&1 || true
  fi

  log "Done."
}

main "$@"
