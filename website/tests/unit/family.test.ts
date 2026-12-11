import { describe, expect, it } from "vitest";
import { familyLayout, memoryCalendar } from "@/lib/family/layout";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const P = (n: number, x: number | null = null, y: number | null = null) => ({ id: id(n), layoutX: x, layoutY: y });

describe("family constellation layout", () => {
  const people = [P(1), P(2), P(3), P(4), P(5)];
  const rels = [
    { from: id(1), to: id(3), type: "parent" as const },
    { from: id(2), to: id(3), type: "parent" as const },
    { from: id(1), to: id(2), type: "partner" as const },
    { from: id(3), to: id(4), type: "parent" as const },
  ];

  it("puts children below parents and partners on one row", () => {
    const l = familyLayout(people, rels);
    expect(Math.abs(l.get(id(1))!.y - l.get(id(2))!.y)).toBeLessThan(0.05);
    expect(l.get(id(3))!.y).toBeGreaterThan(l.get(id(1))!.y + 0.2);
    expect(l.get(id(4))!.y).toBeGreaterThan(l.get(id(3))!.y + 0.2);
    for (const p of l.values()) {
      expect(p.x).toBeGreaterThanOrEqual(0.03);
      expect(p.x).toBeLessThanOrEqual(0.97);
    }
  });

  it("is deterministic and independent of input order", () => {
    const a = familyLayout(people, rels);
    const b = familyLayout([...people].reverse(), [...rels].reverse());
    expect([...a.entries()].sort()).toEqual([...b.entries()].sort());
  });

  it("never links unrelated people and keeps a hand-placed star where the family put it", () => {
    const l = familyLayout([...people.slice(0, 4), P(5, 0.9, 0.2)], rels);
    expect(l.get(id(5))).toEqual({ x: 0.9, y: 0.2 });
    expect(l.size).toBe(5);
  });

  it("survives contradictory data without looping", () => {
    const cyclic = [...rels, { from: id(4), to: id(1), type: "parent" as const }];
    expect(familyLayout(people, cyclic).size).toBe(5);
  });
});

describe("memory calendar", () => {
  it("lists only dates with a known day and month, soonest first, wrapping the year", () => {
    const entries = memoryCalendar(
      [
        { id: id(1), birth: [1930, 3, 9], death: [2001, 12, 20] },
        { id: id(2), birth: [1958, null, null], death: [null, null, null] },
        { id: id(3), birth: [1990, 12, 11], death: [null, null, null] },
      ],
      new Date("2026-12-12T10:00:00Z"),
    );
    expect(entries.map((e) => [e.personId, e.kind, e.next])).toEqual([
      [id(1), "died", "2026-12-20"],
      [id(1), "born", "2027-03-09"],
      [id(3), "born", "2027-12-11"],
    ]);
  });
});
