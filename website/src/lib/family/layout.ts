import { starCoordinates } from "@/lib/star";

export type LayoutPerson = { id: string; layoutX: number | null; layoutY: number | null };
export type LayoutRelation = { from: string; to: string; type: "parent" | "partner" | "sibling" | "other" };
export type Point = { x: number; y: number };

/**
 * Deterministic layout of a family constellation, in the unit square.
 *
 * Only what members entered is used: "parent" ties place children one row below their
 * parents, partners and siblings share a row. Nothing is inferred from names or dates.
 * Order inside a row comes from each person's immutable star, so the same data always
 * gives the same picture. A position the family saved by hand always wins.
 */
export function familyLayout(people: LayoutPerson[], relations: LayoutRelation[]): Map<string, Point> {
  const ids = new Set(people.map((p) => p.id));
  const rels = relations.filter((r) => ids.has(r.from) && ids.has(r.to));
  const row = new Map<string, number>(people.map((p) => [p.id, 0]));

  // Longest-path layering over parent ties; the iteration cap also stops on bad (cyclic) data.
  for (let pass = 0; pass < people.length + 1; pass++) {
    let changed = false;
    for (const r of rels) {
      if (r.type === "parent" && row.get(r.to)! < row.get(r.from)! + 1) {
        row.set(r.to, Math.min(row.get(r.from)! + 1, people.length));
        changed = true;
      }
    }
    // Partners and siblings sit on the same row (the lower of the two).
    for (const r of rels) {
      if (r.type === "partner" || r.type === "sibling") {
        const depth = Math.max(row.get(r.from)!, row.get(r.to)!);
        if (row.get(r.from) !== depth || row.get(r.to) !== depth) {
          row.set(r.from, depth);
          row.set(r.to, depth);
          changed = true;
        }
      }
    }
    if (!changed) break;
  }

  const rows = new Map<number, string[]>();
  for (const p of people) {
    const depth = row.get(p.id)!;
    rows.set(depth, [...(rows.get(depth) ?? []), p.id]);
  }
  const depths = [...rows.keys()].sort((a, b) => a - b);
  const out = new Map<string, Point>();
  depths.forEach((depth, i) => {
    const members = rows.get(depth)!.sort((a, b) => starCoordinates(a).x - starCoordinates(b).x || a.localeCompare(b));
    members.forEach((id, j) => {
      const star = starCoordinates(id);
      out.set(id, {
        x: clamp((j + 1) / (members.length + 1) + star.y * 0.015),
        y: clamp(depths.length === 1 ? 0.5 + star.z * 0.12 : 0.12 + (i / (depths.length - 1)) * 0.76 + star.z * 0.02),
      });
    });
  });
  for (const p of people) {
    if (p.layoutX !== null && p.layoutY !== null) out.set(p.id, { x: clamp(p.layoutX), y: clamp(p.layoutY) });
  }
  return out;
}

const clamp = (v: number) => Math.min(0.97, Math.max(0.03, v));

export type CalendarEntry = {
  personId: string;
  kind: "born" | "died";
  month: number;
  day: number;
  year: number;
  next: string;
};

/** Birthdays and anniversaries with a known day and month, ordered from `today` onwards. */
export function memoryCalendar(
  people: {
    id: string;
    birth: [number | null, number | null, number | null];
    death: [number | null, number | null, number | null];
  }[],
  today: Date,
): CalendarEntry[] {
  const start = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const entries: CalendarEntry[] = [];
  for (const p of people) {
    for (const [kind, [year, month, day]] of [
      ["born", p.birth],
      ["died", p.death],
    ] as const) {
      if (!year || !month || !day) continue;
      let next = Date.UTC(today.getUTCFullYear(), month - 1, day);
      if (next < start) next = Date.UTC(today.getUTCFullYear() + 1, month - 1, day);
      entries.push({ personId: p.id, kind, month, day, year, next: new Date(next).toISOString().slice(0, 10) });
    }
  }
  return entries.sort((a, b) => a.next.localeCompare(b.next) || a.personId.localeCompare(b.personId));
}
