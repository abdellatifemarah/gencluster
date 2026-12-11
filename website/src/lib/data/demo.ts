import "server-only";
import catalog from "../../../content/demo-catalog.json";
import manifest from "../../../public/hero/manifest.json";
import type { Locale } from "@/i18n/config";
import { formatLifespan, toPartialDate } from "@/lib/dates";
import { assignStars } from "@/lib/star";
import type {
  HeroPerson,
  ProfileDetail,
  ProfileSummary,
  PublicRepository,
  RelationshipType,
  SearchParams,
} from "./types";

type CatalogProfile = (typeof catalog.profiles)[number];

const stars = assignStars(catalog.profiles.map((p) => p.id));

function pickText(p: CatalogProfile, locale: Locale) {
  const t = p.translations as Partial<Record<Locale, CatalogProfile["translations"]["uk"]>>;
  if (t[locale]) return { text: t[locale], textLocale: locale };
  return t.uk ? { text: t.uk, textLocale: "uk" as Locale } : { text: null, textLocale: null };
}

function toSummary(p: CatalogProfile, locale: Locale): ProfileSummary {
  const { text, textLocale } = pickText(p, locale);
  const name = text?.displayName ?? p.nameOriginal;
  return {
    id: p.id,
    slug: p.slug,
    category: p.category as ProfileSummary["category"],
    nameOriginal: p.nameOriginal,
    displayName: name,
    summary: text?.summary ?? null,
    cityLabel: text?.cityLabel ?? null,
    birth: toPartialDate(p.birth?.year, p.birth?.month, p.birth?.day),
    death: toPartialDate(p.death?.year, p.death?.month, p.death?.day),
    regionCode: p.regionCode,
    isDemo: true,
    star: stars.get(p.id)!,
    textLocale,
    portrait: { src: `/hero/${p.slug}.webp`, alt: artAlt(name, locale), artistic: true },
  };
}

const artAlt = (name: string, locale: Locale) =>
  locale === "en" ? `${name} — illustrative artwork for demonstration` : `${name} — демонстраційне художнє зображення`;

/** Same matching rules as public.search_profiles() in the database. */
export function searchCatalog(params: SearchParams, locale: Locale) {
  const q = params.q?.trim().toLocaleLowerCase("uk") ?? "";
  const items = catalog.profiles
    .filter((p) => !params.category || p.category === params.category)
    .filter((p) => {
      if (!q) return true;
      const names = [p.nameOriginal, ...Object.values(p.translations).map((t) => t.displayName)];
      return names.some((n) => n.toLocaleLowerCase("uk").includes(q));
    })
    .filter((p) => !params.region || p.regionCode === params.region)
    .filter((p) => {
      const b = p.birth?.year ?? null;
      const d = p.death?.year ?? null;
      if (params.yearFrom != null && !((d ?? b) != null && (d ?? b)! >= params.yearFrom)) return false;
      if (params.yearTo != null && !((b ?? d) != null && (b ?? d)! <= params.yearTo)) return false;
      return true;
    })
    .map((p) => toSummary(p, locale))
    .sort((a, b) => a.displayName.localeCompare(b.displayName, locale));
  return { items: items.slice(0, params.limit ?? 60), total: items.length };
}

export const demoRepository: PublicRepository = {
  async search(params, locale) {
    return searchCatalog(params, locale);
  },

  async getBySlug(slug, locale): Promise<ProfileDetail | null> {
    const p = catalog.profiles.find((x) => x.slug === slug);
    if (!p) return null;
    const { portrait, ...summary } = toSummary(p, locale);
    const { text } = pickText(p, locale);
    const relations = catalog.relationships
      .filter((r) => r.from === slug || r.to === slug)
      .map((r) => {
        const o = catalog.profiles.find((x) => x.slug === (r.from === slug ? r.to : r.from))!;
        return {
          type: r.type as RelationshipType,
          id: o.id,
          slug: o.slug,
          category: o.category as ProfileSummary["category"],
          displayName: pickText(o, locale).text?.displayName ?? o.nameOriginal,
        };
      })
      .sort((a, b) => a.slug.localeCompare(b.slug));
    return {
      ...summary,
      biography: text?.biography ?? null,
      sources: p.sources.map((s) => ({ title: s.title, url: s.url, type: s.type })),
      media: portrait ? [{ ...portrait, rights: catalog.media.rights, provenance: catalog.media.provenance }] : [],
      relations,
    };
  },
};

/**
 * Homepage hero people, in the fixed left-to-right order of the selector. The hero is
 * curated editorial content bound to pre-built particle assets, so it comes from the
 * catalog file in every mode; each entry links to its public profile page.
 */
export function getHeroPeople(locale: Locale): { people: HeroPerson[]; startIndex: number; count: number } {
  const people: HeroPerson[] = [];
  for (const asset of manifest.portraits) {
    const p = catalog.profiles.find((x) => x.slug === asset.slug);
    if (!p) continue;
    const s = toSummary(p, locale);
    const quote = "heroQuote" in p && p.heroQuote ? p.heroQuote : null;
    people.push({
      slug: p.slug,
      hasProfile: true,
      displayName: s.displayName,
      label: p.heroLabel[locale] ?? p.heroLabel.uk,
      years: formatLifespan(s.birth, s.death),
      summary: s.summary ?? "",
      quote: quote
        ? {
            text: quote.text[locale] ?? quote.text.uk,
            attribution: quote.attribution[locale] ?? quote.attribution.uk,
            lang: quote.text[locale] ? locale : "uk",
          }
        : null,
      thumb: asset.thumb,
      image: asset.image,
      bin: asset.bin,
      stage: asset.stage,
    });
  }
  const start = people.findIndex((p) => p.slug === catalog.heroStartSlug);
  return { people, startIndex: Math.max(0, start), count: manifest.count };
}
