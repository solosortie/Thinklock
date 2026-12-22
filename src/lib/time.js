// Pure time logic: no React, no DOM, so it can be tested with `npm test`.

export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Alarms fired later than this are reported as missed instead of ringing. */
export const GRACE_MS = 15 * 60_000;

export const pad = (n) => String(n).padStart(2, '0');

/** JS weekday (Sun=0) to ours (Mon=0). */
export const weekday = (date) => (date.getDay() + 6) % 7;

/** Next moment strictly after `from` that matches "HH:MM" on one of `days` (empty = any day). */
export function nextOccurrence(time, days, from = Date.now()) {
  const [h, m] = time.split(':').map(Number);
  for (let offset = 0; offset <= 7; offset++) {
    const d = new Date(from);
    d.setDate(d.getDate() + offset);
    d.setHours(h, m, 0, 0);
    if (d.getTime() > from && (!days.length || days.includes(weekday(d)))) return d.getTime();
  }
  return null;
}

/** Return the alarm with `nextAt` recalculated (null when switched off). */
export function schedule(alarm, from = Date.now()) {
  return { ...alarm, nextAt: alarm.enabled ? nextOccurrence(alarm.time, alarm.days, from) : null };
}

/**
 * Split alarms into those due now and those missed, and move each one on.
 * Returns the same array when nothing is due.
 */
export function collectDue(alarms, now = Date.now()) {
  const due = [];
  const missed = [];
  const next = alarms.map((a) => {
    if (!a.enabled || !a.nextAt || a.nextAt > now) return a;
    (now - a.nextAt <= GRACE_MS ? due : missed).push(a);
    // One-off alarms switch themselves off after firing.
    return schedule({ ...a, enabled: a.days.length > 0 }, now);
  });
  return { alarms: due.length || missed.length ? next : alarms, due, missed };
}

export function describeDays(days) {
  if (!days.length) return 'Once';
  const key = [...days].sort((a, b) => a - b).join('');
  if (key === '0123456') return 'Every day';
  if (key === '01234') return 'Weekdays';
  if (key === '56') return 'Weekends';
  return [...days].sort((a, b) => a - b).map((d) => DAY_NAMES[d]).join(', ');
}

export function formatClock(time, hour12) {
  const [h, m] = time.split(':').map(Number);
  if (!hour12) return { main: `${pad(h)}:${pad(m)}`, suffix: '' };
  return { main: `${h % 12 || 12}:${pad(m)}`, suffix: h < 12 ? 'am' : 'pm' };
}

export const toHHMM = (ms) => {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** "in 1 day 3 h", "in 7 h 12 min", "in under a minute" */
export function until(target, now = Date.now()) {
  const mins = Math.ceil((target - now) / 60_000);
  if (mins <= 1) return 'in under a minute';
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  const m = mins % 60;
  if (d) return `in ${d} ${d === 1 ? 'day' : 'days'}${h ? ` ${h} h` : ''}`;
  if (h) return `in ${h} h${m ? ` ${m} min` : ''}`;
  return `in ${m} min`;
}

/** Countdown text. Rounds up so 00:00 appears only when the time is really over. */
export function formatDuration(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function formatStopwatch(ms) {
  const cs = Math.floor(ms / 10) % 100;
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${h ? `${h}:` : ''}${pad(m)}:${pad(s)}.${pad(cs)}`;
}

/** Accepts "90" (seconds), "5m", "1h30m", "45s", "1:30" or "1:02:03". Returns seconds or null. */
export function parseDuration(text) {
  const t = text.trim().toLowerCase();
  let secs = null;
  if (/^\d+$/.test(t)) secs = Number(t);
  else if (/^\d+(:\d{1,2}){1,2}$/.test(t)) secs = t.split(':').reduce((acc, p) => acc * 60 + Number(p), 0);
  else {
    const match = t.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
    if (t && match) secs = (+match[1] || 0) * 3600 + (+match[2] || 0) * 60 + (+match[3] || 0);
  }
  return secs > 0 ? Math.min(secs, 24 * 3600 - 1) : null;
}
