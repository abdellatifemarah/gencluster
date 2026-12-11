import { describe, expect, it } from "vitest";
import {
  advance,
  CONVERGE_START,
  createTimeline,
  CYCLE_MS,
  DISPERSE_START,
  HOLD_START,
  MAX_STEP_MS,
  playPosition,
  sample,
  select,
  setPlaying,
  step,
  type Timeline,
} from "@/components/hero/timeline";

/** Runs the clock in 16 ms frames. */
function run(s: Timeline, ms: number, canConverge = true): Timeline {
  for (let t = 0; t < ms; t += 16) s = advance(s, 16, canConverge);
  return s;
}

describe("hero timeline", () => {
  it("goes sphere -> converging -> portrait -> dispersing -> next portrait", () => {
    let s = createTimeline(5, 2);
    const seen: string[] = [];
    for (let t = 0; t < CYCLE_MS + 200; t += 16) {
      const phase = sample(s.t).phase;
      if (seen[seen.length - 1] !== phase) seen.push(phase);
      s = advance(s, 16);
    }
    expect(seen).toEqual(["sphere", "converging", "portrait", "dispersing", "sphere"]);
    expect(s.index).toBe(3);
  });

  it("matches the contract timings (1.5 s, 3.5 s, 4 s, 3.5 s)", () => {
    expect([CONVERGE_START, HOLD_START, DISPERSE_START, CYCLE_MS]).toEqual([1500, 5000, 9000, 12500]);
    expect(sample(0).morph).toBe(0);
    expect(sample(HOLD_START).morph).toBe(1);
    expect(sample(CONVERGE_START + 1750).morph).toBeCloseTo(0.5);
    expect(sample(DISPERSE_START + 1750).morph).toBeCloseTo(0.5);
  });

  it("moves morph continuously, never jumping between frames", () => {
    let s = createTimeline(5, 0);
    let prev = sample(s.t).morph;
    for (let t = 0; t < CYCLE_MS * 2; t += 16) {
      s = advance(s, 16);
      const m = sample(s.t).morph;
      expect(Math.abs(m - prev)).toBeLessThan(0.01);
      prev = m;
    }
  });

  it("changes portrait only at the sphere and routes a selection through it", () => {
    let s = run(createTimeline(5, 2), HOLD_START + 500);
    expect(sample(s.t).phase).toBe("portrait");
    s = select(s, 0);
    expect(s.index).toBe(2); // still the old face while it disperses
    expect(s.pending).toBe(0);
    expect(sample(s.t)).toEqual({ phase: "dispersing", morph: 1 });
    s = run(s, 3600);
    expect(s.index).toBe(0);
    expect(s.pending).toBeNull();
    expect(sample(s.t).phase).toBe("sphere");
  });

  it("reverses mid-flight without a visual jump", () => {
    let s = run(createTimeline(5, 2), CONVERGE_START + 1200);
    const before = sample(s.t).morph;
    s = select(s, 4);
    expect(sample(s.t).phase).toBe("dispersing");
    expect(sample(s.t).morph).toBeCloseTo(before, 6);
  });

  it("switches immediately when selected during the sphere", () => {
    const s = select(run(createTimeline(5, 2), 300), 1);
    expect(s.index).toBe(1);
    expect(s.pending).toBeNull();
  });

  it("supports previous / next with wrap-around and repeated presses", () => {
    let s = run(createTimeline(5, 0), HOLD_START + 100);
    s = step(s, -1);
    expect(s.pending).toBe(4);
    s = step(s, -1);
    expect(s.pending).toBe(3);
    s = step(step(s, 1), 1);
    expect(s.pending).toBeNull(); // back to the current portrait cancels the change
  });

  it("pauses completely and does not catch up afterwards", () => {
    let s = run(createTimeline(5, 0), 2000);
    const frozen = setPlaying(s, false);
    expect(run(frozen, 5000).t).toBe(frozen.t);
    s = advance(setPlaying(frozen, true), 60_000); // e.g. the tab was hidden for a minute
    expect(s.t - frozen.t).toBe(MAX_STEP_MS);
  });

  it("plays to the chosen portrait and pauses again when selected while paused", () => {
    let s = setPlaying(run(createTimeline(5, 0), HOLD_START + 100), false);
    s = select(s, 3);
    expect(s.playing).toBe(true);
    s = run(s, 20_000);
    expect(s.playing).toBe(false);
    expect(s.index).toBe(3);
    expect(sample(s.t)).toEqual({ phase: "portrait", morph: 1 });
  });

  it("keeps the sphere turning while the next portrait is still loading", () => {
    let s = run(createTimeline(5, 0), 4000, false);
    expect(sample(s.t).phase).toBe("sphere");
    s = run(s, 200, true);
    expect(sample(s.t).phase).toBe("converging");
  });

  it("numbers portraits in play order starting from the first one shown", () => {
    expect([2, 3, 4, 0, 1].map((i) => playPosition(i, 2, 5))).toEqual([1, 2, 3, 4, 5]);
  });
});
