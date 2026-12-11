import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  LineSegments,
  PerspectiveCamera,
  Points,
  Scene,
  ShaderMaterial,
  WebGLRenderer,
} from "three";

/**
 * WebGL particle renderer for the hero. One fixed set of points lives on the GPU with
 * two positions each (sphere and portrait); the vertex shader interpolates between them,
 * so a frame costs one uniform update and no JavaScript per particle.
 *
 * Binary layout (little endian), written by scripts/build-portraits.mjs:
 *   sphere.bin   Float32 xyz * N, then Uint8 [seed, size, warm, delay] * N
 *   <slug>.bin   Float32 xyz * N, then Uint8 [r, g, b, size] * N
 *   lines.bin    Uint16 index pairs (indices below the mobile subset size)
 */

/** Design units: the sphere has radius 1 and 2.489 units fill the canvas height. */
const UNITS_HIGH = 2.489;
const FOV = 30;

const SHARED = /* glsl */ `
  uniform float uMorph;
  uniform float uTime;
  uniform float uRot;
  attribute vec3 aTarget;
  attribute vec4 aMisc;   // seed, size, warm, delay  (0..1)

  float smoother(float x) { x = clamp(x, 0.0, 1.0); return x * x * x * (x * (x * 6.0 - 15.0) + 10.0); }

  // Per-particle progress: every point starts a little later than the last, all arrive by morph = 1.
  float localProgress() { return smoother((uMorph - aMisc.w * 0.34) / 0.66); }

  vec3 spherePos() {
    float c = cos(uRot), s = sin(uRot);
    float breathe = 1.0 + 0.025 * sin(uTime * 0.9 + aMisc.x * 6.2831);
    vec3 p = position * breathe;
    return vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
  }

  // Curved flight path: a sideways swirl that is zero at both ends.
  vec3 travel(vec3 from, vec3 to, float e) {
    vec3 d = to - from;
    vec3 side = normalize(vec3(-d.y, d.x, 0.0) + vec3(0.0001, 0.0, 0.0));
    float arc = sin(e * 3.14159265);
    float bend = (0.18 + 0.42 * aMisc.x) * (aMisc.w > 0.5 ? 1.0 : -1.0);
    return mix(from, to, e) + side * arc * bend + vec3(0.0, 0.0, arc * (aMisc.x - 0.5) * 0.9);
  }
`;

const POINT_VERTEX = /* glsl */ `
  ${SHARED}
  uniform float uScale;
  attribute vec4 aColor;  // portrait r, g, b, size (0..1)
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    float e = localProgress();
    vec3 from = spherePos();
    vec3 p = travel(from, aTarget, e);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;

    // Sphere: silver / ice-blue with occasional warm nodes, dimmer at the back.
    vec3 cool = mix(vec3(0.62, 0.74, 0.93), vec3(0.86, 0.91, 1.0), aMisc.x);
    vec3 sphereColor = mix(cool, vec3(1.0, 0.82, 0.58), aMisc.z);
    float depth = clamp(0.5 + from.z * 0.5, 0.0, 1.0);
    float sphereAlpha = (0.28 + 0.72 * depth) * (0.55 + 0.45 * aMisc.x);

    // Portrait: colour sampled from the image, with a slow sparse shimmer while held.
    float twinkle = 1.0 + 0.22 * step(0.86, aMisc.x) * sin(uTime * 2.1 + aMisc.w * 40.0);
    float portraitAlpha = (0.5 + 0.5 * aColor.a) * twinkle;

    vColor = mix(sphereColor, aColor.rgb, e);
    vAlpha = mix(sphereAlpha, portraitAlpha, e);

    float sphereSize = mix(1.5, 4.4, step(0.9, aMisc.y)) + aMisc.z * 1.6;
    float portraitSize = 1.5 + aColor.a * 1.9 + step(0.9, aMisc.y) * 1.4;
    gl_PointSize = mix(sphereSize, portraitSize, e) * uScale * (4.6 / -mv.z);
  }
`;

const POINT_FRAGMENT = /* glsl */ `
  precision mediump float;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.08, d) * vAlpha;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vColor * a, a);
  }
`;

const LINE_VERTEX = /* glsl */ `
  ${SHARED}
  varying float vAlpha;
  void main() {
    float e = localProgress();
    vec3 from = spherePos();
    vec3 p = travel(from, aTarget, e);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    // Arcs belong to the sphere: they fade out as soon as particles start to leave.
    vAlpha = (1.0 - smoothstep(0.0, 0.25, uMorph)) * (0.1 + 0.2 * clamp(0.5 + from.z * 0.5, 0.0, 1.0));
  }
`;

const LINE_FRAGMENT = /* glsl */ `
  precision mediump float;
  varying float vAlpha;
  void main() { gl_FragColor = vec4(vec3(0.66, 0.78, 0.96) * vAlpha, vAlpha); }
`;

export type PortraitData = { positions: Float32Array; colors: Uint8Array };
export type SphereData = { positions: Float32Array; misc: Uint8Array; lines: Uint16Array };

export function parseSphere(buffer: ArrayBuffer, lines: ArrayBuffer, count: number): SphereData {
  if (buffer.byteLength !== count * 16) throw new Error("sphere.bin has an unexpected size");
  return {
    positions: new Float32Array(buffer, 0, count * 3),
    misc: new Uint8Array(buffer, count * 12, count * 4),
    lines: new Uint16Array(lines),
  };
}

export function parsePortrait(buffer: ArrayBuffer, count: number): PortraitData {
  if (buffer.byteLength !== count * 16) throw new Error("portrait .bin has an unexpected size");
  return {
    positions: new Float32Array(buffer, 0, count * 3),
    colors: new Uint8Array(buffer, count * 12, count * 4),
  };
}

export type Frame = { morph: number; timeSeconds: number };

export type HeroEngine = {
  /** Points actually drawn (smaller on phones). */
  pointCount: number;
  rendererName: string;
  setPortrait(data: PortraitData): void;
  render(frame: Frame): void;
  resize(): void;
  dispose(): void;
};

export function createHeroEngine(
  canvas: HTMLCanvasElement,
  sphere: SphereData,
  options: { pointCount: number; maxPixelRatio: number },
): HeroEngine {
  // Throws when WebGL is unavailable; the caller falls back to the static portrait.
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: false, powerPreference: "high-performance" });
  renderer.setClearColor(0x000000, 0);

  const total = sphere.positions.length / 3;
  const pointCount = Math.min(options.pointCount, total);

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(sphere.positions, 3));
  geometry.setAttribute("aMisc", new BufferAttribute(sphere.misc, 4, true));
  const target = new BufferAttribute(new Float32Array(sphere.positions), 3);
  const color = new BufferAttribute(new Uint8Array(total * 4).fill(200), 4, true);
  geometry.setAttribute("aTarget", target);
  geometry.setAttribute("aColor", color);
  geometry.setDrawRange(0, pointCount);

  const uniforms = {
    uMorph: { value: 0 },
    uTime: { value: 0 },
    uRot: { value: 0 },
    uScale: { value: 1 },
  };
  const pointMaterial = new ShaderMaterial({
    uniforms,
    vertexShader: POINT_VERTEX,
    fragmentShader: POINT_FRAGMENT,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: AdditiveBlending,
    premultipliedAlpha: true,
  });
  const points = new Points(geometry, pointMaterial);
  points.frustumCulled = false;

  // Lines reuse the same vertex buffers through an index, so they follow the particles.
  const lineGeometry = new BufferGeometry();
  lineGeometry.setAttribute("position", geometry.getAttribute("position"));
  lineGeometry.setAttribute("aMisc", geometry.getAttribute("aMisc"));
  lineGeometry.setAttribute("aTarget", target);
  // Every line index is below the smallest subset size, so pairs stay intact; with an
  // unusually small point budget the arcs are simply left out.
  const lineIndex = sphere.lines.every((i) => i < pointCount) ? sphere.lines : new Uint16Array(0);
  lineGeometry.setIndex(new BufferAttribute(lineIndex, 1));
  const lineMaterial = new ShaderMaterial({
    uniforms,
    vertexShader: LINE_VERTEX,
    fragmentShader: LINE_FRAGMENT,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: AdditiveBlending,
    premultipliedAlpha: true,
  });
  const lines = new LineSegments(lineGeometry, lineMaterial);
  lines.frustumCulled = false;

  const scene = new Scene();
  scene.add(lines, points);
  const camera = new PerspectiveCamera(FOV, 1, 0.1, 50);

  function resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w === 0 || h === 0) return;
    const ratio = Math.min(window.devicePixelRatio || 1, options.maxPixelRatio);
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Keep the whole stage (about 3.3 units wide) in view on narrow canvases.
    const unitsHigh = Math.max(UNITS_HIGH, 3.3 / camera.aspect);
    camera.position.set(0, 0, unitsHigh / 2 / Math.tan((FOV * Math.PI) / 360));
    camera.updateProjectionMatrix();
    uniforms.uScale.value = (h / 580) * ratio * (UNITS_HIGH / unitsHigh);
  }
  resize();

  let rendererName = "unknown";
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    rendererName = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  } catch {
    // Diagnostics only.
  }

  return {
    pointCount,
    rendererName,
    setPortrait(data) {
      (target.array as Float32Array).set(data.positions);
      (color.array as Uint8Array).set(data.colors);
      target.needsUpdate = true;
      color.needsUpdate = true;
    },
    render({ morph, timeSeconds }) {
      uniforms.uMorph.value = morph;
      uniforms.uTime.value = timeSeconds;
      uniforms.uRot.value = timeSeconds * 0.32;
      renderer.render(scene, camera);
    },
    resize,
    dispose() {
      geometry.dispose();
      lineGeometry.dispose();
      pointMaterial.dispose();
      lineMaterial.dispose();
      renderer.dispose();
    },
  };
}
