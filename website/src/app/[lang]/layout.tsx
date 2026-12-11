import type { Metadata, Viewport } from "next";
import { getFeatures } from "@/lib/features";
import { SiteFooter, SiteHeader } from "@/components/SiteChrome";
import { resolveLocale } from "@/i18n";
import { isDemoMode } from "@/lib/env";
import { getSessionUser } from "@/lib/supabase/server";
// Fonts are self-hosted from npm packages (SIL Open Font License); no request to Google at build or run time.
import "@fontsource-variable/manrope/index.css";
import "@fontsource/cormorant-garamond/400-italic.css";
import "../globals.css";

export async function generateMetadata({ params }: LayoutProps<"/[lang]">): Promise<Metadata> {
  const { t } = resolveLocale((await params).lang);
  return {
    title: { default: t.meta.title, template: "%s · GENCLUSTER" },
    description: t.meta.description,
    // Nothing here is cleared for indexing until the owner launches.
    robots: isDemoMode() ? { index: false, follow: false } : undefined,
  };
}

export const viewport: Viewport = { themeColor: "#070a12", width: "device-width", initialScale: 1 };

export default async function RootLayout({ children, params }: LayoutProps<"/[lang]">) {
  const { locale, t } = resolveLocale((await params).lang);
  const user = await getSessionUser();
  const family = user ? (await getFeatures()).familySpaces : false;
  return (
    <html lang={locale}>
      <body data-demo={isDemoMode() ? "" : undefined}>
        <a className="skip-link" href="#main">
          {t.nav.skip}
        </a>
        {isDemoMode() && (
          <p className="demo-banner" data-testid="demo-banner">
            {t.demo.banner}
          </p>
        )}
        <SiteHeader locale={locale} t={t} user={user} family={family} />
        <main id="main">{children}</main>
        <SiteFooter locale={locale} t={t} />
      </body>
    </html>
  );
}
