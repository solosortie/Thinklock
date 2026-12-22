#!/usr/bin/env bash
set -euo pipefail
PLIST="${HOME:-$(eval echo ~)}/Library/LaunchAgents/local.thinklock.awake.plist"
DATA_DIR="${HOME:-$(eval echo ~)}/Library/Application Support/ThinkLock"
UID_NUM="$(id -u)"
launchctl bootout "gui/${UID_NUM}" "$PLIST" 2>/dev/null || launchctl unload "$PLIST" 2>/dev/null || true
rm -f "$PLIST" "$DATA_DIR/wake-status.json" "$DATA_DIR/wake.pid"
echo "ThinkLock AWAKE LaunchAgent removed."
