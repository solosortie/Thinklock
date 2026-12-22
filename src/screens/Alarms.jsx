import { useEffect, useRef, useState } from 'react';
import { BellOff, Check, Plus, Trash2 } from 'lucide-react';
import Sky from '../components/Sky.jsx';
import { Sheet, SnoozeControl, Toggle, Wheel } from '../components/controls.jsx';
import { TONES } from '../lib/audio.js';
import { ALARM_ICONS, TONE_ICONS } from '../lib/icons.js';
import { DAY_NAMES, describeDays, formatClock, pad, toHHMM, until } from '../lib/time.js';

const hoursOf = (time) => Number(time.slice(0, 2)) + Number(time.slice(3)) / 60;

function Time({ time, hour12, className }) {
  const { main, suffix } = formatClock(time, hour12);
  return (
    <span className={className}>
      {main}
      {suffix && <em>{suffix}</em>}
    </span>
  );
}

/** Warm-glass icon chip tucked inside the Label bar; opens a frosted horizontal dock popover. */
function IconDock({ icon, onChange }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const ActiveIcon = ALARM_ICONS[icon] || ALARM_ICONS.sun;

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className="icon-dock">
      <button
        type="button"
        className={`icon-dock-btn ${open ? 'is-open' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Alarm icon: ${icon}`}
        title="Change icon"
        onClick={() => setOpen((v) => !v)}
      >
        <ActiveIcon size={16} />
      </button>

      {open && (
        <div className="icon-dock-menu" role="menu" aria-label="Choose icon">
          {Object.entries(ALARM_ICONS).map(([id, Icon]) => (
            <button
              type="button"
              key={id}
              role="menuitemradio"
              aria-checked={icon === id}
              aria-label={id}
              title={id}
              onClick={() => {
                onChange(id);
                setOpen(false);
              }}
            >
              <Icon size={16} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function Alarms({
  alarms,
  snoozes,
  now,
  hour12,
  deletingIds,
  addedId,
  deletingSnoozeIds,
  onToggle,
  onEdit,
  onNew,
  onDelete,
  onCancelSnooze,
}) {
  const liveAlarms = alarms.filter((a) => !deletingIds.includes(a.id));
  const liveSnoozes = snoozes.filter((s) => !deletingSnoozeIds.includes(s.id));

  const next = [
    ...liveAlarms.filter((a) => a.enabled && a.nextAt).map((a) => ({ at: a.nextAt, label: a.label || 'Alarm' })),
    ...liveSnoozes.map((s) => ({ at: s.at, label: `${s.label || 'Alarm'} (snoozed)` })),
  ].sort((a, b) => a.at - b.at)[0];

  const sorted = [...alarms].sort((a, b) => a.time.localeCompare(b.time));
  const shown = toHHMM(next ? next.at : now);
  const activeCount = liveAlarms.filter((a) => a.enabled).length;

  return (
    <div className="screen alarms">
      <section className="hero">
        <Sky time={hoursOf(shown)} />
        <div className="hero-text">
          {next ? (
            <>
              <span className="hero-eyebrow">Next alarm</span>
              <Time time={shown} hour12={hour12} className="hero-time" />
              <span className="pill-chip">
                <i className="ping" />
                <span className="pill-label">{next.label}</span>
                <span aria-hidden="true">&middot;</span>
                <span>{until(next.at, now)}</span>
              </span>
            </>
          ) : (
            <>
              <span className="hero-eyebrow">No active alarm</span>
              <Time time={shown} hour12={hour12} className="hero-time is-dim" />
              <span className="pill-chip">
                <BellOff size={14} />
                <span>All alarms off</span>
              </span>
            </>
          )}
        </div>
      </section>

      {snoozes.map((s) => {
        const isLeaving = deletingSnoozeIds.includes(s.id);
        return (
          <div className={`collapse-slot ${isLeaving ? 'is-leaving' : ''}`} key={s.id}>
            <div className="collapse-inner">
              <div className="snooze-banner">
                <span className="snooze-banner-text">
                  <b>Snoozed</b>
                  <span className="snooze-banner-label">{s.label || 'Alarm'}</span>
                  <Time time={toHHMM(s.at)} hour12={hour12} className="snooze-banner-at" />
                </span>
                <button type="button" className="snooze-cancel" onClick={() => onCancelSnooze(s.id)}>
                  Cancel
                </button>
              </div>
            </div>
          </div>
        );
      })}

      <div className="section-head">
        <span>Alarms</span>
        <span className="section-count">
          {activeCount} of {liveAlarms.length} on
        </span>
      </div>

      {sorted.length === 0 ? (
        <div className="empty-state">
          <p>No alarms yet.</p>
          <button type="button" className="btn ghost" onClick={onNew}>
            <Plus size={16} />
            <span>Add an alarm</span>
          </button>
        </div>
      ) : (
        <ul className="alarm-list">
          {sorted.map((a) => {
            const Icon = ALARM_ICONS[a.icon] || ALARM_ICONS.sun;
            const isDeleting = deletingIds.includes(a.id);
            const isAdded = addedId === a.id;
            return (
              <li
                key={a.id}
                className={`alarm-slot ${isDeleting ? 'is-leaving' : ''} ${isAdded ? 'is-entering' : ''}`}
              >
                <div className="collapse-inner">
                  <div className={`alarm-card ${a.enabled ? '' : 'is-off'}`}>
                    <Sky time={hoursOf(a.time)} mini />
                    <button
                      type="button"
                      className="alarm-open"
                      disabled={isDeleting}
                      onClick={() => onEdit(a)}
                      aria-label={`Edit alarm ${a.time} ${a.label || ''}`}
                    >
                      <span className="alarm-top">
                        <Time time={a.time} hour12={hour12} className="alarm-time" />
                        <span className="alarm-label">{a.label || 'Alarm'}</span>
                      </span>
                      <span className="alarm-meta">
                        <span className="meta-icon">
                          <Icon size={12} />
                        </span>
                        <span>{describeDays(a.days)}</span>
                      </span>
                    </button>
                    <div className="alarm-right">
                      <button
                        type="button"
                        className="row-del"
                        disabled={isDeleting}
                        onClick={(e) => {
                          e.stopPropagation();
                          onDelete(a.id);
                        }}
                        aria-label={`Delete alarm ${a.time}`}
                        title="Delete"
                      >
                        <Trash2 size={14} />
                      </button>
                      <Toggle
                        checked={a.enabled}
                        onChange={(v) => onToggle(a.id, v)}
                        label={`Alarm ${a.time}`}
                      />
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <button type="button" className="fab" onClick={onNew} aria-label="New alarm">
        <Plus size={18} strokeWidth={2.5} />
        <span>New alarm</span>
      </button>
    </div>
  );
}

export function AlarmEditor({ alarm, hour12, defaultSnooze, onSave, onDelete, onClose, onPreview }) {
  const [h0, m0] = alarm.time.split(':').map(Number);
  const [hour, setHour] = useState(h0);
  const [minute, setMinute] = useState(m0);
  const [label, setLabel] = useState(alarm.label || '');
  const [days, setDays] = useState(alarm.days || []);
  const [tone, setTone] = useState(alarm.tone || '');
  const [icon, setIcon] = useState(alarm.icon || 'sun');
  const [snooze, setSnooze] = useState(typeof alarm.snooze === 'number' ? alarm.snooze : null);
  const hourInputRef = useRef(null);
  const minInputRef = useRef(null);
  const pendingAction = useRef(null);

  const effectiveSnooze = snooze === null ? defaultSnooze : snooze;

  const focusEl = (ref) =>
    requestAnimationFrame(() => {
      ref.current?.focus({ preventScroll: true });
      ref.current?.select();
    });

  const handleCloseDone = () => {
    const action = pendingAction.current;
    pendingAction.current = null;
    if (action) action();
    else onClose();
  };

  return (
    <Sheet title={alarm.id ? 'Edit alarm' : 'New alarm'} onClose={handleCloseDone}>
      {(requestClose) => (
        <form
          className="editor-form"
          onSubmit={(e) => {
            e.preventDefault();
            pendingAction.current = () =>
              onSave({
                ...alarm,
                time: `${pad(hour)}:${pad(minute)}`,
                label: label.trim(),
                days: [...days].sort((a, b) => a - b),
                tone,
                icon,
                snooze,
                enabled: true,
              });
            requestClose();
          }}
        >
          <div className="editor-sky">
            <Sky time={hour + minute / 60} />
            <div className="time-stage">
              <div className="drum-capsule">
                <div className="wheels">
                  {hour12 ? (
                    <Wheel
                      label="Hour"
                      caption="Hour"
                      count={12}
                      value={hour % 12}
                      inputRef={hourInputRef}
                      format={(v) => pad(v || 12)}
                      onChange={(v) => setHour(v + (hour >= 12 ? 12 : 0))}
                      onNext={() => focusEl(minInputRef)}
                    />
                  ) : (
                    <Wheel
                      label="Hour"
                      caption="Hour"
                      count={24}
                      value={hour}
                      inputRef={hourInputRef}
                      onChange={setHour}
                      onNext={() => focusEl(minInputRef)}
                    />
                  )}
                  <b className="wheel-colon" aria-hidden="true">:</b>
                  <Wheel
                    label="Minute"
                    caption="Min"
                    count={60}
                    value={minute}
                    inputRef={minInputRef}
                    onChange={setMinute}
                    onPrev={() => focusEl(hourInputRef)}
                  />
                </div>
              </div>

              {hour12 && (
                <div className="ampm-stack" role="radiogroup" aria-label="AM or PM">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={hour < 12}
                    onClick={() => setHour(hour % 12)}
                  >
                    AM
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={hour >= 12}
                    onClick={() => setHour((hour % 12) + 12)}
                  >
                    PM
                  </button>
                </div>
              )}
            </div>
            <span className="sky-hint" aria-hidden="true">Scroll or click digits to type</span>
          </div>

          <div className="label-card">
            <IconDock icon={icon} onChange={setIcon} />
            <input
              type="text"
              className="label-input"
              value={label}
              maxLength={60}
              placeholder="Alarm label (e.g. Morning wake)"
              aria-label="Alarm label"
              onChange={(e) => setLabel(e.target.value)}
            />
          </div>

          <div className="panel-card">
            <div className="card-head">
              <span className="card-title">Repeat</span>
              <span className="card-meta">{describeDays(days)}</span>
            </div>
            <div className="day-grid" role="group" aria-label="Repeat">
              {DAY_NAMES.map((d, i) => (
                <button
                  type="button"
                  key={d}
                  aria-pressed={days.includes(i)}
                  aria-label={d}
                  onClick={() => setDays(days.includes(i) ? days.filter((x) => x !== i) : [...days, i])}
                >
                  {d.slice(0, 2)}
                </button>
              ))}
            </div>
          </div>

          <div className="panel-card">
            <div className="card-head">
              <span className="card-title">Sound</span>
              <button
                type="button"
                className={`card-link ${tone === '' ? 'is-muted' : ''}`}
                disabled={tone === ''}
                onClick={() => setTone('')}
              >
                {tone === '' ? 'Using default' : 'Use default'}
              </button>
            </div>
            <div className="sound-tiles" role="radiogroup" aria-label="Sound">
              {TONES.map((t) => {
                const ToneIcon = TONE_ICONS[t.id];
                return (
                  <button
                    type="button"
                    key={t.id}
                    role="radio"
                    aria-checked={tone === t.id}
                    title={t.hint}
                    onClick={() => {
                      setTone(t.id);
                      onPreview(t.id);
                    }}
                  >
                    <span className="tile-icon">
                      <ToneIcon size={15} />
                    </span>
                    <span className="tile-name">{t.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="panel-card">
            <div className="card-head">
              <span className="card-title">Snooze</span>
              <button
                type="button"
                className={`card-link ${snooze === null ? 'is-muted' : ''}`}
                disabled={snooze === null}
                onClick={() => setSnooze(null)}
              >
                {snooze === null
                  ? `Default (${defaultSnooze === 0 ? 'Off' : `${defaultSnooze}m`})`
                  : 'Use default'}
              </button>
            </div>
            <SnoozeControl label="Alarm snooze" value={effectiveSnooze} onChange={(m) => setSnooze(m)} />
          </div>

          <div className="sheet-actions">
            {alarm.id && (
              <button
                type="button"
                className="btn danger"
                onClick={() => {
                  pendingAction.current = () => onDelete(alarm.id);
                  requestClose();
                }}
              >
                <Trash2 size={15} />
                <span>Delete</span>
              </button>
            )}
            <button type="submit" className="btn primary">
              <Check size={17} strokeWidth={2.5} />
              <span>Save alarm</span>
            </button>
          </div>
        </form>
      )}
    </Sheet>
  );
}
