"use client";

import Image from "next/image";
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import type { HeroPerson } from "@/lib/data/types";
import { createHeroEngine, parsePortrait, parseSphere, type HeroEngine, type PortraitData } from "./engine";
import {
  advance,
  createTimeline,
  HOLD_START,
  playPosition,
  sample,
  seek,
  select,
  setPlaying,
  step,
  type Phase,
  type Timeline,
} from "./timeline";

export type HeroLabels = {
  eyebrow: string;
  selector: string;
  previous: string;
  next: string;
  pause: string;
  play: string;
  of: string;
  heroLabel: string;
  profileLink: string;
  artwork: string;
};

type Props = {
  people: HeroPerson[];
  startIndex: number;
  /** Points per shape in the .bin assets. */
  count: number;
  profileBase: string;
  labels: HeroLabels;
};

type View = { index: number; pending: number | null; playing: boolean; phase: Phase };

declare global {
  interface Window {
    /** Review / automated-test hook: jump within the cycle and read the live state. */
    __gcHero?: { seek(ms: number): void; state(): Record<string, unknown> };
  }
}

const REDUCED = "(prefers-reduced-motion: reduce)";
const subscribeReduced = (cb: () => void) => {
  const mq = window.matchMedia(REDUCED);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
};
const noSubscribe = () => () => {};
const isLowPower = () => {
  const nav = navigator as Navigator & { connection?: { saveData?: boolean } };
  return (nav.hardwareConcurrency ?? 4) <= 2 || nav.connection?.saveData === true;
};

const pad = (n: number) => String(n).padStart(2, "0");

export function Hero({ people, startIndex, count, profileBase, labels }: Props) {
  const reduced = useSyncExternalStore(
    subscribeReduced,
    () => window.matchMedia(REDUCED).matches,
    () => false,
  );
  const lowPower = useSyncExternalStore(noSubscribe, isLowPower, () => false);
  const [engineState, setEngineState] = useState<"loading" | "ready" | "failed">("loading");
  const isStatic = reduced || lowPower || engineState === "failed";
  const animated = !isStatic && engineState === "ready";

  // The page opens on the finished portrait (the approved still), then the cycle runs.
  const timeline = useRef<Timeline>({ ...createTimeline(people.length, startIndex), t: HOLD_START });
  const [view, setView] = useState<View>({ index: startIndex, pending: null, playing: true, phase: "portrait" });

  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dirty = useRef(true);
  const info = useRef({ renderer: "", points: 0 });

  const publish = useCallback(() => {
    const s = timeline.current;
    const { phase } = sample(s.t);
    setView((v) =>
      v.index === s.index && v.pending === s.pending && v.playing === s.playing && v.phase === phase
        ? v
        : { index: s.index, pending: s.pending, playing: s.playing, phase },
    );
  }, []);

  /** Applies a user action. Without animation a selection simply switches the portrait. */
  const act = useCallback(
    (fn: (s: Timeline) => Timeline) => {
      const next = fn(timeline.current);
      timeline.current = isStatic
        ? {
            ...next,
            index: next.pending ?? next.index,
            pending: null,
            t: HOLD_START,
            playing: false,
            stopAtPortrait: false,
          }
        : next;
      dirty.current = true;
      publish();
    },
    [isStatic, publish],
  );

  useEffect(() => {
    if (reduced || lowPower) return;
    const canvas = canvasRef.current;
    const root = rootRef.current;
    if (!canvas || !root) return;

    let disposed = false;
    let engine: HeroEngine | null = null;
    let raf = 0;
    let last = 0;
    let seconds = 0;
    let bufferIndex = -1;
    let onScreen = true;
    let lastOpacity = -1;
    const cache = new Map<number, PortraitData>();

    const loadPortrait = async (i: number) => {
      if (cache.has(i)) return;
      const res = await fetch(people[i].bin);
      if (!res.ok) throw new Error(`portrait ${res.status}`);
      cache.set(i, parsePortrait(await res.arrayBuffer(), count));
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (!engine) return;
      // Time only moves by real frame gaps, capped, so nothing "catches up" after a pause.
      const dt = last ? Math.min(now - last, 100) : 0;
      last = now;

      const before = timeline.current;
      const next = advance(before, dt, bufferIndex === before.index);
      timeline.current = next;
      const { phase, morph } = sample(next.t);

      // Swap the target shape only while every particle is on the sphere.
      if (phase === "sphere" && bufferIndex !== next.index && cache.has(next.index)) {
        engine.setPortrait(cache.get(next.index)!);
        bufferIndex = next.index;
      }
      if (next.index !== before.index || next.playing !== before.playing || phase !== sample(before.t).phase) publish();

      if (!next.playing && !dirty.current) return;
      dirty.current = false;
      if (next.playing) seconds += dt / 1000;
      engine.render({ morph, timeSeconds: seconds });

      // A soft copy of the portrait fades in only after the particles have arrived.
      // It is a CSS variable on the root so React re-renders never overwrite it.
      const opacity = Math.round(Math.max(0, (morph - 0.9) / 0.1) * 60) / 100;
      if (opacity !== lastOpacity) {
        root.style.setProperty("--texture", String(opacity));
        lastOpacity = opacity;
      }
      root.dataset.phase = phase;
      root.dataset.morph = morph.toFixed(2);
    };

    const start = () => {
      if (raf || !engine || !onScreen || document.hidden) return;
      last = 0;
      raf = requestAnimationFrame(frame);
    };
    const stop = () => {
      cancelAnimationFrame(raf);
      raf = 0;
    };

    const onVisibility = () => (document.hidden ? stop() : start());
    const observer = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
      if (onScreen) start();
      else stop();
    });
    const onResize = () => {
      engine?.resize();
      dirty.current = true;
    };

    (async () => {
      const small = window.innerWidth < 768;
      const [sphereRes, linesRes] = await Promise.all([fetch("/hero/sphere.bin"), fetch("/hero/lines.bin")]);
      if (!sphereRes.ok || !linesRes.ok) throw new Error("hero assets missing");
      const sphere = parseSphere(await sphereRes.arrayBuffer(), await linesRes.arrayBuffer(), count);
      const first = timeline.current.index;
      await loadPortrait(first);
      if (disposed) return;
      engine = createHeroEngine(canvas, sphere, { pointCount: small ? 6000 : count, maxPixelRatio: small ? 1.5 : 2 });
      engine.setPortrait(cache.get(first)!);
      bufferIndex = first;
      info.current = { renderer: engine.rendererName, points: engine.pointCount };
      setEngineState("ready");
      dirty.current = true;
      observer.observe(root);
      document.addEventListener("visibilitychange", onVisibility);
      window.addEventListener("resize", onResize);
      start();
      // The rest load in the background; the sphere keeps turning if one is late.
      for (let i = 0; i < people.length; i++) void loadPortrait(i).catch(() => {});
    })().catch(() => {
      if (!disposed) setEngineState("failed");
    });

    window.__gcHero = {
      seek(ms) {
        timeline.current = seek(timeline.current, ms);
        dirty.current = true;
        publish();
      },
      state: () => ({ ...timeline.current, ...sample(timeline.current.t), ...info.current, running: raf !== 0 }),
    };

    return () => {
      disposed = true;
      stop();
      observer.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("resize", onResize);
      engine?.dispose();
      delete window.__gcHero;
    };
  }, [reduced, lowPower, people, count, publish]);

  const person = people[view.index];
  const position = playPosition(view.index, startIndex, people.length);

  const onSelectorKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowRight") act((s) => step(s, 1));
    else if (e.key === "ArrowLeft") act((s) => step(s, -1));
    else return;
    e.preventDefault();
  };

  const imageStyle = {
    "--w": person.stage.width,
    "--ox": person.stage.offsetX,
    "--oy": person.stage.offsetY,
    aspectRatio: `${person.stage.width} / ${person.stage.height}`,
  } as CSSProperties;

  return (
    <div
      ref={rootRef}
      className="hero-live"
      data-testid="hero"
      data-mode={isStatic ? "static" : animated ? "animated" : "loading"}
      data-index={view.index}
      data-slug={person.slug}
      data-pending={view.pending ?? ""}
      data-playing={view.playing}
      data-phase={animated ? view.phase : "portrait"}
    >
      <div
        className="hero-visual"
        role="img"
        aria-label={`${labels.heroLabel}: ${person.displayName}. ${labels.artwork}`}
      >
        <Image
          key={person.slug}
          className="hero-portrait"
          src={person.image}
          alt=""
          width={800}
          height={Math.round((800 * person.stage.height) / person.stage.width)}
          style={imageStyle}
          priority
          unoptimized
        />
        <canvas ref={canvasRef} className="hero-canvas" aria-hidden="true" hidden={isStatic} />
      </div>

      <section className="hero-info" aria-label={labels.eyebrow}>
        <p className="hero-eyebrow">{labels.eyebrow}</p>
        <div aria-live={view.playing && animated ? "off" : "polite"} aria-atomic="true">
          <h2 className="hero-name">
            {person.hasProfile ? (
              <Link href={`${profileBase}/${person.slug}`} title={labels.profileLink}>
                {person.displayName}
              </Link>
            ) : (
              person.displayName
            )}
          </h2>
          <p className="hero-years">{person.years}</p>
          <p className="hero-summary">{person.summary}</p>
          {person.quote && (
            <figure className="hero-quote">
              <blockquote lang={person.quote.lang}>
                <p>{person.quote.lang === "en" ? `“${person.quote.text}”` : `«${person.quote.text}»`}</p>
              </blockquote>
              <figcaption>{person.quote.attribution}</figcaption>
            </figure>
          )}
        </div>
        <div className="hero-pager">
          <button
            type="button"
            className="hero-arrow"
            aria-label={labels.previous}
            onClick={() => act((s) => step(s, -1))}
            data-testid="hero-prev"
          >
            <svg viewBox="0 0 12 20" fill="none" aria-hidden="true">
              <path d="M10 2L2 10l8 8" stroke="currentColor" strokeWidth="1.4" />
            </svg>
          </button>
          <span className="hero-count" data-testid="hero-count">
            <span className="visually-hidden">
              {position} {labels.of} {people.length}
            </span>
            <span aria-hidden="true">
              <b>{pad(position)}</b> / {pad(people.length)}
            </span>
          </span>
          <button
            type="button"
            className="hero-arrow"
            aria-label={labels.next}
            onClick={() => act((s) => step(s, 1))}
            data-testid="hero-next"
          >
            <svg viewBox="0 0 12 20" fill="none" aria-hidden="true">
              <path d="M2 2l8 8-8 8" stroke="currentColor" strokeWidth="1.4" />
            </svg>
          </button>
          {!isStatic && (
            <button
              type="button"
              className="hero-arrow hero-pause"
              aria-label={view.playing ? labels.pause : labels.play}
              aria-pressed={!view.playing}
              onClick={() => act((s) => setPlaying(s, !s.playing))}
              data-testid="hero-pause"
            >
              <svg viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">
                {view.playing ? <path d="M2 1h3.4v12H2zM8.6 1H12v12H8.6z" /> : <path d="M3 1l10 6-10 6z" />}
              </svg>
            </button>
          )}
        </div>
      </section>

      <div className="hero-selector" role="group" aria-label={labels.selector} onKeyDown={onSelectorKey}>
        <svg className="hero-orbit" viewBox="0 0 940 90" fill="none" aria-hidden="true" preserveAspectRatio="none">
          <ellipse cx="470" cy="45" rx="466" ry="38" stroke="url(#orbit-g)" strokeWidth="1" />
          <defs>
            <linearGradient id="orbit-g" x1="0" x2="1" y1="0" y2="0">
              <stop offset="0" stopColor="#e2bd8a" stopOpacity="0.15" />
              <stop offset="0.5" stopColor="#f1d9b0" stopOpacity="0.9" />
              <stop offset="1" stopColor="#e2bd8a" stopOpacity="0.15" />
            </linearGradient>
          </defs>
        </svg>
        <ul>
          {people.map((p, i) => (
            <li key={p.slug} data-pos={i}>
              <button
                type="button"
                aria-pressed={i === view.index}
                data-pending={i === view.pending ? "true" : undefined}
                onClick={() => act((s) => select(s, i))}
                data-testid={`hero-thumb-${p.slug}`}
              >
                <span className="hero-thumb">
                  <Image src={p.thumb} alt="" width={168} height={168} unoptimized />
                </span>
                <span className="hero-thumb-label">{p.label}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
