import { useEffect, useRef, useState } from 'react';

/** useState that survives closing the window. */
export function useStored(key, initial) {
  const [value, setValue] = useState(() => {
    try {
      const saved = localStorage.getItem(`thinklock_${key}`);
      if (saved !== null) return JSON.parse(saved);
    } catch {
      /* fall through to the default */
    }
    return typeof initial === 'function' ? initial() : initial;
  });
  useEffect(() => {
    try {
      localStorage.setItem(`thinklock_${key}`, JSON.stringify(value));
    } catch {
      /* storage unavailable */
    }
  }, [key, value]);
  return [value, setValue];
}

/**
 * Calls `fn` four times a second. The clock lives in a Web Worker because
 * browsers slow down page timers in minimised windows, which would delay alarms.
 */
export function useTicker(fn) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const run = () => ref.current(Date.now());
    let worker = null;
    let interval = null;
    try {
      const url = URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),250)']));
      worker = new Worker(url);
      worker.onmessage = run;
      URL.revokeObjectURL(url);
    } catch {
      interval = setInterval(run, 250);
    }
    document.addEventListener('visibilitychange', run);
    run();
    return () => {
      worker?.terminate();
      clearInterval(interval);
      document.removeEventListener('visibilitychange', run);
    };
  }, []);
}
