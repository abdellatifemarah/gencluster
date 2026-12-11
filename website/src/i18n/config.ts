/** The site is Ukrainian. The locale segment stays in URLs so another language can be added later. */
export const locales = ["uk"] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = "uk";
export const LOCALE_COOKIE = "gc_locale";

export const isLocale = (value: string | undefined | null): value is Locale => value === "uk";

/** Label shown in the header. */
export const localeLabel: Record<Locale, string> = { uk: "UA" };

/** Prefixes a site path with the locale: href("uk", "/heritage") -> "/uk/heritage". */
export function href(locale: Locale, path = "/"): string {
  const clean = path === "/" ? "" : path.startsWith("/") ? path : `/${path}`;
  return `/${locale}${clean}`;
}

/** Swaps the locale segment of a pathname, keeping the rest. */
export function switchLocalePath(pathname: string, to: Locale): string {
  const parts = pathname.split("/");
  if (isLocale(parts[1])) {
    parts[1] = to;
    return parts.join("/") || `/${to}`;
  }
  return `/${to}${pathname === "/" ? "" : pathname}`;
}
