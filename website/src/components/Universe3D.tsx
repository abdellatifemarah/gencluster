"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  PerspectiveCamera,
  Points,
  Scene,
  ShaderMaterial,
  Vector3,
  WebGLRenderer,
} from "three";
import {
  clusterCellSize,
  clusterStars,
  createSpatialIndex,
  lodFor,
  pickAlongRay,
  type Lod,
  type StarCluster,
  type UniversePoint,
} from "@/lib/universe";

/** One published profile as the 3D view needs it. Positions are the profile's own star. */
export type UniverseStar = UniversePoint & { slug: string; name: string };

export type Universe3DLabels = {
  canvas: string;
  hint: string;
  zoomIn: string;
  zoomOut: string;
  reset: string;
  open: string;
  close: string;
  stars: string;
  noRegion: string;
};

type UniverseState = { mode: "2d" | "3d"; lod: Lod; points: number; clusters: number; renderer: string };
type UniverseMeasure = { frames: number; fps: number; worstFrameMs: number };

declare global {
  interface Window {
    /** Review hook, like the hero's: reports what the view is drawing. */
    __gcUniverse?: {
      state(): UniverseState;
      /** Test-only: draws another star set through the normal path (index, clusters, LOD). */
      setStars?(list: UniverseStar[]): void;
      /** Test-only: turns the view continuously for `ms` and reports the frames really drawn. */
      measure?(ms: number): Promise<UniverseMeasure>;
    };
  }
}

const HERITAGE = [0.737, 0.831, 0.98]; // #bcd4fa
const MEMORIAL = [0.941, 0.812, 0.612]; // #f0cf9c
const MIN_DISTANCE = 1.15;
const MAX_DISTANCE = 8;
const START_DISTANCE = 3.4;
const MAX_LABELS = 14;

const VERTEX = /* glsl */ `
  uniform float uScale;
  attribute vec3 aColor;
  attribute float aSize;
  varying vec3 vColor;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(aSize * uScale / max(0.2, -mv.z), 1.5, 96.0);
    vColor = aColor;
  }
`;
const FRAGMENT = /* glsl */ `
  uniform float uOpacity;
  varying vec3 vColor;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float core = smoothstep(0.42, 0.0, d);
    float halo = smoothstep(1.0, 0.1, d) * 0.32;
    float a = (core + halo) * uOpacity;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vColor * a, a);
  }
`;

type Selection = { kind: "star"; star: UniverseStar } | { kind: "cluster"; cluster: StarCluster } | null;

/**
 * Optional 3D navigation of the published universe. The canvas is decorative for
 * assistive technology: the searchable list under it holds the same people. Drawing cost
 * is bounded by level of detail (clusters far away, single stars nearer, names up close)
 * and nothing is rendered while the view is off-screen or the tab is hidden.
 */
export default function Universe3D({
  stars: published,
  profileBase,
  regions,
  labels,
  onUnavailable,
}: {
  stars: UniverseStar[];
  profileBase: string;
  /** Region code -> display name, for the people actually shown. */
  regions: Record<string, string>;
  labels: Universe3DLabels;
  onUnavailable: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const controls = useRef<{
    zoom(factor: number): void;
    rotate(yaw: number, pitch: number): void;
    reset(): void;
    focus(p: { x: number; y: number; z: number }): void;
  } | null>(null);
  const [selection, setSelection] = useState<Selection>(null);
  // Only the performance test replaces the published stars (window.__gcUniverse.setStars).
  const [override, setOverride] = useState<UniverseStar[] | null>(null);
  const stars = override ?? published;
  const unavailable = useRef(onUnavailable);
  useEffect(() => {
    unavailable.current = onUnavailable;
  }, [onUnavailable]);

  useEffect(() => {
    const root = rootRef.current!;
    const canvas = canvasRef.current!;
    const labelLayer = labelsRef.current!;

    let renderer: WebGLRenderer;
    try {
      renderer = new WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: "high-performance" });
    } catch {
      unavailable.current();
      return;
    }
    const gl = renderer.getContext();
    const debug = gl.getExtension("WEBGL_debug_renderer_info");
    const rendererName = String(debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    renderer.setClearColor(0x000000, 0);

    const scene = new Scene();
    const camera = new PerspectiveCamera(45, 1, 0.05, 40);

    // --- stars: one point per profile, at that profile's own coordinates
    const n = stars.length;
    const positions = new Float32Array(n * 3);
    const colors = new Float32Array(n * 3);
    const sizes = new Float32Array(n);
    stars.forEach((s, i) => {
      positions.set([s.x, s.y, s.z], i * 3);
      colors.set(s.category === "heritage" ? HERITAGE : MEMORIAL, i * 3);
      sizes[i] = n > 2000 ? 0.022 : 0.04;
    });
    const starGeometry = new BufferGeometry();
    starGeometry.setAttribute("position", new BufferAttribute(positions, 3));
    starGeometry.setAttribute("aColor", new BufferAttribute(colors, 3));
    starGeometry.setAttribute("aSize", new BufferAttribute(sizes, 1));
    const material = () =>
      new ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        uniforms: { uScale: { value: 1 }, uOpacity: { value: 1 } },
        transparent: true,
        depthTest: false,
        depthWrite: false,
        blending: AdditiveBlending,
      });
    const starMaterial = material();
    const starPoints = new Points(starGeometry, starMaterial);
    starPoints.frustumCulled = false;
    scene.add(starPoints);

    // --- clusters: drawn instead of single stars when a large universe is seen from afar
    const clusters = clusterStars(stars, clusterCellSize(n));
    const clusterPositions = new Float32Array(clusters.length * 3);
    const clusterColors = new Float32Array(clusters.length * 3);
    const clusterSizes = new Float32Array(clusters.length);
    const largest = clusters.reduce((m, c) => Math.max(m, c.count), 1);
    clusters.forEach((c, i) => {
      clusterPositions.set([c.x, c.y, c.z], i * 3);
      const mix = c.heritage / c.count;
      clusterColors.set(
        HERITAGE.map((h, k) => h * mix + MEMORIAL[k] * (1 - mix)),
        i * 3,
      );
      clusterSizes[i] = 0.07 + 0.16 * Math.sqrt(c.count / largest);
    });
    const clusterGeometry = new BufferGeometry();
    clusterGeometry.setAttribute("position", new BufferAttribute(clusterPositions, 3));
    clusterGeometry.setAttribute("aColor", new BufferAttribute(clusterColors, 3));
    clusterGeometry.setAttribute("aSize", new BufferAttribute(clusterSizes, 1));
    const clusterMaterial = material();
    const clusterPoints = new Points(clusterGeometry, clusterMaterial);
    clusterPoints.frustumCulled = false;
    scene.add(clusterPoints);

    const starIndex = createSpatialIndex(stars, n > 5000 ? 0.1 : 0.25);
    const clusterIndex = createSpatialIndex(clusters, 0.5);

    // --- camera orbit
    const orbit = { yaw: 0.5, pitch: 0.28, distance: START_DISTANCE, target: new Vector3(), goal: new Vector3() };
    let lod: Lod = lodFor(orbit.distance, n);
    let dirty = true;
    let idle = true; // gentle drift until the visitor takes over
    let width = 0;
    let height = 0;

    const labelPool: HTMLSpanElement[] = [];
    for (let i = 0; i < Math.min(MAX_LABELS, n); i++) {
      const span = document.createElement("span");
      span.className = "universe-label";
      labelLayer.appendChild(span);
      labelPool.push(span);
    }

    function resize() {
      const rect = root.getBoundingClientRect();
      width = Math.max(1, Math.round(rect.width));
      height = Math.max(1, Math.round(rect.height));
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      renderer.setPixelRatio(ratio);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      const scale = (height * ratio) / (2 * Math.tan((camera.fov * Math.PI) / 360));
      starMaterial.uniforms.uScale.value = scale;
      clusterMaterial.uniforms.uScale.value = scale;
      dirty = true;
    }

    function placeCamera() {
      orbit.target.lerp(orbit.goal, 0.14);
      if (orbit.target.distanceToSquared(orbit.goal) > 1e-7) dirty = true;
      const cp = Math.cos(orbit.pitch);
      camera.position.set(
        orbit.target.x + orbit.distance * cp * Math.sin(orbit.yaw),
        orbit.target.y + orbit.distance * Math.sin(orbit.pitch),
        orbit.target.z + orbit.distance * cp * Math.cos(orbit.yaw),
      );
      camera.lookAt(orbit.target);
      camera.updateMatrixWorld();
    }

    const projected = new Vector3();
    function drawLabels() {
      if (lod !== "labels" || labelPool.length === 0) {
        for (const span of labelPool) span.hidden = true;
        return;
      }
      // Names for the stars nearest the point the camera looks at (all of them when few).
      const near =
        n <= labelPool.length
          ? stars.map((_, i) => i)
          : starIndex
              .query(orbit.target, 0.7)
              .map(
                (i) => [i, orbit.target.distanceToSquared(projected.set(stars[i].x, stars[i].y, stars[i].z))] as const,
              )
              .sort((a, b) => a[1] - b[1] || a[0] - b[0])
              .slice(0, labelPool.length)
              .map(([i]) => i);
      labelPool.forEach((span, k) => {
        const i = near[k];
        if (i === undefined) return void (span.hidden = true);
        projected.set(stars[i].x, stars[i].y, stars[i].z).project(camera);
        const visible = projected.z < 1 && Math.abs(projected.x) < 0.96 && Math.abs(projected.y) < 0.92;
        span.hidden = !visible;
        if (!visible) return;
        if (span.textContent !== stars[i].name) span.textContent = stars[i].name;
        span.style.transform = `translate(-50%, 0) translate(${((projected.x + 1) / 2) * width}px, ${((1 - projected.y) / 2) * height + 12}px)`;
      });
    }

    let frame = 0;
    let running = false;
    let last = performance.now();
    let probe: { from: number; until: number; frames: number; worst: number; done(r: UniverseMeasure): void } | null =
      null;
    function tick(now: number) {
      frame = 0;
      const gap = now - last;
      const dt = Math.min(0.1, gap / 1000);
      last = now;
      if (probe) {
        // Every frame is drawn while measuring, so the figure reflects the real draw cost.
        if (probe.frames > 0) probe.worst = Math.max(probe.worst, gap);
        probe.frames += 1;
        orbit.yaw += dt * 0.25;
        dirty = true;
        if (now >= probe.until) {
          const seconds = (now - probe.from) / 1000;
          probe.done({
            frames: probe.frames,
            fps: Math.round((probe.frames / seconds) * 10) / 10,
            worstFrameMs: Math.round(probe.worst * 10) / 10,
          });
          probe = null;
        }
      }
      if (idle) {
        orbit.yaw += dt * 0.035;
        dirty = true;
      }
      if (dirty) {
        dirty = false;
        placeCamera();
        lod = lodFor(orbit.distance, n);
        starPoints.visible = lod !== "clusters";
        clusterPoints.visible = lod === "clusters";
        renderer.render(scene, camera);
        drawLabels();
      }
      if (running) frame = requestAnimationFrame(tick);
    }
    const start = () => {
      if (running) return;
      running = true;
      last = performance.now();
      dirty = true;
      frame = requestAnimationFrame(tick);
    };
    const stop = () => {
      running = false;
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
    };

    // --- visibility: draw only while on screen in a visible tab
    let onScreen = true;
    const sync = () => (onScreen && !document.hidden ? start() : stop());
    const observer = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
      sync();
    });
    observer.observe(root);
    document.addEventListener("visibilitychange", sync);
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(root);

    // --- interaction
    const take = () => {
      idle = false;
      dirty = true;
    };
    const api = {
      zoom(factor: number) {
        orbit.distance = Math.min(MAX_DISTANCE, Math.max(MIN_DISTANCE, orbit.distance * factor));
        take();
      },
      rotate(yaw: number, pitch: number) {
        orbit.yaw += yaw;
        orbit.pitch = Math.min(1.45, Math.max(-1.45, orbit.pitch + pitch));
        take();
      },
      reset() {
        Object.assign(orbit, { yaw: 0.5, pitch: 0.28, distance: START_DISTANCE });
        orbit.goal.set(0, 0, 0);
        take();
      },
      focus(p: { x: number; y: number; z: number }) {
        orbit.goal.set(p.x, p.y, p.z);
        take();
      },
    };
    controls.current = api;

    const pointers = new Map<number, { x: number; y: number }>();
    let moved = 0;
    let pinch = 0;
    const onDown = (e: PointerEvent) => {
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      moved = 0;
      pinch = 0;
    };
    const onMove = (e: PointerEvent) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const gap = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch > 0 && gap > 0) api.zoom(pinch / gap);
        pinch = gap;
        moved = 99;
        return;
      }
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      moved += Math.abs(dx) + Math.abs(dy);
      api.rotate(-dx * 0.006, dy * 0.006);
    };
    const ray = new Vector3();
    const onUp = (e: PointerEvent) => {
      const wasDrag = moved > 6;
      pointers.delete(e.pointerId);
      pinch = 0;
      if (wasDrag || pointers.size > 0) return;
      // A click: find the star (or cluster) under the pointer through the spatial index.
      const rect = canvas.getBoundingClientRect();
      ray
        .set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1, 0.5)
        .unproject(camera)
        .sub(camera.position);
      const perPixel = (2 * Math.tan((camera.fov * Math.PI) / 360)) / rect.height; // world units per pixel at distance 1
      const reach = orbit.distance + 4;
      if (lod === "clusters") {
        const hit = pickAlongRay(clusterIndex, clusters, camera.position, ray, reach, (t) => perPixel * t * 34);
        setSelection(hit === null ? null : { kind: "cluster", cluster: clusters[hit] });
      } else {
        const hit = pickAlongRay(starIndex, stars, camera.position, ray, reach, (t) => perPixel * t * 16);
        setSelection(hit === null ? null : { kind: "star", star: stars[hit] });
      }
      take();
    };
    const onCancel = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      pinch = 0;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      api.zoom(Math.exp(Math.min(120, Math.max(-120, e.deltaY)) * 0.0016));
    };
    const onLost = (e: Event) => {
      e.preventDefault();
      stop();
      unavailable.current();
    };
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onCancel);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("webglcontextlost", onLost);

    resize();
    sync();
    window.__gcUniverse = {
      state: () => ({ mode: "3d", lod, points: n, clusters: clusters.length, renderer: rendererName }),
      setStars: (list) => setOverride(list),
      measure: (ms) =>
        new Promise((done) => {
          const from = performance.now();
          probe = { from, until: from + ms, frames: 0, worst: 0, done };
        }),
    };

    return () => {
      stop();
      observer.disconnect();
      resizeObserver.disconnect();
      document.removeEventListener("visibilitychange", sync);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onCancel);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("webglcontextlost", onLost);
      for (const span of labelPool) span.remove();
      controls.current = null;
      starGeometry.dispose();
      clusterGeometry.dispose();
      starMaterial.dispose();
      clusterMaterial.dispose();
      renderer.dispose();
      window.__gcUniverse = {
        state: () => ({ mode: "2d", lod: "points", points: n, clusters: 0, renderer: rendererName }),
      };
    };
  }, [stars]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return; // keys typed on the buttons keep their meaning
    const c = controls.current;
    if (!c) return;
    const step = 0.12;
    const actions: Record<string, () => void> = {
      ArrowLeft: () => c.rotate(-step, 0),
      ArrowRight: () => c.rotate(step, 0),
      ArrowUp: () => c.rotate(0, step),
      ArrowDown: () => c.rotate(0, -step),
      "+": () => c.zoom(0.8),
      "=": () => c.zoom(0.8),
      "-": () => c.zoom(1.25),
      "0": () => c.reset(),
    };
    const action = actions[e.key];
    if (!action) return;
    e.preventDefault();
    action();
  };

  const regionOf = (code: string | null) => (code ? (regions[code] ?? code) : labels.noRegion);

  return (
    <div className="universe3d" data-testid="universe-3d">
      {/* The view is a keyboard-operable widget: arrows turn it, + and - zoom. */}
      <div
        ref={rootRef}
        className="universe3d-stage"
        role="application"
        aria-label={labels.canvas}
        aria-describedby="universe3d-hint"
        tabIndex={0}
        onKeyDown={onKeyDown}
      >
        <canvas ref={canvasRef} aria-hidden="true" />
        <div ref={labelsRef} className="universe-labels" aria-hidden="true" />
      </div>
      <div className="universe3d-controls">
        <button
          type="button"
          className="btn btn--small"
          aria-label={labels.zoomIn}
          onClick={() => controls.current?.zoom(0.8)}
        >
          +
        </button>
        <button
          type="button"
          className="btn btn--small"
          aria-label={labels.zoomOut}
          onClick={() => controls.current?.zoom(1.25)}
        >
          −
        </button>
        <button type="button" className="btn btn--small" onClick={() => controls.current?.reset()}>
          {labels.reset}
        </button>
      </div>
      <p className="universe3d-hint" id="universe3d-hint">
        {labels.hint}
      </p>
      {selection && (
        <div className="universe3d-card" role="status" data-testid="universe-selection">
          {selection.kind === "star" ? (
            <>
              <strong>{selection.star.name}</strong>
              <span>{regionOf(selection.star.region)}</span>
              <Link className="btn btn--small btn--gold" href={`${profileBase}/${selection.star.slug}`}>
                {labels.open}
              </Link>
            </>
          ) : (
            <>
              <strong>
                {selection.cluster.count} {labels.stars}
              </strong>
              {/* Shown only when profiles in the cluster actually carry a region. */}
              {selection.cluster.region && <span>{regionOf(selection.cluster.region)}</span>}
              <button
                type="button"
                className="btn btn--small btn--gold"
                onClick={() => {
                  controls.current?.focus(selection.cluster);
                  controls.current?.zoom(0.55);
                  setSelection(null);
                }}
              >
                {labels.zoomIn}
              </button>
            </>
          )}
          <button type="button" className="btn btn--small" onClick={() => setSelection(null)}>
            {labels.close}
          </button>
        </div>
      )}
    </div>
  );
}
