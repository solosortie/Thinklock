// Every time of day carries a muted dusk sunset palette.
const PHASES = {
  night: { sky: ['#181326', '#3c2539'], hills: ['#19353c', '#0e2228'] },
  dawn: { sky: ['#522d46', '#be693e'], hills: ['#7a3a2c', '#3e2029'] },
  day: { sky: ['#c78852', '#e4c4a4'], hills: ['#b06538', '#7c3d24'] },
  dusk: { sky: ['#994226', '#c27442'], hills: ['#6b3120', '#3a1d17'] },
};

export function phaseOf(hour) {
  if (hour >= 5 && hour < 9) return 'dawn';
  if (hour >= 9 && hour < 16) return 'day';
  if (hour >= 16 && hour < 20) return 'dusk';
  return 'night';
}

const STARS = [[30, 30], [72, 62], [118, 24], [168, 48], [214, 20], [262, 58], [316, 34], [352, 76], [48, 96], [300, 104]];
const MINI_STARS = [[42, 136], [108, 146], [174, 138], [228, 144], [318, 136], [344, 152]];

/** `time` is hours as a decimal (13.5 = 13:30). Sun from 06:00 to 18:00, moon otherwise. */
export default function Sky({ time, mini = false }) {
  const phase = phaseOf(Math.floor(time));
  const { hills } = PHASES[phase];
  const isSun = time >= 6 && time < 18;
  const t = (((time - (isSun ? 6 : 18)) + 24) % 24) / 12;
  const x = mini ? 132 + t * 184 : 76 + t * 228;
  // On mini cards, viewBox is bottom-anchored (yMax=200); keep orb centered inside the visible slice.
  const y = mini ? 160 - Math.sin(Math.PI * t) * 14 : 128 - Math.sin(Math.PI * t) * 72;
  const orbScale = mini ? 0.72 : 1;

  return (
    <div className={`skyview ${phase}`} aria-hidden="true">
      {Object.entries(PHASES).map(([name, p]) => (
        <i key={name} style={{ background: `linear-gradient(${p.sky[0]}, ${p.sky[1]})`, opacity: name === phase ? 1 : 0 }} />
      ))}
      <svg viewBox="0 0 380 200" preserveAspectRatio="xMidYMax slice">
        {phase === 'night' && (
          <g fill="#e4ccb4">
            {(mini ? MINI_STARS : STARS).map(([sx, sy], i) => (
              <circle
                key={i}
                className="star"
                cx={sx}
                cy={sy}
                r={i % 3 ? 1.4 : 2.1}
                style={{ animationDelay: `${i * 0.37}s` }}
              />
            ))}
          </g>
        )}
        <g className="orb" style={{ transform: `translate(${x}px, ${y}px) scale(${orbScale})` }}>
          {isSun ? (
            <>
              <circle className="halo" r="40" fill="#f3dfc9" opacity=".2" />
              <circle r="22" fill="#f4e4d2" />
            </>
          ) : (
            <>
              <circle className="halo" r="32" fill="#e4ccb4" opacity=".11" />
              <circle r="19" fill="#e6dfe0" />
              <g fill="#b5a9b3">
                <circle cx="-6" cy="3" r="4.6" />
                <circle cx="5.5" cy="-7.5" r="2.8" />
                <circle cx="7.5" cy="7.5" r="3.2" />
              </g>
            </>
          )}
        </g>
        {phase !== 'night' && (
          <g className="clouds" fill="#f2e2d2" opacity=".44" transform={mini ? 'translate(0, 82) scale(0.9)' : undefined}>
            <path d="M40 74h62a11 11 0 0 0-10-16 19 19 0 0 0-35-4 13 13 0 0 0-17 20z" />
            <path d="M262 48h48a9 9 0 0 0-9-12 15 15 0 0 0-27-3 10 10 0 0 0-12 15z" />
          </g>
        )}
        <g transform={mini ? 'translate(0, 8)' : undefined}>
          <path d="M0 160C60 122 118 132 180 156s130-44 200-14v58H0z" fill={hills[0]} />
          <path d="M0 184c70-30 130-10 196 0s124-30 184-16v32H0z" fill={hills[1]} />
        </g>
      </svg>
    </div>
  );
}
