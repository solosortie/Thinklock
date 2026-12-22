import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlarmClock,
  BellOff,
  GripVertical,
  Hourglass,
  Minus,
  Pin,
  Settings as SettingsIcon,
  Timer as StopwatchIcon,
  Trash2,
  X,
} from 'lucide-react';
import { ThemeSwitch } from './components/controls.jsx';
import Alarms, { AlarmEditor } from './screens/Alarms.jsx';
import Timer from './screens/Timer.jsx';
import Stopwatch, { elapsedOf } from './screens/Stopwatch.jsx';
import Ringing from './screens/Ringing.jsx';
import Settings from './screens/Settings.jsx';
import WakeSetup from './screens/WakeSetup.jsx';
import Terminal from './screens/Terminal.jsx';
import { TONES, playTone, unlockAudio } from './lib/audio.js';
import { useStored, useTicker } from './lib/hooks.js';
import { defaultWakeStatus, getSetupGuide, normalizePlatform, terminalPromptFor } from './lib/platform.js';
import {
  GRACE_MS,
  collectDue,
  describeDays,
  formatDuration,
  formatStopwatch,
  parseDuration,
  schedule,
  toHHMM,
} from './lib/time.js';

const newId = () => Date.now() + Math.floor(Math.random() * 1000);
const DELETE_MS = 320;
const SNOOZE_EXIT_MS = 240;

const SEED = () =>
  [
    { id: 1, time: '06:30', label: 'Gym & mobility', icon: 'gym', enabled: true, days: [0, 2, 4], tone: '', snooze: null },
    { id: 2, time: '07:30', label: 'Morning wake', icon: 'sun', enabled: true, days: [0, 1, 2, 3, 4], tone: '', snooze: null },
    { id: 3, time: '09:00', label: 'Weekend rest', icon: 'rest', enabled: false, days: [5, 6], tone: '', snooze: null },
  ].map((a) => schedule(a));

const DEFAULT_SETTINGS = { tone: 'sunrise', volume: 75, snooze: 10, hour12: false, notify: false };
const IDLE_TIMER = { status: 'idle', duration: 300, total: 300_000, remaining: 300_000, endAt: null };
const AUTO_SILENCE_MS = 10 * 60_000;

const TABS = [
  { id: 'alarms', label: 'Alarms', Icon: AlarmClock },
  { id: 'timer', label: 'Timer', Icon: Hourglass },
  { id: 'stopwatch', label: 'Stopwatch', Icon: StopwatchIcon },
];

export default function App() {
  const [tab, setTab] = useStored('tab', 'alarms');
  const [theme, setTheme] = useStored('theme', 'night');
  const [stored, setSettings] = useStored('settings', DEFAULT_SETTINGS);
  const settings = {
    tone: stored?.tone ?? DEFAULT_SETTINGS.tone,
    volume: typeof stored?.volume === 'number' ? stored.volume : DEFAULT_SETTINGS.volume,
    snooze: typeof stored?.snooze === 'number' ? stored.snooze : DEFAULT_SETTINGS.snooze,
    hour12: Boolean(stored?.hour12),
    notify: Boolean(stored?.notify),
  };
  const [alarms, setAlarms] = useStored('alarms', SEED);
  const [snoozes, setSnoozes] = useStored('snoozes', []);
  const [timer, setTimer] = useStored('timer', IDLE_TIMER);
  const [sw, setSw] = useStored('stopwatch', { startedAt: null, acc: 0, laps: [] });

  const [now, setNow] = useState(Date.now());
  const [queue, setQueue] = useState([]);
  const [editing, setEditing] = useState(null);
  const [panel, setPanel] = useState(null); // 'settings' | 'wake' | 'terminal'
  const [toast, setToast] = useState(null);
  const [wakeStatus, setWakeStatus] = useState(() => defaultWakeStatus());
  const [deletingIds, setDeletingIds] = useState([]);
  const [deletingSnoozeIds, setDeletingSnoozeIds] = useState([]);
  const [addedId, setAddedId] = useState(null);
  const [logs, setLogs] = useState(['ThinkLock terminal. Type "help" for commands.']);

  const [isFrameless, setIsFrameless] = useState(
    () => typeof window !== 'undefined' && (window.location.search.includes('frameless=1') || Boolean(window.thinklockShell))
  );
  const [pinned, setPinned] = useState(false);

  const sessionToken = useRef('');
  const sound = useRef({ key: null, since: 0, next: 0 });
  const notice = useRef(null);
  const deleteTimers = useRef(new Map());
  const snoozeTimers = useRef(new Map());

  const ring = queue[0] || null;
  const activeSnoozeMinutes =
    ring?.kind === 'alarm' && typeof ring.alarm?.snooze === 'number'
      ? ring.alarm.snooze
      : settings.snooze;

  const update = (patch) => setSettings((s) => ({ ...s, ...patch }));

  const enqueue = (item) => {
    setQueue((q) => (q.some((x) => x.key === item.key) ? q : [...q, item]));
    if (settings.notify && window.Notification?.permission === 'granted') {
      notice.current = new Notification('ThinkLock', {
        body: item.title,
        icon: '/icons/thinklock-128.png',
        tag: item.key,
        requireInteraction: true,
      });
      notice.current.onclick = () => window.focus();
    }
  };

  const notify = (text, opts = {}) => setToast({ text, ...opts });

  useEffect(() => {
    const syncShell = () => {
      const shell = window.thinklockShell;
      if (!shell) return;
      setIsFrameless(true);
      document.documentElement.dataset.frameless = 'true';
      try {
        const res = shell.isPinned?.();
        if (res && typeof res.then === 'function') res.then((val) => setPinned(Boolean(val))).catch(() => {});
        else if (typeof res === 'boolean') setPinned(res);
      } catch {
        /* wait for pin event */
      }
    };
    const onPin = (e) => setPinned(Boolean(e.detail));
    if (window.location.search.includes('frameless=1')) {
      document.documentElement.dataset.frameless = 'true';
    }
    syncShell();
    window.addEventListener('thinklock:shell-ready', syncShell);
    window.addEventListener('thinklock:pin', onPin);
    return () => {
      window.removeEventListener('thinklock:shell-ready', syncShell);
      window.removeEventListener('thinklock:pin', onPin);
    };
  }, []);

  const dragState = useRef(null);

  const onAppPointerDown = (e) => {
    unlockAudio();
    if (!isFrameless || !window.thinklockShell || e.button !== 0) return;
    if (document.querySelector('dialog[open]')) return;
    if (e.target.closest('button, input, a, .alarm-card, .dial.is-draggable, .presets, .transport, .tabs, .toast, .laps, .resize-grip')) {
      return;
    }
    if (!e.target.closest('.win-bar, .hero')) return;

    const shell = window.thinklockShell;
    const sx = e.screenX;
    const sy = e.screenY;

    if (typeof shell.startDrag === 'function') {
      const onMove = (ev) => {
        if (!dragState.current?.fallback) return;
        shell.moveDrag?.(ev.screenX, ev.screenY);
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        if (dragState.current?.fallback) shell.endDrag?.();
        dragState.current = null;
      };
      dragState.current = { fallback: false };
      Promise.resolve(shell.startDrag(sx, sy))
        .then((nativeStarted) => {
          if (nativeStarted === false && dragState.current) {
            dragState.current.fallback = true;
            window.addEventListener('pointermove', onMove);
            window.addEventListener('pointerup', onUp);
            window.addEventListener('pointercancel', onUp);
          } else {
            dragState.current = null;
          }
        })
        .catch(() => {
          dragState.current = null;
        });
    } else if (typeof shell.startMove === 'function') {
      shell.startMove();
    }
  };

  const handleTogglePin = () => {
    const shell = window.thinklockShell;
    if (!shell?.togglePin) return;
    try {
      Promise.resolve(shell.togglePin())
        .then((v) => {
          if (typeof v === 'boolean') setPinned(v);
        })
        .catch(() => {});
    } catch {
      /* pin event will sync */
    }
  };

  const fetchWakeStatus = useCallback(() => {
    return fetch('/api/wake-status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setWakeStatus(data);
        return data;
      })
      .catch(() => null);
  }, []);

  useEffect(() => {
    fetch('/api/session')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.token) sessionToken.current = d.token;
      })
      .catch(() => {});
  }, []);

  const scheduleJson = JSON.stringify({ alarms, snoozes, timer, settings });
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/schedule', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: scheduleJson,
      signal: controller.signal,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((res) => {
        if (res?.wake) setWakeStatus(res.wake);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [scheduleJson]);

  useEffect(() => {
    fetchWakeStatus();
    const onFocus = () => fetchWakeStatus();
    const onVis = () => {
      if (document.visibilityState === 'visible') fetchWakeStatus();
    };
    const id = setInterval(fetchWakeStatus, 15_000);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(id);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [fetchWakeStatus]);

  useEffect(() => {
    if (panel === 'settings' || panel === 'wake') fetchWakeStatus();
  }, [panel, fetchWakeStatus]);

  useEffect(() => {
    const dt = deleteTimers.current;
    const st = snoozeTimers.current;
    return () => {
      dt.forEach((id) => clearTimeout(id));
      st.forEach((id) => clearTimeout(id));
    };
  }, []);

  const ensureToken = async () => {
    if (sessionToken.current) return sessionToken.current;
    try {
      const r = await fetch('/api/session');
      if (r.ok) {
        const d = await r.json();
        if (d?.token) sessionToken.current = d.token;
      }
    } catch {
      /* ignore */
    }
    return sessionToken.current;
  };

  const runAwakeAction = async (kind) => {
    const token = await ensureToken();
    try {
      const r = await fetch(`/api/awake/${kind}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-ThinkLock-Token': token },
        body: '{}',
      });
      const data = await r.json().catch(() => null);
      if (data?.wake) setWakeStatus(data.wake);
      else await fetchWakeStatus();
      return data || { ok: false, message: 'No response from ThinkLock launcher.' };
    } catch {
      return { ok: false, message: 'Could not reach local ThinkLock server.' };
    }
  };

  const applyKdeRule = async (remove = false) => {
    const token = await ensureToken();
    try {
      const r = await fetch('/api/window-rule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-ThinkLock-Token': token },
        body: JSON.stringify({ remove }),
      });
      const data = await r.json().catch(() => null);
      return data || { ok: false, message: 'Failed to update KDE rule.' };
    } catch {
      return { ok: false, message: 'Could not reach local ThinkLock server.' };
    }
  };

  useTicker((t) => {
    setNow(t);

    const { alarms: next, due, missed } = collectDue(alarms, t);
    if (next !== alarms) setAlarms(next);
    due.forEach((a) => {
      if (deletingIds.includes(a.id)) return;
      enqueue({ key: `a${a.id}-${a.nextAt}`, kind: 'alarm', title: a.label || 'Alarm', tone: a.tone, alarm: a });
    });
    if (missed.length) notify(`Missed alarm: ${missed[0].label || 'Alarm'} (${missed[0].time})`);

    const ready = snoozes.filter((s) => s.at <= t);
    if (ready.length) {
      setSnoozes((list) => list.filter((s) => s.at > t));
      ready
        .filter((s) => t - s.at <= GRACE_MS && !deletingSnoozeIds.includes(s.id))
        .forEach((s) =>
          enqueue({ key: `s${s.id}`, kind: 'alarm', title: s.label || 'Alarm', tone: s.tone, alarm: s })
        );
    }

    if (timer.status === 'running' && t >= timer.endAt) {
      if (t - timer.endAt <= GRACE_MS) {
        enqueue({ key: `t${timer.endAt}`, kind: 'timer', title: "Time's up" });
      } else {
        notify('Timer finished while ThinkLock was closed');
      }
      setTimer((x) => ({ ...x, status: 'idle', endAt: null }));
    }

    if (ring) {
      const s = sound.current;
      if (s.key !== ring.key) sound.current = { key: ring.key, since: t, next: 0 };
      const { since, next: at } = sound.current;
      if (t - since > AUTO_SILENCE_MS) {
        stopRing();
        notify(`Alarm auto-silenced (${toHHMM(since)})`);
      } else if (t >= at) {
        sound.current.next = t + playTone(ring.tone || settings.tone, settings.volume);
      }
    }
  });

  // ---------- actions ----------
  const signalDismiss = () => {
    fetch('/api/dismiss', { method: 'POST' }).catch(() => {});
  };

  const stopRing = () => {
    notice.current?.close();
    signalDismiss();
    setQueue((q) => q.slice(1));
  };

  const snooze = () => {
    if (!ring || ring.kind === 'timer' || activeSnoozeMinutes <= 0) return;
    if (ring.kind === 'alarm') {
      const a = ring.alarm;
      setSnoozes((list) => [
        ...list,
        {
          id: newId(),
          at: Date.now() + activeSnoozeMinutes * 60_000,
          label: a.label,
          tone: a.tone,
          snooze: a.snooze ?? null,
        },
      ]);
    }
    stopRing();
  };

  const markAdded = (id) => {
    setAddedId(id);
    setTimeout(() => setAddedId((cur) => (cur === id ? null : cur)), 450);
  };

  const saveAlarm = (a) => {
    const id = a.id || newId();
    const item = schedule({ ...a, id });
    setAlarms((list) => (a.id ? list.map((x) => (x.id === a.id ? item : x)) : [...list, item]));
    if (!a.id) markAdded(id);
    setEditing(null);
  };

  const restoreAlarm = (snapshot) => {
    const pending = deleteTimers.current.get(snapshot.id);
    if (pending) {
      clearTimeout(pending);
      deleteTimers.current.delete(snapshot.id);
      setDeletingIds((ids) => ids.filter((x) => x !== snapshot.id));
    } else {
      const rescheduled = schedule(snapshot);
      setAlarms((list) => (list.some((x) => x.id === snapshot.id) ? list : [...list, rescheduled]));
      markAdded(snapshot.id);
    }
    setToast(null);
  };

  const deleteAlarm = (id) => {
    const snapshot = alarms.find((a) => a.id === id);
    if (!snapshot || deletingIds.includes(id)) return;
    setEditing(null);
    setQueue((q) => q.filter((item) => item.alarm?.id !== id));
    setDeletingIds((ids) => [...ids, id]);

    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const delay = reduced ? 0 : DELETE_MS;
    const timerId = setTimeout(() => {
      deleteTimers.current.delete(id);
      setAlarms((list) => list.filter((a) => a.id !== id));
      setDeletingIds((ids) => ids.filter((x) => x !== id));
    }, delay);
    deleteTimers.current.set(id, timerId);

    notify(`Deleted ${snapshot.time}`, {
      kind: 'delete',
      undo: () => restoreAlarm(snapshot),
    });
  };

  const cancelSnooze = (id) => {
    if (deletingSnoozeIds.includes(id)) return;
    setDeletingSnoozeIds((ids) => [...ids, id]);
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const timerId = setTimeout(() => {
      snoozeTimers.current.delete(id);
      setSnoozes((list) => list.filter((s) => s.id !== id));
      setDeletingSnoozeIds((ids) => ids.filter((x) => x !== id));
    }, reduced ? 0 : SNOOZE_EXIT_MS);
    snoozeTimers.current.set(id, timerId);
  };

  const toggleAlarm = (id, enabled) =>
    setAlarms((list) => list.map((a) => (a.id === id ? schedule({ ...a, enabled }) : a)));
  const newAlarm = () =>
    setEditing({ time: '07:00', label: '', days: [], tone: '', icon: 'sun', snooze: null, enabled: true });

  const timerControls = {
    setDuration: (s) =>
      setTimer({ status: 'idle', duration: s, total: s * 1000, remaining: s * 1000, endAt: null }),
    start: () => {
      unlockAudio();
      setTimer((x) => {
        if (x.status === 'running') return x;
        const left = x.status === 'paused' ? x.remaining : x.duration * 1000;
        const total = x.status === 'paused' ? x.total : left;
        return { ...x, status: 'running', total, endAt: Date.now() + left };
      });
    },
    pause: () =>
      setTimer((x) =>
        x.status === 'running'
          ? { ...x, status: 'paused', remaining: Math.max(0, x.endAt - Date.now()), endAt: null }
          : x
      ),
    cancel: () => setTimer((x) => ({ ...x, status: 'idle', endAt: null })),
    addMinute: () =>
      setTimer((x) => {
        if (x.status === 'running') return { ...x, endAt: x.endAt + 60_000, total: x.total + 60_000 };
        if (x.status === 'paused') return { ...x, remaining: x.remaining + 60_000, total: x.total + 60_000 };
        return x;
      }),
  };

  const swControls = {
    toggle: () =>
      setSw((s) =>
        s.startedAt ? { ...s, startedAt: null, acc: elapsedOf(s) } : { ...s, startedAt: Date.now() }
      ),
    lap: () => setSw((s) => (s.startedAt ? { ...s, laps: [...s.laps, elapsedOf(s)] } : s)),
    reset: () => setSw({ startedAt: null, acc: 0, laps: [] }),
  };

  const extendTimer = () => {
    stopRing();
    setTimer((x) => ({ ...x, status: 'running', total: 60_000, endAt: Date.now() + 60_000 }));
  };

  const testRing = () => {
    unlockAudio();
    setPanel(null);
    enqueue({ key: `test${Date.now()}`, kind: 'test', title: 'Test alarm' });
  };

  const runCommand = (raw) => {
    const [cmd, ...rest] = raw.split(/\s+/);
    const arg = rest.join(' ');
    switch (cmd.toLowerCase()) {
      case 'help':
        return [
          'set HH:MM [name]      add a one-time alarm',
          'list                  show alarms',
          'timer 90 | 5m | 1:30  set and start a timer',
          'start | pause         control the timer',
          'sw start|stop|lap|reset',
          'ring | snooze | stopalarm',
          `vol 0-100 | tone ${TONES.map((t) => t.id).join('|')}`,
          'theme | awake | clear',
        ].join('\n');
      case 'set': {
        const m = (rest[0] || '').match(/^(\d{1,2}):(\d{2})$/);
        if (!m || +m[1] > 23 || +m[2] > 59) return 'Use a 24-hour time, for example: set 07:15 Coffee';
        const time = `${m[1].padStart(2, '0')}:${m[2]}`;
        const label = rest.slice(1).join(' ') || 'Terminal alarm';
        const id = newId();
        setAlarms((list) => [
          ...list,
          schedule({ id, time, label, days: [], tone: '', icon: 'sun', snooze: null, enabled: true }),
        ]);
        markAdded(id);
        return `Alarm set for ${time} (${label}).`;
      }
      case 'list':
        return (
          alarms
            .map((a) => `${a.enabled ? '[on ]' : '[off]'} ${a.time}  ${a.label || 'Alarm'}  (${describeDays(a.days)})`)
            .join('\n') || 'No alarms.'
        );
      case 'timer': {
        const s = parseDuration(arg);
        if (!s) return 'Give a length, for example: timer 90, timer 5m, timer 1:30';
        timerControls.setDuration(s);
        timerControls.start();
        setTab('timer');
        return `Timer started: ${formatDuration(s * 1000)}.`;
      }
      case 'start':
        timerControls.start();
        setTab('timer');
        return 'Timer running.';
      case 'pause':
        timerControls.pause();
        return 'Timer paused.';
      case 'sw': {
        const a = arg.toLowerCase();
        if (a === 'start' && !sw.startedAt) swControls.toggle();
        else if (a === 'stop' && sw.startedAt) swControls.toggle();
        else if (a === 'lap') swControls.lap();
        else if (a === 'reset') swControls.reset();
        else if (!['start', 'stop'].includes(a)) return 'Use: sw start|stop|lap|reset';
        setTab('stopwatch');
        return `Stopwatch ${a}: ${formatStopwatch(elapsedOf(sw))}`;
      }
      case 'ring':
        testRing();
        return 'Ringing.';
      case 'snooze':
        if (!ring) return 'Nothing is ringing.';
        if (activeSnoozeMinutes <= 0) return 'Snooze is disabled for this alarm.';
        snooze();
        return `Snoozed for ${activeSnoozeMinutes}m.`;
      case 'stopalarm':
        setQueue([]);
        notice.current?.close();
        signalDismiss();
        timerControls.cancel();
        return 'Stopped all sounds and the timer.';
      case 'vol': {
        const v = Number(arg);
        if (!arg || Number.isNaN(v)) return 'Use: vol 0-100';
        const clamped = Math.max(0, Math.min(100, Math.round(v)));
        update({ volume: clamped });
        return `Volume ${clamped}%.`;
      }
      case 'tone': {
        const t = TONES.find((x) => x.id === arg.toLowerCase().replace(/\s/g, ''));
        if (!t) return `Use: tone ${TONES.map((x) => x.id).join('|')}`;
        update({ tone: t.id });
        playTone(t.id, settings.volume);
        return `Sound: ${t.name}.`;
      }
      case 'theme':
        setTheme((x) => (x === 'day' ? 'night' : 'day'));
        return `Switched to ${theme === 'day' ? 'night' : 'day'}.`;
      case 'awake':
      case 'wake':
      case 'systemd': {
        const p = normalizePlatform(wakeStatus?.platform);
        const guide = getSetupGuide(p === 'linux' || p === 'windows' || p === 'macos' ? p : 'web', wakeStatus);
        const cmds = guide.steps.filter((s) => s.cmd).map((s) => `  ${s.cmd}`).join('\n');
        return `${guide.title} (${wakeStatus?.active ? 'AWAKE' : 'Not awake'})\n${cmds || guide.note}`;
      }
      default:
        return `Unknown command "${cmd}". Type "help".`;
    }
  };

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'day' ? '#F2ECE3' : '#141211');
  }, [theme]);

  const timerLeft = timer.status === 'running' ? timer.endAt - now : timer.remaining;
  const timerText = timer.status === 'idle' ? null : formatDuration(timerLeft);
  const swText = sw.startedAt || sw.acc ? formatStopwatch(elapsedOf(sw, now)).split('.')[0] : null;

  useEffect(() => {
    document.title = ring ? `${ring.title} - ThinkLock` : timerText ? `${timerText} - ThinkLock` : 'ThinkLock';
  }, [ring, timerText]);

  useEffect(() => {
    if (!toast) return undefined;
    const id = setTimeout(() => setToast(null), toast.undo ? 5500 : 7000);
    return () => clearTimeout(id);
  }, [toast]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
      if (e.target.closest('input, textarea, [role="slider"], [role="spinbutton"]')) return;
      const key = e.key.toLowerCase();
      if (key === '1' || key === '2' || key === '3') setTab(TABS[Number(key) - 1].id);
      else if (key === 'n') {
        e.preventDefault();
        setTab('alarms');
        newAlarm();
      } else if (key === '`') {
        e.preventDefault();
        setPanel('terminal');
      } else if (key === ' ' && !e.target.closest('button')) {
        e.preventDefault();
        if (tab === 'stopwatch') swControls.toggle();
        if (tab === 'timer') (timer.status === 'running' ? timerControls.pause : timerControls.start)();
      } else if (key === 'l' && tab === 'stopwatch') swControls.lap();
      else if (key === 'r' && tab === 'stopwatch') swControls.reset();
      else if (key === 'r' && tab === 'timer') timerControls.cancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const running = { timer: timerText, stopwatch: swText };

  return (
    <div className="app" onPointerDown={onAppPointerDown}>
      {isFrameless && (
        <div className="win-bar">
          <div className="win-brand">
            <GripVertical size={13} className="win-grip" aria-hidden="true" />
            <span>ThinkLock</span>
          </div>
          <div className="win-actions">
            <button
              type="button"
              className={`win-ctrl is-pin ${pinned ? 'is-pinned' : ''}`}
              onClick={handleTogglePin}
              aria-pressed={pinned}
              aria-label={pinned ? 'Unpin window' : 'Pin on top'}
              title={pinned ? 'Unpin window' : 'Pin on top'}
            >
              <Pin size={12} />
            </button>
            <button
              type="button"
              className="win-ctrl is-min"
              onClick={() => window.thinklockShell?.minimize?.()}
              aria-label="Minimize window"
              title="Minimize"
            >
              <Minus size={13} />
            </button>
            <button
              type="button"
              className="win-ctrl is-close"
              onClick={() => window.thinklockShell?.close?.()}
              aria-label="Close window"
              title="Close"
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      <div className="topbar">
        <ThemeSwitch isDay={theme === 'day'} onToggle={() => setTheme(theme === 'day' ? 'night' : 'day')} />
        <button
          type="button"
          className="icon-btn"
          onClick={() => setPanel('settings')}
          aria-label="Settings"
          title="Settings"
        >
          <SettingsIcon size={16} />
        </button>
      </div>

      <main>
        {tab === 'alarms' && (
          <Alarms
            key="alarms"
            alarms={alarms}
            snoozes={snoozes}
            now={now}
            hour12={settings.hour12}
            deletingIds={deletingIds}
            addedId={addedId}
            deletingSnoozeIds={deletingSnoozeIds}
            onToggle={toggleAlarm}
            onEdit={setEditing}
            onNew={newAlarm}
            onDelete={deleteAlarm}
            onCancelSnooze={cancelSnooze}
          />
        )}
        {tab === 'timer' && <Timer key="timer" timer={timer} now={now} controls={timerControls} />}
        {tab === 'stopwatch' && <Stopwatch key="stopwatch" sw={sw} controls={swControls} />}
      </main>

      {toast && (
        <div className="toast" role="status">
          {toast.kind === 'delete' ? <Trash2 size={14} /> : <BellOff size={14} />}
          <span>{toast.text}</span>
          {toast.undo ? (
            <button type="button" className="toast-undo" onClick={toast.undo}>
              Undo
            </button>
          ) : (
            <button type="button" className="toast-dismiss" onClick={() => setToast(null)} aria-label="Dismiss">
              Dismiss
            </button>
          )}
        </div>
      )}

      <nav className="tabs" style={{ '--i': Math.max(0, TABS.findIndex((t) => t.id === tab)) }}>
        <span className="tabs-thumb" />
        {TABS.map(({ id, label, Icon }) => (
          <button
            type="button"
            key={id}
            aria-label={label}
            aria-current={tab === id ? 'page' : undefined}
            onClick={() => setTab(id)}
          >
            <Icon size={20} />
            <span className="tab-text">{running[id] || label}</span>
          </button>
        ))}
      </nav>

      {editing && (
        <AlarmEditor
          alarm={editing}
          hour12={settings.hour12}
          defaultSnooze={settings.snooze}
          onSave={saveAlarm}
          onDelete={deleteAlarm}
          onClose={() => setEditing(null)}
          onPreview={(id) => playTone(id, settings.volume)}
        />
      )}
      {panel === 'settings' && (
        <Settings
          settings={settings}
          wakeStatus={wakeStatus}
          update={update}
          onTest={testRing}
          onOpenSetup={() => setPanel('wake')}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === 'wake' && (
        <WakeSetup
          wakeStatus={wakeStatus}
          isFrameless={isFrameless}
          getToken={ensureToken}
          onRunAwakeAction={runAwakeAction}
          onApplyKdeRule={applyKdeRule}
          onBack={() => setPanel('settings')}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === 'terminal' && (
        <Terminal
          prompt={terminalPromptFor(wakeStatus)}
          logs={logs}
          setLogs={setLogs}
          run={runCommand}
          onClose={() => setPanel(null)}
        />
      )}
      {isFrameless && (
        <div
          className="resize-grip"
          aria-hidden="true"
          title="Resize"
          onPointerDown={(e) => {
            if (e.button === 0) window.thinklockShell?.startResize?.();
          }}
        />
      )}
      {ring && (
        <Ringing
          ring={ring}
          now={now}
          hour12={settings.hour12}
          snoozeMinutes={activeSnoozeMinutes}
          onStop={stopRing}
          onSnooze={snooze}
          onExtend={extendTimer}
        />
      )}
    </div>
  );
}
