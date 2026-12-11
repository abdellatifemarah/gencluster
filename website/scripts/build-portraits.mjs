#!/usr/bin/env node
/**
 * Image -> particle pipeline for the homepage hero.
 *
 *   node scripts/build-portraits.mjs            build public/hero/* from assets-src/portraits/*
 *   node scripts/build-portraits.mjs --extract  first re-crop the demo portraits from the handoff render
 *
 * Input  : assets-src/portraits/<slug>.png (+ optional <slug>-thumb.png) listed in portraits.json
 * Output : public/hero/sphere.bin, lines.bin, <slug>.bin, <slug>.webp, <slug>-thumb.webp, manifest.json
 *
 * Every portrait gets exactly COUNT points whose index order is matched to the sphere
 * (same latitude band, azimuth order -> left-to-right order), so point i always travels
 * to a nearby place instead of crossing the whole figure. Indices are shuffled, so any
 * prefix of the buffers (used on small screens) is still an even sample.
 *
 * Depth is a 2.5D approximation derived from brightness plus an ellipsoid bulge. It is
 * NOT a 3D scan. To use an artist-made point cloud instead, write <slug>.bin in the same
 * layout (see docs/HERO_ASSETS.md) and list it in manifest.json.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const srcDir = path.join(root, "assets-src", "portraits");
const outDir = path.join(root, "public", "hero");
const config = JSON.parse(fs.readFileSync(path.join(srcDir, "portraits.json"), "utf8"));

const COUNT = config.count; // points per shape
const LINE_POOL = 3000; // lines only connect indices below this, so the mobile subset keeps them
const LINE_COUNT = 260;

/** Deterministic PRNG (mulberry32) so rebuilding gives byte-identical assets. */
function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function extractFromHandoff() {
  const handoff = path.resolve(root, config.handoffSource);
  if (!fs.existsSync(handoff)) {
    throw new Error(`Handoff render not found at ${handoff}`);
  }
  for (const p of config.portraits) {
    for (const [key, suffix] of [
      ["crop", ""],
      ["thumbCrop", "-thumb"],
    ]) {
      const c = p[key];
      if (!c) continue;
      await sharp(handoff)
        .extract({ left: c.left, top: c.top, width: c.width, height: c.height })
        .png()
        .toFile(path.join(srcDir, `${p.slug}${suffix}.png`));
    }
    console.log(`extracted ${p.slug}`);
  }
}

/** Soft subject mask: 1 inside an ellipse, feathered to 0 at the edge. */
function maskAt(nx, ny, mask) {
  const dx = (nx - mask.cx) / mask.rx;
  const dy = (ny - mask.cy) / mask.ry;
  const d = Math.sqrt(dx * dx + dy * dy);
  const edge = 1 - Math.min(1, Math.max(0, (d - (1 - mask.feather)) / mask.feather));
  const bottom = mask.bottomFade ? Math.min(1, Math.max(0, (1 - ny) / mask.bottomFade)) : 1;
  return edge * edge * (3 - 2 * edge) * bottom;
}

function buildSphere() {
  const rnd = prng(6231);
  const pts = [];
  for (let i = 0; i < COUNT; i++) {
    const y = 1 - (2 * (i + 0.5)) / COUNT;
    const a = i * 2.399963229728653;
    const r = Math.sqrt(1 - y * y);
    const shell = 0.86 + rnd() * 0.14;
    pts.push({
      x: Math.cos(a) * r * shell,
      y: y * shell,
      z: Math.sin(a) * r * shell,
      seed: rnd(),
      warm: rnd() > 0.965 ? 1 : 0,
      big: rnd() > 0.985 ? 1 : 0,
      delay: rnd(),
    });
  }
  // Shuffle so the canonical index is spatially random.
  for (let i = pts.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [pts[i], pts[j]] = [pts[j], pts[i]];
  }
  return pts;
}

/** Indices grouped into latitude bands (top to bottom), each band ordered by `key`. */
function bandOrder(items, yOf, keyOf, bands) {
  const idx = items.map((_, i) => i).sort((a, b) => yOf(items[b]) - yOf(items[a]));
  const per = Math.ceil(idx.length / bands);
  const out = [];
  for (let b = 0; b < bands; b++) {
    const band = idx.slice(b * per, (b + 1) * per);
    band.sort((a, c) => keyOf(items[a]) - keyOf(items[c]));
    out.push(...band);
  }
  return out;
}

async function samplePortrait(p, sphere, sphereOrder) {
  const file = path.join(srcDir, `${p.slug}.png`);
  const W = 300;
  const { data, info } = await sharp(file)
    .resize({ width: W, kernel: "lanczos3" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const H = info.height;
  const rnd = prng(1000 + p.slug.length * 77 + p.slug.charCodeAt(0));

  const lum = new Float32Array(W * H);
  const cdf = new Float64Array(W * H);
  let total = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const r = data[i * 3] / 255;
      const g = data[i * 3 + 1] / 255;
      const b = data[i * 3 + 2] / 255;
      const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const m = maskAt(x / W, y / H, p.mask);
      lum[i] = l * m;
      // Brighter areas get more points; a small floor keeps dark hair and clothing readable.
      total += Math.pow(lum[i], p.gamma ?? 1.5) + 0.012 * m;
      cdf[i] = total;
    }
  }

  const scale = p.height / 2; // stage units: the sphere has radius 1
  const aspect = W / H;
  const pts = [];
  for (let n = 0; n < COUNT; n++) {
    const target = rnd() * total;
    let lo = 0;
    let hi = cdf.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cdf[mid] < target) lo = mid + 1;
      else hi = mid;
    }
    const px = (lo % W) + rnd();
    const py = Math.floor(lo / W) + rnd();
    const nx = px / W - 0.5;
    const ny = py / H - 0.5;
    const l = lum[lo];
    const dx = (px / W - p.mask.cx) / p.mask.rx;
    const dy = (py / H - p.mask.cy) / p.mask.ry;
    const bulge = Math.sqrt(Math.max(0, 1 - dx * dx - dy * dy));
    pts.push({
      x: nx * 2 * scale * aspect + (p.offsetX ?? 0),
      y: -ny * 2 * scale + (p.offsetY ?? 0),
      z: (l - 0.4) * 0.22 + bulge * 0.3 - 0.15,
      r: data[lo * 3],
      g: data[lo * 3 + 1],
      b: data[lo * 3 + 2],
      l,
    });
  }

  // Match to the sphere: band k of the portrait feeds band k of the sphere.
  const order = bandOrder(
    pts,
    (q) => q.y,
    (q) => q.x,
    BANDS,
  );
  const pos = new Float32Array(COUNT * 3);
  const col = new Uint8Array(COUNT * 4);
  for (let k = 0; k < COUNT; k++) {
    const q = pts[order[k]];
    const i = sphereOrder[k];
    pos[i * 3] = q.x;
    pos[i * 3 + 1] = q.y;
    pos[i * 3 + 2] = q.z;
    // Lift colour toward the silver / ice-blue of the design, keep the source hue.
    const lift = 0.35 + 0.65 * Math.min(1, q.l * 1.5);
    const max = Math.max(q.r, q.g, q.b, 1);
    col[i * 4] = Math.round(Math.min(255, (q.r / max) * 255 * lift * 0.92 + 14));
    col[i * 4 + 1] = Math.round(Math.min(255, (q.g / max) * 255 * lift * 0.96 + 16));
    col[i * 4 + 2] = Math.round(Math.min(255, (q.b / max) * 255 * lift + 22));
    col[i * 4 + 3] = Math.round(90 + 165 * Math.min(1, q.l * 1.4)) * (sphere[i].big ? 1 : 0.8);
  }
  fs.writeFileSync(
    path.join(outDir, `${p.slug}.bin`),
    Buffer.concat([Buffer.from(pos.buffer), Buffer.from(col.buffer)]),
  );

  // Static fallback / post-convergence texture: the same crop with a feathered alpha mask.
  const FW = p.fallbackWidth ?? 480;
  const fb = await sharp(file)
    .resize({ width: FW, kernel: "lanczos3" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const FH = fb.info.height;
  const rgba = Buffer.alloc(FW * FH * 4);
  for (let y = 0; y < FH; y++) {
    for (let x = 0; x < FW; x++) {
      const i = y * FW + x;
      rgba[i * 4] = fb.data[i * 3];
      rgba[i * 4 + 1] = fb.data[i * 3 + 1];
      rgba[i * 4 + 2] = fb.data[i * 3 + 2];
      rgba[i * 4 + 3] = Math.round(255 * maskAt(x / FW, y / FH, p.mask));
    }
  }
  await sharp(rgba, { raw: { width: FW, height: FH, channels: 4 } })
    .webp({ quality: 84 })
    .toFile(path.join(outDir, `${p.slug}.webp`));

  const thumbSrc = fs.existsSync(path.join(srcDir, `${p.slug}-thumb.png`))
    ? path.join(srcDir, `${p.slug}-thumb.png`)
    : file;
  await sharp(thumbSrc)
    .resize({ width: 168, height: 168, fit: "cover", position: "top" })
    .webp({ quality: 86 })
    .toFile(path.join(outDir, `${p.slug}-thumb.webp`));

  return {
    slug: p.slug,
    bin: `/hero/${p.slug}.bin`,
    image: `/hero/${p.slug}.webp`,
    thumb: `/hero/${p.slug}-thumb.webp`,
    imageWidth: FW,
    imageHeight: FH,
    // Where the fallback image sits in stage units, so DOM image and particles line up.
    stage: {
      width: p.height * aspect,
      height: p.height,
      offsetX: p.offsetX ?? 0,
      offsetY: p.offsetY ?? 0,
    },
  };
}

const BANDS = Math.round(Math.sqrt(COUNT));

async function main() {
  if (process.argv.includes("--extract")) await extractFromHandoff();
  fs.mkdirSync(outDir, { recursive: true });

  const sphere = buildSphere();
  const sphereOrder = bandOrder(
    sphere,
    (q) => q.y,
    (q) => Math.atan2(q.x, q.z), // azimuth, front-centre = 0, so left..right once it faces us
    BANDS,
  );
  const sPos = new Float32Array(COUNT * 3);
  const sMisc = new Uint8Array(COUNT * 4);
  sphere.forEach((q, i) => {
    sPos[i * 3] = q.x;
    sPos[i * 3 + 1] = q.y;
    sPos[i * 3 + 2] = q.z;
    sMisc[i * 4] = Math.round(q.seed * 255);
    sMisc[i * 4 + 1] = q.big ? 255 : 110;
    sMisc[i * 4 + 2] = q.warm ? 255 : 0;
    sMisc[i * 4 + 3] = Math.round(q.delay * 255);
  });
  fs.writeFileSync(
    path.join(outDir, "sphere.bin"),
    Buffer.concat([Buffer.from(sPos.buffer), Buffer.from(sMisc.buffer)]),
  );

  // Sparse connection arcs between near neighbours on the sphere.
  const rnd = prng(99);
  const lines = [];
  let guard = 0;
  while (lines.length < LINE_COUNT * 2 && guard++ < 400000) {
    const a = Math.floor(rnd() * LINE_POOL);
    const b = Math.floor(rnd() * LINE_POOL);
    if (a === b) continue;
    const d = Math.hypot(sphere[a].x - sphere[b].x, sphere[a].y - sphere[b].y, sphere[a].z - sphere[b].z);
    if (d > 0.1 && d < 0.3) lines.push(a, b);
  }
  fs.writeFileSync(path.join(outDir, "lines.bin"), Buffer.from(new Uint16Array(lines).buffer));

  const portraits = [];
  for (const p of config.portraits) {
    portraits.push(await samplePortrait(p, sphere, sphereOrder));
    console.log(`built ${p.slug}`);
  }
  fs.writeFileSync(
    path.join(outDir, "manifest.json"),
    JSON.stringify(
      {
        version: 1,
        count: COUNT,
        linePool: LINE_POOL,
        sphere: "/hero/sphere.bin",
        lines: "/hero/lines.bin",
        portraits,
      },
      null,
      2,
    ) + "\n",
  );
  console.log(`done: ${COUNT} points x ${portraits.length} portraits`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
