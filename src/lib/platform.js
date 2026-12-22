/** Client-side OS detection (used before /api/wake-status responds or in browser mode). */
export function detectClientPlatform() {
  if (typeof navigator === 'undefined') {
    return { platform: 'web', isMobile: false, osLabel: 'Browser' };
  }
  const ua = (navigator.userAgent || '').toLowerCase();
  const plat = (navigator.userAgentData?.platform || navigator.platform || '').toLowerCase();

  if (/android/.test(ua)) return { platform: 'android', isMobile: true, osLabel: 'Android' };
  if (/iphone|ipad|ipod/.test(ua) || (plat.includes('mac') && navigator.maxTouchPoints > 1)) {
    return { platform: 'ios', isMobile: true, osLabel: 'iOS' };
  }
  if (plat.includes('win') || /windows/.test(ua)) return { platform: 'windows', isMobile: false, osLabel: 'Windows' };
  if (plat.includes('mac') || /macintosh|mac os x/.test(ua)) return { platform: 'macos', isMobile: false, osLabel: 'macOS' };
  if (plat.includes('linux') || /linux|x11/.test(ua)) return { platform: 'linux', isMobile: false, osLabel: 'Linux' };
  return { platform: 'web', isMobile: false, osLabel: 'Browser' };
}

export function normalizePlatform(raw) {
  if (raw === 'darwin' || raw === 'mac') return 'macos';
  if (raw === 'linux' || raw === 'windows' || raw === 'macos' || raw === 'android' || raw === 'ios') return raw;
  return 'web';
}

export function defaultWakeStatus() {
  const { platform, isMobile, osLabel } = detectClientPlatform();
  return {
    serverManaged: false,
    platform,
    isMobile,
    osLabel,
    hasSystemd: false,
    supported: false,
    canOneClick: false,
    active: false,
    sleepCapable: false,
    audioTool: '',
    rtcPath: '',
    shellAvailable: false,
    shellLib: '',
    shellInstallCmd:
      platform === 'windows'
        ? 'pip install PySide6'
        : platform === 'macos'
          ? 'pip3 install PySide6'
          : 'sudo pacman -S --needed python-pyqt6-webengine',
    isKde: false,
    nextWakeAt: null,
    ringing: null,
    backend: null,
    dataDir: '',
    scheduleFile: '',
    serviceFile: '',
    installScript: '',
    uninstallScript: '',
    scriptExists: false,
    installCmd: '',
    statusCmd: '',
    uninstallCmd: '',
    launcherCmd: platform === 'windows' ? 'py thinklock.py' : 'python3 thinklock.py',
  };
}

export function terminalPromptFor(wakeStatus) {
  const p = normalizePlatform(wakeStatus?.platform);
  if (p === 'windows') return 'PS thinklock>';
  if (p === 'macos') return 'thinklock %';
  if (p === 'linux' && wakeStatus?.serverManaged) return 'solosortie@thinkiee:~$';
  return 'thinklock $';
}

/** Explicit AWAKE status with clear dot color and written label. */
export function getWakeSummary(wakeStatus) {
  const platform = normalizePlatform(wakeStatus?.platform);
  const osName = wakeStatus?.osLabel || detectClientPlatform().osLabel;

  if (!wakeStatus?.serverManaged) {
    return {
      tone: 'off',
      badge: 'Not awake',
      subtitle: `${osName} · launcher not running`,
      detail: 'Not awake. Open ThinkLock via thinklock.py to enable background wake.',
    };
  }
  if (wakeStatus.active) {
    if (wakeStatus.sleepCapable) {
      return {
        tone: 'ok',
        badge: 'Awake',
        subtitle: `${osName} · rings on sleep & lid close`,
        detail: 'Awake and armed. Alarms ring even when asleep or lid is closed.',
      };
    }
    return {
      tone: 'ok',
      badge: 'Awake',
      subtitle: `${osName} · agent running`,
      detail:
        platform === 'macos'
          ? 'Awake agent is running (caffeinate near alarms). Timed sleep wake needs pmset.'
          : 'Awake service is running.',
    };
  }
  if (!wakeStatus.supported) {
    return {
      tone: 'off',
      badge: 'Not awake',
      subtitle: `${osName} · awake only`,
      detail: 'Not awake. This setup only rings while the device stays awake.',
    };
  }
  return {
    tone: 'warn',
    badge: 'Not awake',
    subtitle: `${osName} · won't ring while asleep`,
    detail: 'Not awake. Enable AWAKE below to ring during sleep or with the lid closed.',
  };
}

/** Short, minimal setup commands per OS (no redundant file path card). */
export function getSetupGuide(targetOs, wakeStatus) {
  const detected = normalizePlatform(wakeStatus?.platform);
  const isCurrent = detected === targetOs;
  const connected = Boolean(isCurrent && wakeStatus?.serverManaged);

  if (targetOs === 'linux') {
    const hasSystemd = connected ? wakeStatus.hasSystemd : true;
    const installCmd = (connected && wakeStatus.installCmd) || 'sudo ~/.local/share/thinklock/system/install-wake.sh';
    const statusCmd = (connected && wakeStatus.statusCmd) || 'sudo systemctl status thinklockd';
    const uninstallCmd = (connected && wakeStatus.uninstallCmd) || 'sudo ~/.local/share/thinklock/system/uninstall-wake.sh';

    const meta = [];
    if (connected && wakeStatus.rtcPath) meta.push(wakeStatus.rtcPath);
    if (connected && wakeStatus.audioTool) meta.push(wakeStatus.audioTool);

    if (!hasSystemd) {
      return {
        title: connected ? wakeStatus.osLabel : 'Linux (no systemd)',
        note: 'The built-in daemon requires systemd. Alarms ring while your laptop stays awake.',
        meta,
        hint: connected ? '' : 'Start via python3 thinklock.py first.',
        steps: [{ label: 'Optional RTC wake (seconds ahead)', cmd: 'sudo rtcwake -m mem -s 3600' }],
        uninstallCmd: '',
      };
    }

    const steps = [];
    if (!connected) {
      steps.push({ label: 'Launch locally', cmd: 'python3 thinklock.py' });
    }
    steps.push(
      { label: 'Install & start service', cmd: installCmd },
      { label: 'Verify active', cmd: statusCmd },
    );

    return {
      title: connected ? wakeStatus.osLabel : 'Linux',
      note: 'Wakes 20s early via CLOCK_REALTIME_ALARM and blocks lid-close re-suspend while ringing.',
      meta,
      hint: connected ? '' : 'Run thinklock.py so alarm changes sync to disk.',
      steps,
      uninstallCmd,
    };
  }

  if (targetOs === 'windows') {
    const runCmd =
      (connected && wakeStatus.installCmd) ||
      'powershell -ExecutionPolicy Bypass -File "%LOCALAPPDATA%\\ThinkLock\\system\\install-windows.ps1"';
    const uninstallCmd =
      (connected && wakeStatus.uninstallCmd) ||
      'powershell -ExecutionPolicy Bypass -File "%LOCALAPPDATA%\\ThinkLock\\system\\uninstall-windows.ps1"';

    const steps = [];
    if (!connected) {
      steps.push({ label: 'Launch locally', cmd: 'py thinklock.py' });
    }
    steps.push(
      { label: 'Install wake task & enable wake timers', cmd: runCmd },
      { label: 'Or double-click', text: 'install-windows.bat inside the system folder.' },
    );

    return {
      title: connected ? wakeStatus.osLabel : 'Windows',
      note: 'Uses Win32 waitable wake timers and real WAV tones. Modern Standby (S0ix) laptops may ignore closed-lid wake timers depending on firmware.',
      meta: connected && wakeStatus.audioTool ? [wakeStatus.audioTool] : [],
      hint: connected ? '' : 'Run py thinklock.py so alarm changes sync to disk.',
      steps,
      uninstallCmd,
    };
  }

  if (targetOs === 'macos') {
    const installCmd = (connected && wakeStatus.installCmd) || 'bash ~/Library/Application\\ Support/ThinkLock/system/install-macos.sh';
    const uninstallCmd = (connected && wakeStatus.uninstallCmd) || 'bash ~/Library/Application\\ Support/ThinkLock/system/uninstall-macos.sh';

    const steps = [];
    if (!connected) {
      steps.push({ label: 'Launch locally', cmd: 'python3 thinklock.py' });
    }
    steps.push(
      { label: 'Install LaunchAgent (no sudo)', cmd: installCmd },
      { label: 'Optional timed sleep wake (admin)', cmd: 'sudo pmset schedule wakeorpoweron "MM/DD/YY HH:MM:00"' },
    );

    return {
      title: connected ? wakeStatus.osLabel : 'macOS',
      note: 'Runs a background LaunchAgent with afplay and caffeinate. Closed-lid battery wakes are typically restricted by macOS hardware.',
      meta: connected && wakeStatus.audioTool ? [wakeStatus.audioTool] : [],
      hint: connected ? '' : 'Run python3 thinklock.py so alarm changes sync to disk.',
      steps,
      uninstallCmd,
    };
  }

  return {
    title: detected === 'android' || detected === 'ios' ? `${wakeStatus?.osLabel || 'Mobile'} browser` : 'Browser',
    note: 'Browser tabs pause when locked. Open ThinkLock on Linux, Windows, or macOS via thinklock.py for AWAKE.',
    meta: [],
    hint: '',
    steps: [{ label: 'Launch on desktop', cmd: 'python3 thinklock.py' }],
    uninstallCmd: '',
  };
}
