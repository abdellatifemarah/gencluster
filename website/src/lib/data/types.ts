import type { Locale } from "@/i18n/config";
import type { PartialDate } from "@/lib/dates";
import type { StarPoint } from "@/lib/star";

export type Category = "heritage" | "memorial";
export type RelationshipType = "family" | "friend" | "partner" | "colleague" | "other";
export const RELATIONSHIP_TYPES: RelationshipType[] = ["family", "friend", "partner", "colleague", "other"];

export type Portrait = { src: string; alt: string; artistic: boolean };

/** What a directory card needs. Only approved, published data ever reaches this type. */
export type ProfileSummary = {
  id: string;
  slug: string;
  category: Category;
  nameOriginal: string;
  displayName: string;
  summary: string | null;
  cityLabel: string | null;
  birth: PartialDate;
  death: PartialDate;
  regionCode: string | null;
  isDemo: boolean;
  star: StarPoint;
  /** Language of the text actually shown; differs from the page locale on fallback. */
  textLocale: Locale | null;
  portrait: Portrait | null;
};

export type ProfileSource = { title: string; url: string | null; type: string };
export type ProfileMedia = Portrait & { rights: string; provenance: string | null };
export type ProfileRelation = {
  type: RelationshipType;
  id: string;
  slug: string;
  category: Category;
  displayName: string;
};

export type ProfileDetail = Omit<ProfileSummary, "portrait"> & {
  biography: string | null;
  sources: ProfileSource[];
  media: ProfileMedia[];
  relations: ProfileRelation[];
};

export type SearchParams = {
  category?: Category | null;
  q?: string | null;
  region?: string | null;
  yearFrom?: number | null;
  yearTo?: number | null;
  limit?: number;
};

export type SearchResult = { items: ProfileSummary[]; total: number };

export interface PublicRepository {
  search(params: SearchParams, locale: Locale): Promise<SearchResult>;
  getBySlug(slug: string, locale: Locale): Promise<ProfileDetail | null>;
}

/** Homepage hero entry: curated demo content tied to a pre-built particle asset. */
export type HeroPerson = {
  slug: string;
  /** False when no published profile exists for this person (the name is then not a link). */
  hasProfile: boolean;
  displayName: string;
  label: string;
  years: string;
  summary: string;
  quote: { text: string; attribution: string; lang: string } | null;
  thumb: string;
  image: string;
  bin: string;
  /** Size and placement of the fallback image in stage units (sphere radius = 1). */
  stage: { width: number; height: number; offsetX: number; offsetY: number };
};
