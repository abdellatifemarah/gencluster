import { notFound } from "next/navigation";
import { isLocale, type Locale } from "./config";
import en from "./en";
import uk, { type Dictionary } from "./uk";

const dictionaries: Record<Locale, Dictionary> = { uk, en };

export function getDictionary(locale: Locale): Dictionary {
  return dictionaries[locale];
}

/** Validates the `[lang]` route segment and returns the locale with its dictionary. */
export function resolveLocale(lang: string): { locale: Locale; t: Dictionary } {
  if (!isLocale(lang)) notFound();
  return { locale: lang, t: dictionaries[lang] };
}

export type ErrorCode = keyof Dictionary["errors"];

export function errorMessage(t: Dictionary, code: string | undefined | null): string {
  if (!code) return t.errors.generic;
  const value = (t.errors as Record<string, string>)[code];
  return value ?? t.errors.generic;
}

export type { Dictionary, Locale };
