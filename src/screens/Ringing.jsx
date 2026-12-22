import { useEffect, useRef, useState } from 'react';
import { BellRing, ChevronRight, Hourglass, Plus, Square } from 'lucide-react';
import { audioBlocked, unlockAudio } from '../lib/audio.js';
import { formatClock, toHHMM } from '../lib/time.js';

function SlideToStop({ onStop }) {
  const track = useRef(null);
  const start = useRef(null);
  const [x, setX] = useState(0);
  const max = () => Math.max(1, track.current.clientWidth - 58);

  return (
    <div ref={track} className="slide-stop" style={{ '--x': `${x}px` }}>
      <span className="slide-label" aria-hidden="true">
        <span>Slide to stop</span>
        <span className="chevrons">
          <ChevronRight size={16} />
          <ChevronRight size={16} />
        </span>
      </span>
      <button
        type="button"
        autoFocus
        aria-label="Stop alarm"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          start.current = e.clientX - x;
        }}
        onPointerMove={(e) => {
          if (start.current === null) return;
          setX(Math.max(0, Math.min(max(), e.clientX - start.current)));
        }}
        onPointerUp={() => {
          start.current = null;
          if (x > max() * 0.82) onStop();
          else setX(0);
        }}
        onClick={(e) => e.detail === 0 && onStop()}
      >
        <Square size={15} fill="currentColor" />
      </button>
    </div>
  );
}

export default function Ringing({ ring, now, hour12, snoozeMinutes, onStop, onSnooze, onExtend }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    el.showModal();
    return () => el.close();
  }, []);
  const clock = formatClock(toHHMM(now), hour12);
  const isTimer = ring.kind === 'timer';
  const canSnooze = !isTimer && snoozeMinutes > 0;

  return (
    <dialog
      ref={ref}
      className="ringing"
      aria-label={ring.title}
      data-muted={audioBlocked() || undefined}
      onPointerDown={unlockAudio}
      onCancel={(e) => {
        e.preventDefault();
        if (isTimer) onStop();
        else if (canSnooze) onSnooze();
      }}
    >
      <div className="rays" aria-hidden="true" />
      <div className="sunrise" aria-hidden="true" />
      <div className="ring-text">
        <div className="ring-bell">
          <i />
          <i />
          {isTimer ? <Hourglass size={36} /> : <BellRing size={38} />}
        </div>
        <div className="ring-label">{ring.title || (isTimer ? "Time's up" : 'Alarm')}</div>
        <div className="ring-time">
          {isTimer ? '00:00' : clock.main}
          {!isTimer && clock.suffix && <em>{clock.suffix}</em>}
        </div>
        {audioBlocked() && <p className="ring-muted-note">Tap anywhere to enable sound</p>}
      </div>
      <div className="ring-actions">
        {(isTimer || canSnooze) && (
          <button
            type="button"
            className="btn glass snooze-btn"
            onClick={isTimer ? onExtend : onSnooze}
          >
            {isTimer ? (
              <>
                <Plus size={16} />
                <span>Add 1 minute</span>
              </>
            ) : (
              <span>Snooze {snoozeMinutes} min</span>
            )}
          </button>
        )}
        <SlideToStop key={ring.key} onStop={onStop} />
      </div>
    </dialog>
  );
}
