import "server-only";
import type { Locale } from "@/i18n/config";
import type { DatePrecision, PartialDate } from "@/lib/dates";
import { supabaseUrl } from "@/lib/env";
import { getSupabase } from "@/lib/supabase/server";
import type { ProfileDetail, ProfileSummary, PublicRepository, RelationshipType } from "./types";

type Row = Record<string, unknown>;

const date = (r: Row, prefix: "birth" | "death"): PartialDate => ({
  precision: (r[`${prefix}_precision`] as DatePrecision) ?? "unknown",
  year: (r[`${prefix}_year`] as number | null) ?? null,
  month: (r[`${prefix}_month`] as number | null) ?? null,
  day: (r[`${prefix}_day`] as number | null) ?? null,
});

/** Bundled demo art is stored as a site path; everything else lives in the public bucket. */
export function mediaUrl(key: string): string {
  if (key.startsWith("/")) return key;
  const path = key.split("/").map(encodeURIComponent).join("/");
  return `${supabaseUrl}/storage/v1/object/public/public-media/${path}`;
}

function base(r: Row) {
  return {
    id: r.id as string,
    slug: r.slug as string,
    category: r.category as ProfileSummary["category"],
    nameOriginal: r.name_original as string,
    birth: date(r, "birth"),
    death: date(r, "death"),
    regionCode: (r.region_code as string | null) ?? null,
    isDemo: Boolean(r.is_demo),
    star: { x: r.star_x as number, y: r.star_y as number, z: r.star_z as number },
  };
}

export const supabaseRepository: PublicRepository = {
  async search(params, locale: Locale) {
    const supabase = await getSupabase();
    if (!supabase) return { items: [], total: 0 };
    const { data, error } = await supabase.rpc("search_profiles", {
      p_category: params.category ?? null,
      p_q: params.q ?? null,
      p_region: params.region ?? null,
      p_year_from: params.yearFrom ?? null,
      p_year_to: params.yearTo ?? null,
      p_locale: locale,
      p_limit: params.limit ?? 60,
      p_offset: 0,
    });
    if (error) throw new Error(`search_profiles failed: ${error.code}`);
    const rows = (data ?? []) as Row[];
    const items: ProfileSummary[] = rows.map((r) => ({
      ...base(r),
      displayName: r.display_name as string,
      summary: (r.summary as string | null) ?? null,
      cityLabel: (r.city_label as string | null) ?? null,
      textLocale: (r.translation_locale as Locale | null) ?? null,
      portrait: r.portrait_key
        ? {
            src: mediaUrl(r.portrait_key as string),
            alt: (r.portrait_alt as string) ?? (r.display_name as string),
            artistic: Boolean(r.portrait_artistic),
          }
        : null,
    }));
    return { items, total: rows.length ? Number(rows[0].total) : 0 };
  },

  async getBySlug(slug, locale): Promise<ProfileDetail | null> {
    const supabase = await getSupabase();
    if (!supabase) return null;
    const { data, error } = await supabase.rpc("get_profile", { p_slug: slug, p_locale: locale });
    if (error) throw new Error(`get_profile failed: ${error.code}`);
    if (!data) return null;
    const r = data as Row;
    const t = (r.translation as Row | null) ?? null;
    return {
      ...base(r),
      displayName: (t?.display_name as string) ?? (r.name_original as string),
      summary: (t?.summary as string | null) ?? null,
      cityLabel: (t?.city_label as string | null) ?? null,
      biography: (t?.biography as string | null) ?? null,
      textLocale: (t?.locale as Locale | null) ?? null,
      sources: ((r.sources as Row[]) ?? []).map((s) => ({
        title: s.title as string,
        url: (s.url as string | null) ?? null,
        type: s.type as string,
      })),
      media: ((r.media as Row[]) ?? []).map((m) => ({
        src: mediaUrl(m.key as string),
        alt: m.alt as string,
        artistic: Boolean(m.artistic),
        rights: m.rights as string,
        provenance: (m.provenance as string | null) ?? null,
      })),
      relations: ((r.relations as Row[]) ?? []).map((x) => ({
        type: x.type as RelationshipType,
        id: x.id as string,
        slug: x.slug as string,
        category: x.category as ProfileSummary["category"],
        displayName: x.display_name as string,
      })),
    };
  },
};
