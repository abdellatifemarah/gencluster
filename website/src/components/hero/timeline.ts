/**
 * Hero timeline: a pure state machine with no DOM or WebGL in it, so the motion
 * contract can be unit-tested.
 *
 *   sphere (1.5 s) -> converging (3.5 s) -> portrait hold (4 s) -> dispersing (3.5 s) -> next
 *
 * `morph` runs linearly 0 -> 1 -> 0; easing and per-particle stagger are applied in the
 * shader as a function of morph only, so any two moments with the same morph look the
 * same. That is what lets a selection reverse mid-flight without a visual jump.
 */
export const PHASE_MS = { sphere: 1500, converge: 3500, hold: 4000, disperse: 3500 } as const;
export const CONVERGE_START = PHASE_MS.sphere;
export const HOLD_START = CONVERGE_START + PHASE_MS.converge;
export const DISPERSE_START = HOLD_START + PHASE_MS.hold;
export const CYCLE_MS = DISPERSE_START + PHASE_MS.disperse;
/** A hidden tab or a long frame never makes the animation skip ahead. */
export const MAX_STEP_MS = 100;

export type Phase = "sphere" | "converging" | "portrait" | "dispersing";

export type Timeline = {
  /** Portrait currently owned by the cycle (shown in the UI). */
  index: number;
  /** Milliseconds into the current cycle. */
  t: number;
  /** Portrait requested by the user; taken up when the sphere is reached. */
  pending: number | null;
  playing: boolean;
  /** Set when a selection was made while paused: play to the new portrait, then pause again. */
  stopAtPortrait: boolean;
  count: number;
};

export function createTimeline(count: number, index = 0, playing = true): Timeline {
  return { index: mod(index, count), t: 0, pending: null, playing, stopAtPortrait: false, count };
}

const mod = (n: number, m: number) => ((n % m) + m) % m;

export function sample(t: number): { phase: Phase; morph: number } {
  if (t < CONVERGE_START) return { phase: "sphere", morph: 0 };
  if (t < HOLD_START) return { phase: "converging", morph: (t - CONVERGE_START) / PHASE_MS.converge };
  if (t < DISPERSE_START) return { phase: "portrait", morph: 1 };
  return { phase: "dispersing", morph: Math.max(0, 1 - (t - DISPERSE_START) / PHASE_MS.disperse) };
}

/**
 * Moves time forward. `canConverge` is false while the next portrait's data is still
 * loading: the sphere simply keeps turning until it is ready.
 */
export function advance(s: Timeline, dtMs: number, canConverge = true): Timeline {
  if (!s.playing || dtMs <= 0) return s;
  const before = s.t;
  let t = before + Math.min(dtMs, MAX_STEP_MS);
  // Hold just inside the sphere phase, so the phase reads "sphere" while waiting.
  if (!canConverge && before < CONVERGE_START && t >= CONVERGE_START) t = CONVERGE_START - 1;

  if (t >= CYCLE_MS) {
    // Back at the sphere: only here does the portrait change.
    return { ...s, index: s.pending ?? mod(s.index + 1, s.count), pending: null, t: t - CYCLE_MS };
  }
  if (s.stopAtPortrait && before < HOLD_START && t >= HOLD_START) {
    return { ...s, t: HOLD_START, playing: false, stopAtPortrait: false };
  }
  return { ...s, t };
}

/** User picks a portrait. The change always travels through the sphere state. */
export function select(s: Timeline, target: number): Timeline {
  const want = mod(target, s.count);
  const resume = s.playing ? {} : { playing: true, stopAtPortrait: true };
  const { phase, morph } = sample(s.t);

  if (phase === "sphere") {
    if (want === s.index && s.pending === null) return s;
    return { ...s, ...resume, index: want, pending: null };
  }
  if (want === s.index) {
    // Re-selecting the current portrait cancels a queued change.
    return s.pending === null ? s : { ...s, pending: null };
  }
  if (phase === "converging") {
    // Turn around: continue from the moment of the dispersal that has the same morph.
    return { ...s, ...resume, pending: want, t: DISPERSE_START + (1 - morph) * PHASE_MS.disperse };
  }
  if (phase === "portrait") {
    return { ...s, ...resume, pending: want, t: DISPERSE_START };
  }
  return { ...s, ...resume, pending: want };
}

/** Previous / next relative to whatever the user last asked for. */
export function step(s: Timeline, direction: 1 | -1): Timeline {
  return select(s, (s.pending ?? s.index) + direction);
}

export function setPlaying(s: Timeline, playing: boolean): Timeline {
  return { ...s, playing, stopAtPortrait: false };
}

/** Jumps to a moment of the cycle (review and automated tests only). */
export function seek(s: Timeline, t: number): Timeline {
  return { ...s, t: Math.min(Math.max(t, 0), CYCLE_MS - 1) };
}

/** Position in the play order, which starts at `start` (the design shows "01 / 05" first). */
export function playPosition(index: number, start: number, count: number): number {
  return mod(index - start, count) + 1;
}
