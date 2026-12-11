import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import catalog from "../../content/demo-catalog.json";
import manifest from "../../public/hero/manifest.json";
import en from "@/i18n/en";
import uk from "@/i18n/uk";
import { href, switchLocalePath } from "@/i18n/config";
import { demoRepository, getHeroPeople, searchCatalog } from "@/lib/data/demo";
import {
  formatLifespan,
  formatPartialDate,
  isChronological,
  isRealDate,
  toPartialDate,
  UNKNOWN_DATE,
} from "@/lib/dates";
import { processImageUpload } from "@/lib/media";
import { allowRequest } from "@/lib/rate-limit";
import { REGIONS } from "@/lib/regions";
import { assignStars, starCoordinates } from "@/lib/star";
import { isEmail, isSlug, parseSources, parseSubmissionForm, safeHttpUrl, slugify } from "@/lib/validation";

const form = (o: Record<string, string>) => ({ get: (k: string) => o[k] });

describe("partial dates", () => {
  it("never invents missing parts", () => {
    expect(toPartialDate(null, 5, 3)).toEqual(UNKNOWN_DATE);
    expect(toPartialDate(1990, null, 12)).toEqual({ precision: "year", year: 1990, month: null, day: null });
    expect(toPartialDate(1990, 4, null).precision).toBe("month");
    expect(formatPartialDate(UNKNOWN_DATE, uk)).toBe("невідомо");
    expect(formatPartialDate(toPartialDate(1990), uk)).toBe("1990");
    expect(formatPartialDate(toPartialDate(1990, 4), uk)).toBe("квітень 1990");
    expect(formatPartialDate(toPartialDate(1871, 2, 25), uk)).toBe("25 лютого 1871");
    expect(formatPartialDate(toPartialDate(1871, 2, 25), en)).toBe("25 February 1871");
    expect(formatPartialDate(toPartialDate(2023, 3), en)).toBe("March 2023");
    expect(formatLifespan(UNKNOWN_DATE, toPartialDate(2023))).toBe("? — 2023");
    expect(formatLifespan(UNKNOWN_DATE, UNKNOWN_DATE)).toBe("");
  });

  it("checks calendar validity and chronology only as far as known", () => {
    expect(isRealDate(toPartialDate(2023, 2, 31))).toBe(false);
    expect(isRealDate(toPartialDate(2024, 2, 29))).toBe(true);
    expect(isChronological(toPartialDate(1990), toPartialDate(1989))).toBe(false);
    expect(isChronological(toPartialDate(1990, 5), toPartialDate(1990))).toBe(true);
    expect(isChronological(UNKNOWN_DATE, toPartialDate(1900))).toBe(true);
  });
});

describe("star coordinates", () => {
  it("are deterministic, in range and depend only on the id", () => {
    const id = catalog.profiles[0].id;
    expect(starCoordinates(id)).toEqual(starCoordinates(id.toUpperCase()));
    for (const v of Object.values(starCoordinates(id))) expect(v >= -1 && v < 1).toBe(true);
    expect(starCoordinates(id, 1)).not.toEqual(starCoordinates(id, 0));
    const all = assignStars(catalog.profiles.map((p) => p.id));
    expect(new Set([...all.values()].map((p) => `${p.x},${p.y},${p.z}`)).size).toBe(catalog.profiles.length);
  });
});

describe("translations", () => {
  const keys = (o: unknown, prefix = ""): string[] =>
    o && typeof o === "object" && !Array.isArray(o)
      ? Object.entries(o).flatMap(([k, v]) => keys(v, `${prefix}${k}.`))
      : [prefix.slice(0, -1)];

  it("English has exactly the same keys as Ukrainian and no empty strings", () => {
    expect(keys(en).sort()).toEqual(keys(uk).sort());
    const empty = (o: unknown): boolean =>
      typeof o === "string"
        ? o.trim() === ""
        : Array.isArray(o)
          ? o.some(empty)
          : typeof o === "object" && o !== null
            ? Object.values(o).some(empty)
            : false;
    expect(empty(uk)).toBe(false);
    expect(empty(en)).toBe(false);
    expect(JSON.stringify(en)).not.toMatch(/[А-Яа-яІіЇїЄє]/);
  });

  it("does not carry the unverified claim from the mock-up", () => {
    expect(JSON.stringify([uk, en]).toLowerCase()).not.toMatch(/мільйон|миллион|million/);
  });

  it("builds and switches locale paths", () => {
    expect(href("uk", "/heritage")).toBe("/uk/heritage");
    expect(href("uk")).toBe("/uk");
    expect(href("en", "/heritage")).toBe("/en/heritage");
    expect(switchLocalePath("/uk/people/ivan-franko", "en")).toBe("/en/people/ivan-franko");
    expect(switchLocalePath("/uk", "en")).toBe("/en");
  });

  it("names every region with a unique ISO code", () => {
    expect(new Set(REGIONS.map((r) => r.code)).size).toBe(REGIONS.length);
    expect(REGIONS.every((r) => /^UA-\d\d$/.test(r.code) && r.uk && r.en)).toBe(true);
  });
});

describe("demo catalog", () => {
  it("contains heritage only: the memorial is never seeded with invented people", () => {
    expect(catalog.profiles.every((p) => p.category === "heritage")).toBe(true);
    expect(searchCatalog({ category: "memorial" }, "uk").total).toBe(0);
  });

  it("searches like the database function", () => {
    const slugs = (r: { items: { slug: string }[] }) => r.items.map((p) => p.slug);
    expect(slugs(searchCatalog({ q: "франк" }, "uk"))).toEqual(["ivan-franko"]);
    expect(slugs(searchCatalog({ q: "українка" }, "uk"))).toEqual(["lesya-ukrainka"]);
    expect(slugs(searchCatalog({ region: "UA-46" }, "uk"))).toEqual(["ivan-franko"]);
    expect(slugs(searchCatalog({ yearFrom: 1920, yearTo: 1990 }, "uk"))).toEqual(["vasyl-stus", "mykhailo-hrushevsky"]);
    expect(searchCatalog({ q: "%" }, "uk").total).toBe(0);
  });

  it("returns approved relations on both sides and null for unknown slugs", async () => {
    const franko = await demoRepository.getBySlug("ivan-franko", "en");
    expect(franko?.displayName).toBe("Ivan Franko");
    expect(franko?.relations.map((r) => r.slug)).toEqual(["lesya-ukrainka", "mykhailo-hrushevsky"]);
    expect((await demoRepository.getBySlug("lesya-ukrainka", "uk"))?.relations.map((r) => r.slug)).toEqual([
      "ivan-franko",
    ]);
    expect(await demoRepository.getBySlug("nobody", "uk")).toBeNull();
  });

  it("has a built particle asset of the right size for every hero portrait", () => {
    const hero = getHeroPeople("uk");
    expect(hero.people.length).toBeGreaterThanOrEqual(2);
    expect(hero.people[hero.startIndex].slug).toBe("lesya-ukrainka");
    const pub = path.resolve(__dirname, "../../public");
    expect(fs.statSync(path.join(pub, manifest.sphere)).size).toBe(manifest.count * 16);
    for (const p of hero.people) {
      expect(fs.statSync(path.join(pub, p.bin)).size).toBe(manifest.count * 16);
      expect(fs.existsSync(path.join(pub, p.image)) && fs.existsSync(path.join(pub, p.thumb))).toBe(true);
    }
  });
});

describe("input validation", () => {
  it("accepts only plain http(s) links", () => {
    expect(safeHttpUrl("https://example.org/a?b=1")).toBe("https://example.org/a?b=1");
    for (const bad of [
      "javascript:alert(1)",
      "data:text/html,x",
      "ftp://x.y",
      "//evil",
      "https://user:pw@x.y",
      "not a url",
    ]) {
      expect(safeHttpUrl(bad)).toBeNull();
    }
    expect(parseSources("Назва | https://example.org\n\nЛише назва")).toEqual([
      { title: "Назва", url: "https://example.org/", type: "other" },
      { title: "Лише назва", url: null, type: "other" },
    ]);
    expect(parseSources("X | javascript:alert(1)")).toBe("invalid_url");
  });

  it("validates slugs, emails and transliterates names", () => {
    expect(isSlug("lesya-ukrainka")).toBe(true);
    expect(["", "a", "Bad", "a--b", "-a", "a_b", "../x"].some(isSlug)).toBe(false);
    expect(isEmail("a@b.co")).toBe(true);
    expect(isEmail("a@b")).toBe(false);
    expect(slugify("Леся Українка")).toBe("lesia-ukrainka");
    expect(isSlug(slugify("Іван Якович Франко"))).toBe(true);
  });

  it("builds a profile payload with unknown dates preserved", () => {
    const r = parseSubmissionForm(
      form({
        kind: "profile",
        intent: "submit",
        rights: "on",
        name_original: "Тест",
        display_name_uk: "Тест",
        death_year: "2023",
        evidence_note: "private",
      }),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.payload).toMatchObject({
      category: "memorial",
      birth: { year: null, month: null, day: null },
      death: { year: 2023, month: null, day: null },
    });
  });

  it("rejects impossible or half-given dates and missing essentials", () => {
    const base = { kind: "profile", intent: "submit", name_original: "Т", display_name_uk: "Т", evidence_note: "x" };
    const err = (o: Record<string, string>) => {
      const r = parseSubmissionForm(form(o));
      return r.ok ? null : r.error;
    };
    expect(err({ ...base, birth_month: "5" })).toBe("invalid_date");
    expect(err({ ...base, birth_year: "2023", birth_month: "2", birth_day: "31" })).toBe("invalid_date");
    expect(err({ ...base, birth_year: "2000", death_year: "1990" })).toBe("invalid_date");
    expect(err({ ...base, birth_year: "abc" })).toBe("invalid_date");
    expect(err({ ...base, name_original: "" })).toBe("name_required");
    expect(err({ ...base, evidence_note: "" })).toBe("evidence_required");
    expect(err({ ...base, region_code: "XX-99" })).toBe("invalid_payload");
    expect(err({ kind: "nonsense" })).toBe("invalid_payload");
    expect(err({ kind: "correction", target_slug: "../etc" })).toBe("target_not_found");
    expect(err({ kind: "relationship", target_slug: "a-b", other_slug: "a-b", relation_type: "friend" })).toBe(
      "target_not_found",
    );
    expect(err({ kind: "relationship", target_slug: "a-b", other_slug: "c-d", relation_type: "enemy" })).toBe(
      "invalid_payload",
    );
  });

  it("only proposes the fields a correction actually filled in", () => {
    const r = parseSubmissionForm(
      form({ kind: "correction", target_slug: "ivan-franko", description: "Дата", birth_year: "1856" }),
    );
    expect(r.ok && r.payload.changes).toEqual({ birth: { year: 1856, month: null, day: null } });
  });
});

describe("uploads", () => {
  it("strips EXIF/GPS metadata and re-encodes to WebP", async () => {
    const withExif = await sharp({ create: { width: 64, height: 48, channels: 3, background: "#884422" } })
      .withExif({
        IFD0: { Copyright: "SECRET-OWNER", ImageDescription: "home address" },
        IFD3: { GPSLatitudeRef: "N", GPSLatitude: "50/1 27/1 0/1" },
      })
      .jpeg()
      .toBuffer();
    expect((await sharp(withExif).metadata()).exif).toBeDefined();
    const out = await processImageUpload(withExif);
    expect(out?.contentType).toBe("image/webp");
    const meta = await sharp(out!.data).metadata();
    expect(meta.format).toBe("webp");
    expect(meta.exif).toBeUndefined();
    expect(out!.data.includes(Buffer.from("SECRET-OWNER"))).toBe(false);
  });

  it("refuses non-images, disguised files and oversized uploads", async () => {
    expect(
      await processImageUpload(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>")),
    ).toBeNull();
    expect(await processImageUpload(Buffer.from("GIF89a not really"))).toBeNull();
    expect(await processImageUpload(new Uint8Array(0))).toBeNull();
    expect(await processImageUpload(new Uint8Array(5 * 1024 * 1024 + 1))).toBeNull();
  });
});

describe("sign-in rate limiter", () => {
  it("allows a burst, then blocks until the window resets", () => {
    const now = 1_000_000;
    const key = `t-${Math.random()}`;
    expect([1, 2, 3].map(() => allowRequest(key, 3, 1000, now))).toEqual([true, true, true]);
    expect(allowRequest(key, 3, 1000, now + 10)).toBe(false);
    expect(allowRequest(key, 3, 1000, now + 1001)).toBe(true);
  });
});
