"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { saveLayout } from "@/lib/family/actions";

export type ConstellationPerson = {
  id: string;
  name: string;
  living: boolean;
  x: number;
  y: number;
  star: [number, number, number];
};
export type ConstellationRelation = { id: string; from: string; to: string; type: string };
export type ConstellationLabels = {
  label: string;
  save: string;
  reset: string;
  saved: string;
  error: string;
  view2d: string;
  view3d: string;
  view3dLabel: string;
  moveHint: string;
};

const W = 1000;
const H = 560;
const PAD = 60;
const px = (x: number) => PAD + x * (W - PAD * 2);
const py = (y: number) => PAD + y * (H - PAD * 2);

/**
 * A family's own constellation: one star per person, one line per tie the members entered.
 * Editors can move stars (pointer or arrow keys) and save the arrangement. The people and
 * ties are also listed as text on the page, so the drawing is never the only way in.
 */
export function FamilyConstellation({
  space,
  people,
  relations,
  canEdit,
  labels,
}: {
  space: string;
  people: ConstellationPerson[];
  relations: ConstellationRelation[];
  canEdit: boolean;
  labels: ConstellationLabels;
}) {
  const router = useRouter();
  const [pos, setPos] = useState(() => new Map(people.map((p) => [p.id, { x: p.x, y: p.y }])));
  const [moved, setMoved] = useState<Set<string>>(new Set());
  const [mode, setMode] = useState<"2d" | "3d">("2d");
  const [status, setStatus] = useState<"" | "saved" | "error">("");
  const [pending, start] = useTransition();
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<string | null>(null);

  // New data from the server (after a save, an added person, a reset) replaces local positions.
  const signature = people.map((p) => `${p.id}:${p.x}:${p.y}`).join("|");
  const [seen, setSeen] = useState(signature);
  if (seen !== signature) {
    setSeen(signature);
    setPos(new Map(people.map((p) => [p.id, { x: p.x, y: p.y }])));
    setMoved(new Set());
  }

  const move = (id: string, x: number, y: number) => {
    const clamp = (v: number) => Math.min(0.97, Math.max(0.03, v));
    setPos((prev) => new Map(prev).set(id, { x: clamp(x), y: clamp(y) }));
    setMoved((prev) => new Set(prev).add(id));
    setStatus("");
  };

  const toUnit = (e: React.PointerEvent) => {
    const box = svg.current!.getBoundingClientRect();
    const sx = ((e.clientX - box.left) / box.width) * W;
    const sy = ((e.clientY - box.top) / box.height) * H;
    return { x: (sx - PAD) / (W - PAD * 2), y: (sy - PAD) / (H - PAD * 2) };
  };

  const onKey = (e: React.KeyboardEvent, id: string) => {
    if (!canEdit) return;
    const step = e.shiftKey ? 0.05 : 0.015;
    const delta: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const d = delta[e.key];
    if (!d) return;
    e.preventDefault();
    const p = pos.get(id)!;
    move(id, p.x + d[0], p.y + d[1]);
  };

  const persist = (reset: boolean) =>
    start(async () => {
      const layout = reset ? [] : [...moved].map((id) => ({ id, ...pos.get(id)! }));
      const result = await saveLayout(space, layout);
      setStatus(result?.ok ? "saved" : "error");
      if (result?.ok) router.refresh();
    });

  return (
    <div className="family-constellation" data-testid="family-constellation" data-mode={mode}>
      <div className="constellation-bar">
        <div className="segmented" role="group" aria-label={labels.label}>
          <button type="button" aria-pressed={mode === "2d"} onClick={() => setMode("2d")}>
            {labels.view2d}
          </button>
          <button
            type="button"
            aria-pressed={mode === "3d"}
            onClick={() => setMode("3d")}
            data-testid="constellation-3d"
          >
            {labels.view3d}
          </button>
        </div>
        {canEdit && mode === "2d" && (
          <>
            <button
              type="button"
              className="btn btn--small btn--gold"
              disabled={pending || moved.size === 0}
              onClick={() => persist(false)}
              data-testid="layout-save"
            >
              {labels.save}
            </button>
            <button
              type="button"
              className="btn btn--small"
              disabled={pending}
              onClick={() => persist(true)}
              data-testid="layout-reset"
            >
              {labels.reset}
            </button>
          </>
        )}
        <span role="status" className={status === "error" ? "meta meta--error" : "meta"}>
          {status === "saved" ? labels.saved : status === "error" ? labels.error : ""}
        </span>
      </div>

      {mode === "2d" ? (
        <svg
          ref={svg}
          viewBox={`0 0 ${W} ${H}`}
          role="group"
          aria-label={labels.label}
          onPointerMove={(e) => {
            if (drag.current) {
              const p = toUnit(e);
              move(drag.current, p.x, p.y);
            }
          }}
          onPointerUp={() => (drag.current = null)}
          onPointerLeave={() => (drag.current = null)}
        >
          {relations.map((r) => {
            const a = pos.get(r.from);
            const b = pos.get(r.to);
            if (!a || !b) return null;
            return (
              <line
                key={r.id}
                x1={px(a.x)}
                y1={py(a.y)}
                x2={px(b.x)}
                y2={py(b.y)}
                stroke={r.type === "partner" ? "#e2bd8a" : "#a9c6f2"}
                strokeOpacity={r.type === "other" ? 0.3 : 0.55}
                strokeDasharray={r.type === "other" ? "4 6" : r.type === "sibling" ? "2 5" : undefined}
                strokeWidth={1.2}
              />
            );
          })}
          {people.map((p) => {
            const at = pos.get(p.id) ?? { x: p.x, y: p.y };
            const color = p.living ? "#f0cf9c" : "#bcd4fa";
            return (
              <g
                key={p.id}
                className={canEdit ? "star star--movable" : "star"}
                transform={`translate(${px(at.x)} ${py(at.y)})`}
                tabIndex={0}
                role={canEdit ? "button" : "img"}
                aria-label={canEdit ? `${p.name}. ${labels.moveHint}` : p.name}
                data-person={p.id}
                onKeyDown={(e) => onKey(e, p.id)}
                onPointerDown={(e) => {
                  if (!canEdit) return;
                  drag.current = p.id;
                  (e.currentTarget as SVGGElement).focus();
                }}
              >
                <circle r={22} fill={color} opacity={0.1} />
                <circle r={5} fill={color} />
                <circle
                  className="hit"
                  r={26}
                  fill="transparent"
                  stroke="#ffd9a1"
                  strokeOpacity={0}
                  strokeWidth={1.5}
                />
                <text y={30} textAnchor="middle">
                  {p.name}
                </text>
              </g>
            );
          })}
        </svg>
      ) : (
        <Constellation3D people={people} relations={relations} label={labels.view3dLabel} />
      )}
    </div>
  );
}

/** Optional 3D view: the same stars at their immutable star coordinates. Decorative. */
function Constellation3D({
  people,
  relations,
  label,
}: {
  people: ConstellationPerson[];
  relations: ConstellationRelation[];
  label: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let dispose = () => {};
    let cancelled = false;
    (async () => {
      const THREE = await import("three");
      if (cancelled) return;
      let renderer: import("three").WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      } catch {
        setFailed(true);
        return;
      }
      const width = el.clientWidth || 600;
      const height = Math.round(width * 0.56);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.setSize(width, height);
      renderer.domElement.setAttribute("aria-hidden", "true");
      el.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 50);
      camera.position.set(0, 0, 3.6);
      const group = new THREE.Group();
      scene.add(group);

      const index = new Map(people.map((p, i) => [p.id, i]));
      const positions = new Float32Array(people.length * 3);
      const colors = new Float32Array(people.length * 3);
      people.forEach((p, i) => {
        positions.set(p.star, i * 3);
        const c = new THREE.Color(p.living ? "#f0cf9c" : "#bcd4fa");
        colors.set([c.r, c.g, c.b], i * 3);
      });
      const points = new THREE.BufferGeometry();
      points.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      points.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      const pointMaterial = new THREE.PointsMaterial({
        size: 0.09,
        vertexColors: true,
        transparent: true,
        opacity: 0.95,
      });
      group.add(new THREE.Points(points, pointMaterial));

      const segments: number[] = [];
      for (const r of relations) {
        const a = index.get(r.from);
        const b = index.get(r.to);
        if (a === undefined || b === undefined) continue;
        segments.push(...people[a].star, ...people[b].star);
      }
      const lines = new THREE.BufferGeometry();
      lines.setAttribute("position", new THREE.BufferAttribute(new Float32Array(segments), 3));
      const lineMaterial = new THREE.LineBasicMaterial({ color: "#a9c6f2", transparent: true, opacity: 0.45 });
      group.add(new THREE.LineSegments(lines, lineMaterial));

      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      let frame = 0;
      let last = performance.now();
      const render = (now: number) => {
        if (!document.hidden) {
          if (!still) group.rotation.y += Math.min(now - last, 50) * 0.00018;
          renderer.render(scene, camera);
        }
        last = now;
        if (!still) frame = requestAnimationFrame(render);
      };
      group.rotation.x = 0.25;
      frame = requestAnimationFrame(render);

      dispose = () => {
        cancelAnimationFrame(frame);
        points.dispose();
        lines.dispose();
        pointMaterial.dispose();
        lineMaterial.dispose();
        renderer.dispose();
        renderer.domElement.remove();
      };
      if (cancelled) dispose();
    })();
    return () => {
      cancelled = true;
      dispose();
    };
  }, [people, relations]);

  return (
    <div ref={host} className="constellation-3d" role="img" aria-label={label} data-testid="constellation-3d-view">
      {failed && <p className="hint">WebGL</p>}
    </div>
  );
}
