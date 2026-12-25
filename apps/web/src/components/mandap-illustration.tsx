import clsx from 'clsx';

/**
 * A line-drawn mandap: domed canopy, four pillars, marigold garlands, a kolam at the base and two
 * lamps. Pure SVG, so it renders instantly and doubles as the fallback for the 3D scene.
 */
export function MandapIllustration({ className, glow = true }: { className?: string; glow?: boolean }) {
  const garland = (y: number, from: number, to: number, sag: number) => {
    const seg = (to - from) / 4;
    let d = `M${from} ${y}`;
    for (let i = 0; i < 4; i++) d += ` Q${from + seg * i + seg / 2} ${y + sag} ${from + seg * (i + 1)} ${y}`;
    return d;
  };
  return (
    <svg viewBox="0 0 400 420" className={clsx('h-auto w-full', className)} role="img" aria-label="Illustration of a decorated wedding mandap">
      <defs>
        <linearGradient id="mi-gold" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#E3C98F" />
          <stop offset="1" stopColor="#A9874F" />
        </linearGradient>
        <radialGradient id="mi-glow" cx="0.5" cy="0.55" r="0.55">
          <stop offset="0" stopColor="#F1E7D4" stopOpacity="0.95" />
          <stop offset="1" stopColor="#F1E7D4" stopOpacity="0" />
        </radialGradient>
        <pattern id="mi-dots" width="10" height="10" patternUnits="userSpaceOnUse">
          <circle cx="5" cy="5" r="1" fill="#C5A46D" opacity="0.5" />
        </pattern>
      </defs>
      {glow && <ellipse cx="200" cy="250" rx="190" ry="170" fill="url(#mi-glow)" />}
      {/* canopy */}
      <path d="M70 150 Q200 20 330 150" fill="none" stroke="url(#mi-gold)" strokeWidth="3" />
      <path d="M90 150 Q200 52 310 150" fill="none" stroke="#641C32" strokeWidth="1.6" />
      <path d="M60 150 H340" stroke="url(#mi-gold)" strokeWidth="3" />
      <path d="M200 38 v-16 M192 30 h16" stroke="url(#mi-gold)" strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="200" cy="18" r="4" fill="#C5A46D" />
      {/* garlands */}
      {[0, 1].map((i) => (
        <path key={i} d={garland(158 + i * 10, 70, 330, 18 - i * 4)} fill="none" stroke={i ? '#D9822B' : '#E9A93A'} strokeWidth="4" strokeLinecap="round" strokeDasharray="0.1 7" />
      ))}
      {/* hanging strands */}
      {[95, 145, 200, 255, 305].map((x) => (
        <g key={x}>
          <path d={`M${x} 160 v42`} stroke="#E9A93A" strokeWidth="3.4" strokeLinecap="round" strokeDasharray="0.1 6" />
          <circle cx={x} cy={207} r="3.2" fill="#641C32" />
        </g>
      ))}
      {/* pillars */}
      {[78, 122, 278, 322].map((x, i) => (
        <g key={x} opacity={i === 1 || i === 2 ? 0.75 : 1}>
          <rect x={x - 6} y="150" width="12" height="190" fill="#FAF7F1" stroke="url(#mi-gold)" strokeWidth="1.6" />
          <path d={`M${x - 10} 150 h20 M${x - 10} 340 h20`} stroke="url(#mi-gold)" strokeWidth="2.4" />
          <path d={`M${x} 172 v148`} stroke="#641C32" strokeWidth="0.8" strokeDasharray="2 5" />
        </g>
      ))}
      {/* platform and kolam */}
      <path d="M40 340 H360 L340 362 H60 Z" fill="#E9DCC6" stroke="url(#mi-gold)" strokeWidth="1.6" />
      <ellipse cx="200" cy="385" rx="120" ry="18" fill="url(#mi-dots)" stroke="#C5A46D" strokeWidth="1" />
      <path d="M200 370 q18 15 0 30 q-18 -15 0 -30 M170 385 q30 -12 60 0 q-30 12 -60 0" fill="none" stroke="#641C32" strokeWidth="1.2" />
      {/* lamps */}
      {[150, 250].map((x) => (
        <g key={x}>
          <path d={`M${x - 12} 330 q12 10 24 0 z`} fill="#A9874F" />
          <path d={`M${x} 312 q6 8 0 16 q-6 -8 0 -16`} fill="#E9A93A" />
          <circle cx={x} cy={322} r="10" fill="#F6D27A" opacity="0.25" />
        </g>
      ))}
    </svg>
  );
}
