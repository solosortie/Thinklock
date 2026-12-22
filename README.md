<p align="left">
  <img src="public/favicon.svg" width="44" height="44" alt="ThinkLock">
</p>

# ThinkLock

Alarm, timer, and stopwatch for Linux, Windows, and macOS.

## Install and Run

Each command downloads the repo, prepares the app (uses the prebuilt release bundle when available, otherwise builds with Node 18+), enables AWAKE, sets autostart, and opens ThinkLock.

### <img src="assets/linux.svg" width="16" height="16" alt="Linux"> Linux

```bash
curl -fsSL https://raw.githubusercontent.com/solosortie/thinklock/main/scripts/install-linux.sh | bash
```

### <img src="assets/windows.svg" width="16" height="16" alt="Windows"> Windows (PowerShell)

```powershell
irm https://raw.githubusercontent.com/solosortie/thinklock/main/scripts/install-windows.ps1 | iex
```

### <img src="assets/macos.svg" width="16" height="16" alt="macOS"> macOS

```bash
curl -fsSL https://raw.githubusercontent.com/solosortie/thinklock/main/scripts/install-macos.sh | bash
```

Optional frameless rounded card window: set `THINKLOCK_WITH_CARD=1` before running (or pass `bash -s -- --with-card` on Linux/macOS). Disable defaults with `THINKLOCK_NO_AWAKE=1`, `THINKLOCK_NO_AUTOSTART=1`, or `THINKLOCK_NO_RUN=1` (same as `--no-awake`, `--no-autostart`, `--no-run`).

## AWAKE

Status dot lives inside **Settings > AWAKE**.

- **Linux:** `systemd` service (`thinklockd`) using `CLOCK_REALTIME_ALARM` 20s early, `systemd-inhibit` lid-switch lock, and PipeWire/PulseAudio/ALSA.
- **Windows:** Task Scheduler logon task (falls back to Startup folder without admin) with Win32 waitable wake timers and WAV tones. Closed-lid wakes can still be blocked on Modern Standby (S0ix) laptops.
- **macOS:** Per-user `LaunchAgent` using `afplay` and `caffeinate` near alarms. Full timed sleep wake needs `sudo pmset schedule wakeorpoweron`.

## Keys

`1` `2` `3` switch tabs · `N` new alarm · `Space` start/pause · `L` lap · `R` reset · `` ` `` terminal (`help`, `awake`) · `Esc` snooze or close

## Manual Dev Setup

```bash
git clone https://github.com/solosortie/thinklock.git && cd thinklock
npm ci && npm test && npm run build
python3 thinklock.py install
```

Uninstall with `python3 thinklock.py uninstall` (Windows: `py thinklock.py uninstall`), plus the matching script in `system/`.

## License

[MIT](LICENSE)
