import { useEffect, useRef, useState } from 'react';
import { Sheet } from '../components/controls.jsx';

export default function Terminal({ prompt = 'thinklock $', logs, setLogs, run, onClose }) {
  const [input, setInput] = useState('');
  const end = useRef(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [logs]);

  const submit = (e) => {
    e.preventDefault();
    const raw = input.trim();
    if (!raw) return;
    setInput('');
    if (raw.toLowerCase() === 'clear') return setLogs([]);
    const out = run(raw);
    setLogs((prev) => [...prev, `${prompt} ${raw}`, ...out.split('\n')].slice(-200));
  };

  return (
    <Sheet title="Terminal" onClose={onClose}>
      <div className="terminal">
        <div className="terminal-log">
          {logs.map((line, i) => (
            <div key={i} className={line.startsWith(prompt) ? 'cmd' : ''}>
              {line}
            </div>
          ))}
          <div ref={end} />
        </div>
        <form onSubmit={submit}>
          <span>$</span>
          <input
            autoFocus
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="help"
            aria-label="Command"
            spellCheck={false}
          />
        </form>
      </div>
    </Sheet>
  );
}
