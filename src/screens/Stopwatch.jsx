import { useEffect, useState } from 'react';
import { Flag, Pause, Play, RotateCcw } from 'lucide-react';
import Dial from '../components/Dial.jsx';
import { Digits } from '../components/controls.jsx';
import { formatStopwatch } from '../lib/time.js';

export const elapsedOf = (sw, now = Date.now()) => sw.acc + (sw.startedAt ? now - sw.startedAt : 0);

export default function Stopwatch({ sw, controls }) {
  const running = !!sw.startedAt;
  const [, setFrame] = useState(0);
  useEffect(() => {
    if (!running) return undefined;
    let id = requestAnimationFrame(function loop() {
      setFrame((f) => f + 1);
      id = requestAnimationFrame(loop);
    });
    return () => cancelAnimationFrame(id);
  }, [running]);

  const elapsed = elapsedOf(sw);
  const [main, cs] = formatStopwatch(elapsed).split('.');
  const splits = sw.laps.map((t, i) => t - (sw.laps[i - 1] || 0));
  const best = splits.length > 1 ? Math.min(...splits) : null;
  const worst = splits.length > 1 ? Math.max(...splits) : null;

  return (
    <div className={`screen centered ${running ? 'is-running' : ''} ${splits.length ? 'has-laps' : ''}`}>
      <Dial progress={(elapsed % 60_000) / 60_000}>
        <div className="dial-time">
          <span className="sw">
            <Digits text={main} className={main.length > 5 ? 'long' : ''} />
            <Digits text={`.${cs}`} className="cs" />
          </span>
          <span className="dial-note">{running ? 'Running' : elapsed ? 'Paused' : 'Ready'}</span>
        </div>
      </Dial>

      <div className="transport">
        <button type="button" className="btn ghost transport-side" onClick={controls.reset} disabled={!elapsed}>
          <RotateCcw size={15} />
          <span>Reset</span>
        </button>
        <button type="button" className="btn primary pill" onClick={controls.toggle}>
          {running ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
          <span>{running ? 'Pause' : elapsed ? 'Resume' : 'Start'}</span>
        </button>
        <button type="button" className="btn ghost transport-side" onClick={controls.lap} disabled={!running}>
          <Flag size={15} />
          <span>Lap</span>
        </button>
      </div>

      {splits.length > 0 && (
        <ol className="laps">
          {splits
            .map((split, i) => (
              <li
                key={sw.laps[i]}
                className={split === best ? 'best' : split === worst ? 'worst' : ''}
                style={{ '--w': split / (worst || split) }}
                aria-label={`Lap ${i + 1}: ${formatStopwatch(split)}${split === best ? ', fastest' : split === worst ? ', slowest' : ''}`}
              >
                <b>Lap {i + 1}</b>
                <i />
                <span>{formatStopwatch(split)}</span>
              </li>
            ))
            .reverse()}
        </ol>
      )}
    </div>
  );
}
