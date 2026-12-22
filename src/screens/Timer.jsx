import { useRef, useState } from 'react';
import { Check, Pause, Play, Plus, X } from 'lucide-react';
import Dial from '../components/Dial.jsx';
import { Digits, Sheet, Wheel } from '../components/controls.jsx';
import { formatDuration } from '../lib/time.js';

const PRESETS = [1, 5, 10, 25, 45];

export default function Timer({ timer, now, controls }) {
  const [exact, setExact] = useState(false);
  const idle = timer.status === 'idle';
  const running = timer.status === 'running';
  const remaining = running ? Math.max(0, timer.endAt - now) : timer.remaining;
  const progress = idle ? timer.duration / 3600 : remaining / timer.total;
  const text = formatDuration(idle ? timer.duration * 1000 : remaining);

  return (
    <div className={`screen centered is-${timer.status}`}>
      <Dial
        progress={progress}
        valueLabel="Timer minutes"
        valueNow={Math.round(timer.duration / 60)}
        onDrag={idle ? (p) => controls.setDuration(Math.max(1, Math.round(p * 60)) * 60) : undefined}
      >
        {idle ? (
          <button
            type="button"
            className="dial-time"
            onClick={() => setExact(true)}
            aria-label={`Set exact time, ${text}`}
          >
            <Digits text={text} className={text.length > 5 ? 'long' : ''} />
            <span className="dial-note">Tap to edit</span>
          </button>
        ) : (
          <div className="dial-time">
            <Digits text={text} className={text.length > 5 ? 'long' : ''} />
            <span className="dial-note">{running ? 'Running' : 'Paused'}</span>
          </div>
        )}
      </Dial>

      <div className={`presets ${idle ? '' : 'is-hidden'}`}>
        {PRESETS.map((m) => (
          <button
            type="button"
            key={m}
            disabled={!idle}
            aria-label={`${m} minutes`}
            aria-pressed={timer.duration === m * 60}
            onClick={() => controls.setDuration(m * 60)}
            style={{ '--p': m / 60 }}
          >
            <span>{m}m</span>
          </button>
        ))}
      </div>

      <div className="transport">
        {!idle && (
          <button type="button" className="btn ghost transport-side" onClick={controls.cancel} aria-label="Cancel timer">
            <X size={15} />
            <span>Cancel</span>
          </button>
        )}
        <button
          type="button"
          className="btn primary pill"
          onClick={running ? controls.pause : controls.start}
          aria-label={running ? 'Pause' : idle ? 'Start' : 'Resume'}
        >
          {running ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}
          <span>{running ? 'Pause' : idle ? 'Start' : 'Resume'}</span>
        </button>
        {!idle && (
          <button type="button" className="btn ghost transport-side" onClick={controls.addMinute} aria-label="Add one minute">
            <Plus size={14} />
            <span>1m</span>
          </button>
        )}
      </div>

      {exact && (
        <ExactSheet
          seconds={timer.duration}
          onClose={() => setExact(false)}
          onSet={(s) => {
            controls.setDuration(s);
            setExact(false);
          }}
        />
      )}
    </div>
  );
}

function ExactSheet({ seconds, onSet, onClose }) {
  const [h, setH] = useState(Math.floor(seconds / 3600));
  const [m, setM] = useState(Math.floor((seconds % 3600) / 60));
  const [s, setS] = useState(seconds % 60);
  const total = h * 3600 + m * 60 + s;
  const hRef = useRef(null);
  const mRef = useRef(null);
  const sRef = useRef(null);
  const pending = useRef(null);

  const focusEl = (ref) =>
    requestAnimationFrame(() => {
      ref.current?.focus({ preventScroll: true });
      ref.current?.select();
    });

  return (
    <Sheet
      title="Set timer"
      onClose={() => {
        const fn = pending.current;
        pending.current = null;
        if (fn) fn();
        else onClose();
      }}
    >
      {(requestClose) => (
        <form
          className="editor-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!total) return;
            pending.current = () => onSet(total);
            requestClose();
          }}
        >
          <div className="drum-panel">
            <div className="wheels">
              <Wheel label="Hours" caption="Hr" count={24} value={h} inputRef={hRef} onChange={setH} onNext={() => focusEl(mRef)} />
              <b className="wheel-colon" aria-hidden="true">:</b>
              <Wheel label="Minutes" caption="Min" count={60} value={m} inputRef={mRef} onChange={setM} onPrev={() => focusEl(hRef)} onNext={() => focusEl(sRef)} />
              <b className="wheel-colon" aria-hidden="true">:</b>
              <Wheel label="Seconds" caption="Sec" count={60} value={s} inputRef={sRef} onChange={setS} onPrev={() => focusEl(mRef)} />
            </div>
          </div>
          <div className="sheet-actions">
            <button type="submit" className="btn primary" disabled={!total}>
              <Check size={17} strokeWidth={2.5} />
              <span>Set timer</span>
            </button>
          </div>
        </form>
      )}
    </Sheet>
  );
}
