import type { Dictionary } from "@/i18n";

export type DatePrecision = "unknown" | "year" | "month" | "day";

/** A date known only as far as `precision` says. Missing parts are null, never guessed. */
export type PartialDate = {
  precision: DatePrecision;
  year: number | null;
  month: number | null;
  day: number | null;
};

export const UNKNOWN_DATE: PartialDate = { precision: "unknown", year: null, month: null, day: null };

const isInt = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

/** Builds a PartialDate from loose parts; a missing year makes everything unknown. */
export function toPartialDate(year?: number | null, month?: number | null, day?: number | null): PartialDate {
  if (!isInt(year, 1, 2200)) return UNKNOWN_DATE;
  if (!isInt(month, 1, 12)) return { precision: "year", year, month: null, day: null };
  if (!isInt(day, 1, 31)) return { precision: "month", year, month, day: null };
  return { precision: "day", year, month, day };
}

/** True when a day-precision date exists in the calendar (rejects 31 February). */
export function isRealDate(d: PartialDate): boolean {
  if (d.precision !== "day" || d.year === null || d.month === null || d.day === null) return true;
  const js = new Date(Date.UTC(2000, d.month - 1, d.day));
  js.setUTCFullYear(d.year);
  return js.getUTCMonth() === d.month - 1 && js.getUTCDate() === d.day;
}

/** Compares only the parts both dates have. Returns false when death is before birth. */
export function isChronological(birth: PartialDate, death: PartialDate): boolean {
  if (birth.year === null || death.year === null) return true;
  if (death.year !== birth.year) return death.year > birth.year;
  if (birth.month === null || death.month === null) return true;
  if (death.month !== birth.month) return death.month > birth.month;
  if (birth.day === null || death.day === null) return true;
  return death.day >= birth.day;
}

export function formatPartialDate(d: PartialDate, t: Dictionary): string {
  if (d.precision === "unknown" || d.year === null) return t.profile.unknown;
  if (d.precision === "year" || d.month === null) return String(d.year);
  if (d.precision === "month" || d.day === null) return `${t.monthsNominative[d.month - 1]} ${d.year}`;
  return `${d.day} ${t.months[d.month - 1]} ${d.year}`;
}

/** "1871 — 1913", with "?" for an unknown year so nothing is implied. */
export function formatLifespan(birth: PartialDate, death: PartialDate): string {
  if (birth.year === null && death.year === null) return "";
  return `${birth.year ?? "?"} — ${death.year ?? "?"}`;
}
