#!/usr/bin/env bash
set -euo pipefail

if [[ $EUID -ne 0 ]]; then
  echo "Run with sudo or pkexec: sudo ./system/install-wake.sh"
  exit 1
fi

for bin in python3 systemctl; do
  if ! command -v "$bin" >/dev/null 2>&1; then
    echo "Missing required tool: $bin"
    exit 1
  fi
done

TARGET_USER=""
if [[ "${1:-}" == "--user" && -n "${2:-}" ]]; then
  TARGET_USER="$2"
elif [[ -n "${SUDO_USER:-}" && "$SUDO_USER" != "root" ]]; then
  TARGET_USER="$SUDO_USER"
elif [[ -n "${PKEXEC_UID:-}" ]]; then
  TARGET_USER="$(id -nu "$PKEXEC_UID" 2>/dev/null || true)"
fi

if [[ -z "$TARGET_USER" || "$TARGET_USER" == "root" ]]; then
  echo "Could not determine target user. Pass: sudo ./system/install-wake.sh --user yourname"
  exit 1
fi

if ! id -u "$TARGET_USER" >/dev/null 2>&1; then
  echo "User does not exist: $TARGET_USER"
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
INSTALL_DIR="/usr/local/lib/thinklock"
SERVICE_FILE="/etc/systemd/system/thinklockd.service"

mkdir -p "$INSTALL_DIR"
install -m 755 "$SCRIPT_DIR/thinklockd.py" "$INSTALL_DIR/thinklockd.py"

cat > "$SERVICE_FILE" <<EOF
[Unit]
Description=ThinkLock AWAKE service for ${TARGET_USER}
After=sound.target systemd-logind.service

[Service]
Type=simple
ExecStart=/usr/bin/python3 ${INSTALL_DIR}/thinklockd.py --user ${TARGET_USER}
Restart=on-failure
RestartSec=4
AmbientCapabilities=CAP_WAKE_ALARM
CapabilityBoundingSet=CAP_WAKE_ALARM CAP_SETUID CAP_SETGID CAP_DAC_READ_SEARCH

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now thinklockd.service
sleep 0.6

if systemctl is-active --quiet thinklockd.service; then
  echo "ThinkLock AWAKE active for ${TARGET_USER}."
  if [[ ! -e /dev/rtc0 && ! -e /dev/rtc ]]; then
    echo "Warning: no /dev/rtc0 device found; suspend wake may depend on firmware."
  fi
  if ! command -v systemd-inhibit >/dev/null 2>&1; then
    echo "Warning: systemd-inhibit not found; lid-close inhibit unavailable."
  fi
  exit 0
else
  echo "Failed to start thinklockd.service."
  journalctl -u thinklockd.service -n 15 --no-pager || true
  exit 1
fi
