import { useRef } from 'react';

/**
 * The soft sunset sweep shared by the timer and stopwatch.
 * `progress` runs 0..1 clockwise from 12 o'clock. With `onDrag` the edge can be dragged.
 */
export default function Dial({ progress, onDrag, valueLabel, valueNow, children }) {
  const ref = useRef(null);
  const last = useRef(null);
  const angle = Math.max(0, Math.min(1, progress)) * 360;

  const read = (e) => {
    const box = ref.current.getBoundingClientRect();
    const x = e.clientX - box.left - box.width / 2;
    const y = e.clientY - box.top - box.height / 2;
    let p = (Math.atan2(x, -y) / (Math.PI * 2) + 1) % 1;
    // Stop at the ends instead of jumping across 12 o'clock.
    if (last.current !== null && Math.abs(p - last.current) > 0.5) p = last.current > 0.5 ? 1 : 0;
    last.current = p;
    onDrag(p);
  };

  const handlers = onDrag
    ? {
        role: 'slider',
        tabIndex: 0,
        'aria-label': valueLabel,
        'aria-valuemin': 1,
        'aria-valuemax': 60,
        'aria-valuenow': valueNow,
        onPointerDown: (e) => {
          if (e.target.closest('button')) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          last.current = null;
          read(e);
        },
        onPointerMove: (e) => e.currentTarget.hasPointerCapture(e.pointerId) && read(e),
        onKeyDown: (e) => {
          const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key];
          if (!d) return;
          e.preventDefault();
          onDrag((valueNow + d) / 60);
        },
      }
    : {};

  return (
    <div ref={ref} className={`dial ${onDrag ? 'is-draggable' : ''}`} style={{ '--angle': `${angle}deg` }} {...handlers}>
      <div className="dial-ticks" />
      <div className="dial-sweep" />
      {onDrag && (
        <div className="dial-hand">
          <span />
        </div>
      )}
      <div className="dial-center">{children}</div>
    </div>
  );
}
