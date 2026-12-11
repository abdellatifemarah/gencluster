import type { Metadata } from "next";
import { resolveLocale } from "@/i18n";

export async function generateMetadata({ params }: PageProps<"/[lang]/about">): Promise<Metadata> {
  const { t } = resolveLocale((await params).lang);
  return { title: t.pages.aboutTitle };
}

export default async function Page({ params }: PageProps<"/[lang]/about">) {
  const { t } = resolveLocale((await params).lang);
  return (
    <div className="page page--narrow">
      <header className="page-head">
        <span className="eyebrow">{t.brand.tagline}</span>
        <h1 className="page-title">{t.pages.aboutTitle}</h1>
      </header>
      <div className="prose">
        {t.pages.about.map((paragraph, i) => (
          <p key={i}>{paragraph}</p>
        ))}
        <h2>{t.pages.accessibilityTitle}</h2>
        <p>{t.pages.accessibility}</p>
      </div>
    </div>
  );
}
