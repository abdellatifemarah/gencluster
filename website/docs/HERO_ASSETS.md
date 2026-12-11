# Hero particle assets

The homepage hero draws one fixed set of points that travels between a sphere and a
portrait. The points are prepared ahead of time by `scripts/build-portraits.mjs`.

## Rebuilding

```bash
npm run assets:build      # assets-src/portraits/*.png  ->  public/hero/*
npm run assets:extract    # re-crop the demo portraits from the handoff render first
```

The build is deterministic (seeded random numbers): the same inputs give byte-identical
files.

## Adding or replacing a portrait

1. Put a PNG in `assets-src/portraits/<slug>.png`. Best results: subject on a dark or
   transparent background, face lit, at least 600 px tall. Optionally add
   `<slug>-thumb.png` for the selector thumbnail.
2. Add an entry to `assets-src/portraits/portraits.json`:
   - `mask` – soft ellipse (fractions of the image) that isolates the subject;
     `feather` is the soft edge, `bottomFade` fades the lower edge.
   - `height` – portrait height in stage units (the sphere has radius 1).
   - `offsetX` / `offsetY` – shift in stage units; `gamma` – higher puts more points on highlights.
3. Add the person to `content/demo-catalog.json` with the same `slug` (the hero shows
   every portrait in the manifest that has a catalog entry), then `npm run assets:build`.
4. Record the image's source and rights in the ledger in `README.md`.

## How a picture becomes points

1. The image is resized to 300 px wide and multiplied by the subject mask.
2. `count` points (22 000) are drawn at random with probability proportional to
   brightness (plus a small floor so hair and clothing stay readable).
3. Each point gets the pixel's colour, lifted toward silver / ice-blue.
4. **Depth is approximate (2.5D):** brightness plus an ellipsoid bulge. A single
   photograph contains no real depth; this is not a 3D scan and must not be described as one.
5. Points are matched to the sphere: both sets are cut into the same horizontal bands;
   inside a band, sphere points ordered by azimuth pair with portrait points ordered left
   to right. A particle therefore flies to a nearby spot rather than across the figure.
6. Indices are shuffled, so the first 6 000 points (used on small screens) are still an
   even sample of every shape.

## File formats (little endian)

| File | Layout |
| --- | --- |
| `sphere.bin` | `Float32 x,y,z` × N, then `Uint8 seed,size,warm,delay` × N |
| `<slug>.bin` | `Float32 x,y,z` × N, then `Uint8 r,g,b,size` × N |
| `lines.bin` | `Uint16` index pairs for the sparse arcs on the sphere (indices < 3 000) |
| `<slug>.webp` | Masked portrait: static fallback and the soft texture shown after convergence |
| `manifest.json` | Point count, file paths and each portrait's size in stage units |

**Artist-supplied point clouds:** write `<slug>.bin` in the layout above with exactly N
points (index i should be spatially close to sphere point i for calm paths), add the
`.webp` still and a manifest entry. Nothing else in the application changes.

## Runtime (src/components/hero)

- `timeline.ts` – pure state machine: sphere 1.5 s → converge 3.5 s → hold 4 s → disperse 3.5 s.
- `engine.ts` – Three.js `Points` + shader interpolation; per-frame cost is one uniform update.
- `Hero.tsx` – controls, selection, reduced motion, WebGL fallback, pause when hidden.

Review hook: `window.__gcHero.seek(ms)` jumps within the 12.5 s cycle and
`window.__gcHero.state()` returns the live state. It only changes what is drawn.
