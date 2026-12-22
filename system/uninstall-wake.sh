#!/usr/bin/env bash
set -euo pipefail

if [[ $EUID -ne 0 ]]; then
  echo "Run with sudo or pkexec: sudo ./system/uninstall-wake.sh"
  exit 1
fi

systemctl disable --now thinklockd.service 2>/dev/null || true
rm -f /etc/systemd/system/thinklockd.service
rm -rf /usr/local/lib/thinklock /run/thinklockd
systemctl daemon-reload
echo "ThinkLock AWAKE service removed."
