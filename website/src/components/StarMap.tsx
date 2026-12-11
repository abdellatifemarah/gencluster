import Link from "next/link";
import { href, type Locale } from "@/i18n/config";
import type { ProfileRelation, ProfileSummary } from "@/lib/data";
import { starCoordinates, type StarPoint } from "@/lib/star";

const W = 1000;
const H = 440;

/**
 * Flat overview of every published star. Purely an alternative view: the searchable
 * list under it contains the same people, and each star is an ordinary link.
 */
export function StarMap({ people, locale, label }: { people: ProfileSummary[]; locale: Locale; label: string }) {
  const showLabels = people.length <= 40;
  return (
    <div className="star-map">
      <svg viewBox={`0 0 ${W} ${H}`} role="group" aria-label={label}>
        {people.map((p) => {
          const x = 60 + ((p.star.x + 1) / 2) * (W - 120);
          const y = 50 + ((p.star.y + 1) / 2) * (H - 100);
          const r = 2.6 + ((p.star.z + 1) / 2) * 2.4;
          const color = p.category === "heritage" ? "#bcd4fa" : "#f0cf9c";
          return (
            <Link key={p.id} href={href(locale, `/people/${p.slug}`)} aria-label={p.displayName}>
              <circle cx={x} cy={y} r={r * 4} fill={color} opacity={0.1} />
              <circle cx={x} cy={y} r={r} fill={color} />
              <circle
                className="hit"
                cx={x}
                cy={y}
                r={22}
                fill="transparent"
                stroke="#ffd9a1"
                strokeOpacity={0}
                strokeWidth={1.5}
              />
              {showLabels && (
                <text x={x} y={y + r + 18} textAnchor="middle">
                  {p.displayName}
                </text>
              )}
            </Link>
          );
        })}
      </svg>
    </div>
  );
}

/**
 * Local constellation for one profile: the person in the centre, each approved link as
 * a line to another star. The layout is deterministic, seeded only by profile UUIDs.
 */
export function Constellation({
  center,
  relations,
  locale,
  label,
}: {
  center: { id: string; displayName: string; star: StarPoint };
  relations: ProfileRelation[];
  locale: Locale;
  label: string;
}) {
  const w = 560;
  const h = 360;
  const cx = w / 2;
  const cy = h / 2;
  const base = ((center.star.x + 1) / 2) * Math.PI * 2;
  const ordered = [...relations].sort((a, b) => starCoordinates(a.id).x - starCoordinates(b.id).x);
  const nodes = ordered.map((r, i) => {
    const s = starCoordinates(r.id);
    const angle = base + (i / ordered.length) * Math.PI * 2 + s.y * 0.25;
    const radius = 112 + ((s.z + 1) / 2) * 26;
    return { r, x: cx + Math.cos(angle) * radius * 1.45, y: cy + Math.sin(angle) * radius * 0.85 };
  });
  return (
    <div className="constellation">
      <svg viewBox={`0 0 ${w} ${h}`} role="group" aria-label={label}>
        {nodes.map((n) => (
          <line
            key={`l-${n.r.id}-${n.r.type}`}
            x1={cx}
            y1={cy}
            x2={n.x}
            y2={n.y}
            stroke="#a9c6f2"
            strokeOpacity={0.45}
            strokeWidth={1}
          />
        ))}
        <circle cx={cx} cy={cy} r={26} fill="#e2bd8a" opacity={0.12} />
        <circle cx={cx} cy={cy} r={6} fill="#f1d9b0" />
        <text x={cx} y={cy + 30} textAnchor="middle" style={{ fill: "#eef1f7", fontWeight: 500 }}>
          {center.displayName}
        </text>
        {nodes.map((n) => (
          <Link
            key={`n-${n.r.id}-${n.r.type}`}
            href={href(locale, `/people/${n.r.slug}`)}
            tabIndex={-1}
            aria-hidden="true"
          >
            <circle cx={n.x} cy={n.y} r={18} fill="#a9c6f2" opacity={0.1} />
            <circle cx={n.x} cy={n.y} r={4.5} fill="#bcd4fa" />
            <text x={n.x} y={n.y + 24} textAnchor="middle">
              {n.r.displayName}
            </text>
          </Link>
        ))}
      </svg>
    </div>
  );
}
