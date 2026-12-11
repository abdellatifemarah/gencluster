/**
 * Backend configuration. Without both public Supabase values the site runs in an
 * explicit read-only demo mode: public pages read the bundled demo catalog and every
 * write path reports "backend not configured" instead of pretending to work.
 */
export const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

export const isBackendConfigured = (): boolean => supabaseUrl !== "" && supabaseAnonKey !== "";
export const isDemoMode = (): boolean => !isBackendConfigured();

/** Public contact address for takedown and correction requests; empty until the owner sets it. */
export const contactEmail = process.env.NEXT_PUBLIC_CONTACT_EMAIL ?? "";

/** Canonical site origin used in sign-in links. Falls back to the request origin. */
export const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "";
