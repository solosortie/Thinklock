#!/usr/bin/env bash
set -euo pipefail

DATA_DIR="${HOME:-$(eval echo ~)}/Library/Application Support/ThinkLock"
SYS_DIR="$DATA_DIR/system"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PLIST="${HOME:-$(eval echo ~)}/Library/LaunchAgents/local.thinklock.awake.plist"
PY_BIN="$(command -v python3)"

mkdir -p "$SYS_DIR" "$(dirname "$PLIST")"
if [[ "$SCRIPT_DIR/macos_wake.py" != "$SYS_DIR/macos_wake.py" ]]; then
  install -m 755 "$SCRIPT_DIR/macos_wake.py" "$SYS_DIR/macos_wake.py"
fi

cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>local.thinklock.awake</string>
  <key>ProgramArguments</key>
  <array>
    <string>${PY_BIN}</string>
    <string>${SYS_DIR}/macos_wake.py</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
</dict>
</plist>
EOF

UID_NUM="$(id -u)"
launchctl bootout "gui/${UID_NUM}" "$PLIST" 2>/dev/null || true
if launchctl bootstrap "gui/${UID_NUM}" "$PLIST" 2>/dev/null; then
  :
else
  launchctl unload "$PLIST" 2>/dev/null || true
  launchctl load "$PLIST"
fi
sleep 0.5
echo "ThinkLock AWAKE LaunchAgent installed."
