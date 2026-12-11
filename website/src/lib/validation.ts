import { isChronological, isRealDate, toPartialDate, type PartialDate } from "@/lib/dates";
import { isRegionCode } from "@/lib/regions";
import { RELATIONSHIP_TYPES, type RelationshipType } from "@/lib/data/types";

export type SubmissionKind = "profile" | "correction" | "relationship";
export const SUBMISSION_KINDS: SubmissionKind[] = ["profile", "correction", "relationship"];

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const isSlug = (v: string): boolean => v.length >= 2 && v.length <= 120 && SLUG.test(v);
export const isUuid = (v: string): boolean => UUID.test(v);
export const isEmail = (v: string): boolean => v.length <= 254 && EMAIL.test(v);

/** Only plain http(s) links are accepted; javascript:, data: and friends are refused. */
export function safeHttpUrl(value: string): string | null {
  try {
    const u = new URL(value.trim());
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (u.username || u.password) return null;
    return u.toString().length <= 2000 ? u.toString() : null;
  } catch {
    return null;
  }
}

const TRANSLIT: Record<string, string> = {
  а: "a",
  б: "b",
  в: "v",
  г: "h",
  ґ: "g",
  д: "d",
  е: "e",
  є: "ie",
  ж: "zh",
  з: "z",
  и: "y",
  і: "i",
  ї: "i",
  й: "i",
  к: "k",
  л: "l",
  м: "m",
  н: "n",
  о: "o",
  п: "p",
  р: "r",
  с: "s",
  т: "t",
  у: "u",
  ф: "f",
  х: "kh",
  ц: "ts",
  ч: "ch",
  ш: "sh",
  щ: "shch",
  ь: "",
  ю: "iu",
  я: "ia",
  ё: "e",
  ы: "y",
  э: "e",
  ъ: "",
  "’": "",
  "'": "",
  ʼ: "",
};

/** Latin slug suggestion from a Ukrainian or Russian name (simplified national transliteration). */
export function slugify(name: string): string {
  const out = Array.from(name.toLowerCase())
    .map((ch) => (ch in TRANSLIT ? TRANSLIT[ch] : ch))
    .join("")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120)
    .replace(/-+$/g, "");
  return out;
}

type Fields = { get(name: string): unknown };

const text = (f: Fields, name: string, max: number): string => {
  const v = f.get(name);
  return typeof v === "string" ? v.trim().slice(0, max) : "";
};

function intOrNull(f: Fields, name: string): number | null | "invalid" {
  const raw = text(f, name, 6);
  if (raw === "") return null;
  if (!/^\d{1,4}$/.test(raw)) return "invalid";
  return Number(raw);
}

function dateFrom(f: Fields, prefix: "birth" | "death"): PartialDate | "invalid" {
  const y = intOrNull(f, `${prefix}_year`);
  const m = intOrNull(f, `${prefix}_month`);
  const d = intOrNull(f, `${prefix}_day`);
  if (y === "invalid" || m === "invalid" || d === "invalid") return "invalid";
  // A month without a year, or a day without a month, is not a usable date.
  if ((m !== null && y === null) || (d !== null && m === null)) return "invalid";
  if (y !== null && (y < 1 || y > 2200)) return "invalid";
  if (m !== null && (m < 1 || m > 12)) return "invalid";
  if (d !== null && (d < 1 || d > 31)) return "invalid";
  const pd = toPartialDate(y, m, d);
  return isRealDate(pd) ? pd : "invalid";
}

export type ParsedSource = { title: string; url: string | null; type: string };

/** One source per line: "Title | https://link". The link is optional. */
export function parseSources(value: string): ParsedSource[] | "invalid_url" {
  const out: ParsedSource[] = [];
  for (const line of value.split(/\r?\n/).slice(0, 20)) {
    const [rawTitle, ...rest] = line.split("|");
    const title = rawTitle.trim().slice(0, 500);
    const rawUrl = rest.join("|").trim();
    if (!title && !rawUrl) continue;
    if (!title) return "invalid_url";
    let url: string | null = null;
    if (rawUrl) {
      url = safeHttpUrl(rawUrl);
      if (!url) return "invalid_url";
    }
    out.push({ title, url, type: "other" });
  }
  return out;
}

export type ParsedSubmission =
  | { ok: false; error: string }
  | {
      ok: true;
      id: string | null;
      kind: SubmissionKind;
      targetSlug: string | null;
      otherSlug: string | null;
      payload: Record<string, unknown>;
      rights: boolean;
      intent: "save" | "submit";
    };

const dateJson = (d: PartialDate) => ({ year: d.year, month: d.month, day: d.day });

/**
 * Turns the submission form into the JSON payload stored in `submissions.payload`.
 * This is convenience validation for good error messages; the database functions
 * re-check everything that matters for authorization and integrity.
 */
export function parseSubmissionForm(f: Fields): ParsedSubmission {
  const kind = text(f, "kind", 20) as SubmissionKind;
  if (!SUBMISSION_KINDS.includes(kind)) return { ok: false, error: "invalid_payload" };
  const id = text(f, "id", 40);
  if (id && !isUuid(id)) return { ok: false, error: "invalid_payload" };
  const intent = text(f, "intent", 10) === "submit" ? "submit" : "save";
  const rights = f.get("rights") === "on";

  const sources = parseSources(text(f, "sources", 8000));
  if (sources === "invalid_url") return { ok: false, error: "invalid_url" };
  const evidence = text(f, "evidence_note", 4000);

  const birth = dateFrom(f, "birth");
  const death = dateFrom(f, "death");
  if (birth === "invalid" || death === "invalid") return { ok: false, error: "invalid_date" };
  if (!isChronological(birth, death)) return { ok: false, error: "invalid_date" };

  const region = text(f, "region_code", 10);
  if (region && !isRegionCode(region)) return { ok: false, error: "invalid_payload" };

  const nameOriginal = text(f, "name_original", 200);
  const uk = {
    display_name: text(f, "display_name_uk", 200),
    summary: text(f, "summary_uk", 500),
    biography: text(f, "biography_uk", 20000),
    city_label: text(f, "city_uk", 200),
  };
  const ruName = text(f, "display_name_ru", 200);

  const targetSlug = text(f, "target_slug", 120).toLowerCase();
  const otherSlug = text(f, "other_slug", 120).toLowerCase();

  if (kind === "profile") {
    const translations: Record<string, unknown> = { uk };
    if (ruName) translations.ru = { display_name: ruName };
    const payload: Record<string, unknown> = {
      category: "memorial",
      name_original: nameOriginal,
      birth: dateJson(birth),
      death: dateJson(death),
      region_code: region || null,
      translations,
      sources,
      evidence_note: evidence,
    };
    if (intent === "submit" && (!nameOriginal || !uk.display_name)) return { ok: false, error: "name_required" };
    if (intent === "submit" && !evidence && sources.length === 0) return { ok: false, error: "evidence_required" };
    return { ok: true, id: id || null, kind, targetSlug: null, otherSlug: null, payload, rights, intent };
  }

  if (!isSlug(targetSlug)) return { ok: false, error: "target_not_found" };

  if (kind === "correction") {
    const description = text(f, "description", 4000);
    if (intent === "submit" && !description) return { ok: false, error: "description_required" };
    // Only fields the contributor actually filled in become proposed changes.
    const changes: Record<string, unknown> = {};
    if (nameOriginal) changes.name_original = nameOriginal;
    if (birth.precision !== "unknown") changes.birth = dateJson(birth);
    if (death.precision !== "unknown") changes.death = dateJson(death);
    if (region) changes.region_code = region;
    if (uk.display_name) changes.translations = { uk };
    if (sources.length) changes.sources = sources;
    return {
      ok: true,
      id: id || null,
      kind,
      targetSlug,
      otherSlug: null,
      rights,
      intent,
      payload: { description, changes, evidence_note: evidence },
    };
  }

  const type = text(f, "relation_type", 20) as RelationshipType;
  if (!RELATIONSHIP_TYPES.includes(type)) return { ok: false, error: "invalid_payload" };
  if (!isSlug(otherSlug) || otherSlug === targetSlug) return { ok: false, error: "target_not_found" };
  return {
    ok: true,
    id: id || null,
    kind,
    targetSlug,
    otherSlug,
    rights,
    intent,
    payload: { type, evidence_note: evidence },
  };
}
