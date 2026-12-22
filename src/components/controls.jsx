import { useCallback, useEffect, useRef, useState } from 'react';
import { Minus, Plus, X } from 'lucide-react';
import { pad } from '../lib/time.js';

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Signature day sky / night sky theme switch. */
export function ThemeSwitch({ isDay, onToggle }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={!isDay}
      aria-label={isDay ? 'Switch to dark theme' : 'Switch to light theme'}
      title={isDay ? 'Dark theme' : 'Light theme'}
      className={`sky ${isDay ? 'is-day' : 'is-night'}`}
      onClick={onToggle}
    >
      <svg className="sky-clouds" viewBox="0 0 64 30" aria-hidden="true">
        <path d="M12 30c0-5 5-8 10-6 1-6 10-9 14-3 1-7 11-11 16-4 2-5 8-7 12-4v17z" fill="#fff" opacity=".48" />
        <path d="M21 30c1-4 6-6 10-3 2-5 10-6 12-2 3-4 10-5 12-1 3-2 6-2 9 0v6z" fill="#fff" opacity=".88" />
      </svg>
      <svg className="sky-stars" viewBox="0 0 64 30" aria-hidden="true">
        <g fill="#E4CCB4">
          <path d="M12 5l.9 2.6 2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9z" />
          <path d="M28 16l.6 1.8 1.8.6-1.8.6-.6 1.8-.6-1.8-1.8-.6 1.8-.6z" />
          <circle cx="7" cy="20" r="1" />
          <circle cx="24" cy="7" r=".85" />
          <circle cx="34" cy="10" r=".65" />
          <circle cx="18" cy="24" r=".75" />
        </g>
      </svg>
      <span className="sky-knob">
        <i />
        <i />
        <i />
      </span>
    </button>
  );
}

/** Signature sun/moon switch shared across alarms and settings. */
export function Toggle({ checked, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={`toggle ${checked ? 'is-on' : ''}`}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
    >
      <span />
    </button>
  );
}

/** Tactile segmented pill bar with smooth sliding dusk thumb. */
export function Segmented({ options, value, onChange, label }) {
  const index = Math.max(0, options.findIndex((o) => o.value === value));
  return (
    <div className="segmented" role="radiogroup" aria-label={label} style={{ '--n': options.length, '--i': index }}>
      <span className="segmented-thumb" />
      {options.map((o) => (
        <button
          type="button"
          key={o.value}
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const SNOOZE_VALUES = [0, 5, 10, 15, 20];

/** Sculpted snooze control: recessed numeric stepper beside quiet quick-pick chips. */
export function SnoozeControl({ value, onChange, label = 'Snooze duration' }) {
  const step = (delta) => {
    if (value === 0 && delta > 0) return onChange(5);
    const next = Math.max(0, Math.min(60, value + delta));
    onChange(next);
  };

  return (
    <div className="snooze-ctrl" role="group" aria-label={label}>
      <div className="snooze-dial">
        <button
          type="button"
          className="dial-step"
          disabled={value <= 0}
          onClick={() => step(-1)}
          aria-label="Decrease snooze minutes"
        >
          <Minus size={14} />
        </button>
        <span className="snooze-val" aria-live="polite">
          {value === 0 ? (
            <strong>Off</strong>
          ) : (
            <>
              <strong>{value}</strong>
              <em>min</em>
            </>
          )}
        </span>
        <button
          type="button"
          className="dial-step"
          disabled={value >= 60}
          onClick={() => step(1)}
          aria-label="Increase snooze minutes"
        >
          <Plus size={14} />
        </button>
      </div>

      <div className="snooze-picks" role="radiogroup" aria-label={`${label} quick picks`}>
        {SNOOZE_VALUES.map((m) => (
          <button
            type="button"
            key={m}
            role="radio"
            aria-checked={value === m}
            className={value === m ? 'is-active' : ''}
            onClick={() => onChange(m)}
          >
            {m === 0 ? 'Off' : `${m}m`}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Signature pill volume slider with warm dusk fill and floating speaker orb. */
export function Slider({ value, min = 0, max = 100, onChange, onCommit, icon, label, suffix = '' }) {
  const fill = (value - min) / (max - min);
  return (
    <label className="slider" style={{ '--fill': fill }}>
      <span className="slider-track" />
      <span className="slider-icon">{icon}</span>
      <span className="slider-value">
        {value}
        {suffix}
      </span>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        aria-label={label}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerUp={onCommit}
        onKeyUp={onCommit}
      />
    </label>
  );
}

const ROW = 38;

/**
 * Unified scroll + direct-type drum picker.
 * Scroll or drag anywhere to spin; tap or tab to the center digits to type directly.
 */
export function Wheel({
  value,
  count,
  onChange,
  label,
  caption,
  inputRef,
  onNext,
  onPrev,
  format = pad,
}) {
  const colRef = useRef(null);
  const localInputRef = useRef(null);
  const elInput = inputRef || localInputRef;
  const drag = useRef(null);
  const [offset, setOffset] = useState(0);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(() => format(value));
  const latest = useRef(value);
  latest.current = value;

  const is12Hour = count === 12 && format(0) === '12';

  useEffect(() => {
    if (!editing) setDraft(format(value));
  }, [value, editing, format]);

  const step = (n) => {
    const next = (((latest.current + n) % count) + count) % count;
    latest.current = next;
    onChange(next);
  };

  useEffect(() => {
    const el = colRef.current;
    if (!el) return undefined;
    let sum = 0;
    const onWheel = (e) => {
      e.preventDefault();
      if (editing) {
        setEditing(false);
        elInput.current?.blur();
      }
      sum += e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
      if (Math.abs(sum) >= 28) {
        step(Math.sign(sum) * Math.max(1, Math.floor(Math.abs(sum) / 120)));
        sum = 0;
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  });

  const onPointerDown = (e) => {
    if (e.target === elInput.current && document.activeElement === elInput.current) return;
    colRef.current?.setPointerCapture(e.pointerId);
    drag.current = { y: e.clientY, moved: false };
  };

  const onPointerMove = (e) => {
    if (!drag.current) return;
    let dy = e.clientY - drag.current.y;
    if (Math.abs(dy) > 5) {
      drag.current.moved = true;
      if (editing) {
        setEditing(false);
        elInput.current?.blur();
      }
    }
    if (!drag.current.moved) return;
    const steps = Math.round(dy / ROW);
    if (steps) {
      step(-steps);
      drag.current.y += steps * ROW;
      dy -= steps * ROW;
    }
    setOffset(dy);
  };

  const onPointerUp = (e) => {
    if (!drag.current) return;
    const wasTap = !drag.current.moved;
    drag.current = null;
    setOffset(0);
    if (wasTap && colRef.current) {
      const box = colRef.current.getBoundingClientRect();
      const rows = Math.round((e.clientY - box.top - box.height / 2) / ROW);
      if (rows !== 0) {
        step(rows);
      } else {
        setDraft(format(latest.current));
        setEditing(true);
        requestAnimationFrame(() => {
          elInput.current?.focus({ preventScroll: true });
          elInput.current?.select();
        });
      }
    }
  };

  const handleInputChange = (e) => {
    const digits = e.target.value.replace(/\D/g, '').slice(0, 2);
    setDraft(digits);
    if (!digits) return;
    const n = Number(digits);
    if (is12Hour) {
      if (digits.length === 1 && n === 0) return;
      const clamped = Math.max(1, Math.min(12, n));
      onChange(clamped % 12);
      if (onNext && (digits.length === 2 || n >= 2)) {
        onNext();
      }
    } else {
      const clamped = Math.max(0, Math.min(count - 1, n));
      onChange(clamped);
      if (onNext && (digits.length === 2 || n * 10 >= count)) {
        onNext();
      }
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      step(-1);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      step(1);
    } else if (e.key === 'PageUp') {
      e.preventDefault();
      step(-5);
    } else if (e.key === 'PageDown') {
      e.preventDefault();
      step(5);
    } else if ((e.key === ':' || e.key === 'ArrowRight') && onNext) {
      e.preventDefault();
      onNext();
    } else if (e.key === 'ArrowLeft' && onPrev && e.currentTarget.selectionStart === 0) {
      e.preventDefault();
      onPrev();
    } else if (e.key === 'Backspace' && !draft && onPrev) {
      e.preventDefault();
      onPrev();
    }
  };

  return (
    <div className="wheel-col">
      {caption && <span className="wheel-caption">{caption}</span>}
      <div
        ref={colRef}
        className={`wheel ${editing ? 'is-editing' : ''}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        title="Scroll or click to type"
      >
        {[-2, -1, 1, 2].map((d) => (
          <span
            key={d}
            aria-hidden="true"
            className="wheel-nbr"
            data-d={Math.abs(d)}
            style={{ transform: `translateY(${d * ROW + offset}px)` }}
          >
            {format((((value + d) % count) + count) % count)}
          </span>
        ))}
        <input
          ref={elInput}
          type="text"
          inputMode="numeric"
          className="wheel-input"
          aria-label={label}
          maxLength={2}
          value={editing ? draft : format(value)}
          style={{ transform: `translateY(${offset}px)` }}
          onFocus={(e) => {
            setDraft(format(latest.current));
            setEditing(true);
            e.target.select();
          }}
          onBlur={() => {
            setEditing(false);
            setDraft(format(latest.current));
          }}
          onChange={handleInputChange}
          onKeyDown={handleKeyDown}
        />
      </div>
    </div>
  );
}

/** Bottom sheet built on <dialog> with warm-glass framing and smooth enter/exit. */
export function Sheet({ title, onClose, headerStart, children }) {
  const ref = useRef(null);
  const bodyRef = useRef(null);
  const timerRef = useRef(null);
  const [localClosing, setLocalClosing] = useState(false);

  const requestClose = useCallback(() => {
    if (localClosing) return;
    if (prefersReducedMotion()) {
      onClose();
      return;
    }
    setLocalClosing(true);
    timerRef.current = setTimeout(() => onClose(), 170);
  }, [localClosing, onClose]);

  useEffect(() => {
    const el = ref.current;
    if (!el.open) {
      el.showModal();
      bodyRef.current?.focus({ preventScroll: true });
    }
    return () => {
      clearTimeout(timerRef.current);
      if (el.open) el.close();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className={`sheet ${localClosing ? 'is-closing' : ''}`}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        requestClose();
      }}
      onClick={(e) => e.target === ref.current && requestClose()}
    >
      <div ref={bodyRef} className="sheet-body" tabIndex={-1}>
        <header>
          <div className="sheet-head-left">
            {headerStart}
            <h2>{title}</h2>
          </div>
          <button type="button" className="icon-btn" onClick={requestClose} aria-label="Close">
            <X size={16} />
          </button>
        </header>
        {typeof children === 'function' ? children(requestClose) : children}
      </div>
    </dialog>
  );
}

/** Digits in fixed-width cells so running times do not wobble. */
export function Digits({ text, className = '' }) {
  return (
    <span className={`digits ${className}`} aria-label={text}>
      {[...text].map((c, i) => (
        <span key={i} aria-hidden="true" className={/\d/.test(c) ? 'd' : 'p'}>
          {c}
        </span>
      ))}
    </span>
  );
}
