/**
 * Static blue-and-gold "silk" ribbons along the bottom of the hero. Original procedural
 * vector art (bundles of sine curves), generated on the server; it never animates.
 */
type Ribbon = {
  lines: number;
  color: string;
  opacity: number;
  from: number;
  to: number;
  y: (x: number, k: number) => number;
};

const W = 1536;
const H = 864;

const ribbons: Ribbon[] = [
  {
    // Wide blue silk sweeping down from the left edge.
    lines: 34,
    color: "url(#wave-blue)",
    opacity: 0.5,
    from: -20,
    to: 900,
    y: (x, k) =>
      548 +
      x * 0.36 +
      34 * Math.sin(x / 150 + 0.4) +
      k * (1.2 + 5.2 * Math.sin(x / 260 + 0.5) ** 2) +
      10 * Math.sin(x / 70 + k * 0.09),
  },
  {
    // Second blue fold underneath, crossing the first.
    lines: 22,
    color: "url(#wave-blue)",
    opacity: 0.34,
    from: -20,
    to: 760,
    y: (x, k) => 640 + x * 0.2 + 46 * Math.sin(x / 120 + 2.2) + k * (1 + 4 * Math.cos(x / 210) ** 2),
  },
  {
    // Gold ribbon in the bottom-left corner.
    lines: 26,
    color: "url(#wave-gold)",
    opacity: 0.55,
    from: -20,
    to: 460,
    y: (x, k) =>
      752 + 0.00072 * (x - 120) ** 2 + 16 * Math.sin(x / 80 + 1) + k * (1 + 4.4 * Math.sin(x / 170 + 0.9) ** 2),
  },
  {
    // Faint blue swell on the right.
    lines: 18,
    color: "url(#wave-blue-right)",
    opacity: 0.3,
    from: 820,
    to: 1556,
    y: (x, k) => 822 + 20 * Math.sin(x / 140 + 1.4) - (x - 820) * 0.03 + k * (0.8 + 3 * Math.sin(x / 190) ** 2),
  },
];

function path(r: Ribbon, k: number): string {
  const step = 16;
  let d = "";
  for (let x = r.from; x <= r.to; x += step) {
    d += `${x === r.from ? "M" : "L"}${x} ${r.y(x, k).toFixed(1)}`;
  }
  return d;
}

export function Waves() {
  return (
    <svg
      className="hero-waves"
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="xMidYMax slice"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="wave-blue" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#7fb0ff" />
          <stop offset="0.55" stopColor="#3f73d6" />
          <stop offset="1" stopColor="#2a4fa8" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="wave-blue-right" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#3f73d6" stopOpacity="0" />
          <stop offset="0.5" stopColor="#5b8de6" />
          <stop offset="1" stopColor="#7fb0ff" />
        </linearGradient>
        <linearGradient id="wave-gold" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#f3d6a0" />
          <stop offset="0.6" stopColor="#d9a45f" />
          <stop offset="1" stopColor="#b97f3c" stopOpacity="0" />
        </linearGradient>
        <filter id="wave-glow" x="-10%" y="-30%" width="120%" height="160%">
          <feGaussianBlur stdDeviation="14" />
        </filter>
      </defs>
      {ribbons.map((r, i) => (
        <g key={i} fill="none" stroke={r.color}>
          <path
            d={path(r, r.lines / 2)}
            strokeWidth={r.lines * 2.2}
            opacity={r.opacity * 0.22}
            filter="url(#wave-glow)"
          />
          {Array.from({ length: r.lines }, (_, k) => (
            <path
              key={k}
              d={path(r, k)}
              strokeWidth={0.7}
              opacity={r.opacity * (0.35 + 0.65 * Math.sin((k / r.lines) * Math.PI))}
            />
          ))}
        </g>
      ))}
    </svg>
  );
}
