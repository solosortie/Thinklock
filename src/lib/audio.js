// Every sound is synthesised with Web Audio, so there are no files to ship.

export const TONES = [
  { id: 'sunrise', name: 'Sunrise', hint: 'Soft rising chord' },
  { id: 'twinbell', name: 'Twin bell', hint: 'Classic wind-up clock' },
  { id: 'chime', name: 'Chime', hint: 'Two clear notes' },
  { id: 'pulse', name: 'Pulse', hint: 'Sharp digital beeps' },
];

let ctx = null;
let output = null;

function context() {
  if (!ctx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    ctx = new AudioCtx();
    output = ctx.createDynamicsCompressor();
    output.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

/** Call from a click or key press so browsers allow sound later. */
export function unlockAudio() {
  try {
    context();
  } catch {
    /* no audio device */
  }
}

export const audioBlocked = () => !!ctx && ctx.state !== 'running';

function note(at, freq, length, level, type = 'sine') {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, level), at + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  osc.connect(gain).connect(output);
  osc.start(at);
  osc.stop(at + length + 0.05);
}

/** Play one burst and return how long to wait (ms) before the next one. */
export function playTone(id, volume) {
  try {
    context();
    const v = Math.max(0, Math.min(1, volume / 100));
    if (!v) return 1200;
    const t = ctx.currentTime + 0.02;
    if (id === 'twinbell') {
      for (let i = 0; i < 16; i++) {
        const f = i % 2 ? 1760 : 2093;
        note(t + i * 0.055, f, 0.09, 0.22 * v, 'triangle');
        note(t + i * 0.055, f * 1.5, 0.05, 0.06 * v);
      }
      return 1400;
    }
    if (id === 'chime') {
      [1046.5, 783.99].forEach((f, i) => {
        note(t + i * 0.42, f, 1.3, 0.4 * v);
        note(t + i * 0.42, f * 2.76, 0.5, 0.08 * v);
      });
      return 2000;
    }
    if (id === 'pulse') {
      for (let i = 0; i < 4; i++) note(t + i * 0.14, 987.77, 0.09, 0.2 * v, 'square');
      return 1100;
    }
    [392, 493.88, 587.33, 783.99].forEach((f, i) => note(t + i * 0.19, f, 1.1, 0.34 * v));
    return 2100;
  } catch {
    return 1500;
  }
}
