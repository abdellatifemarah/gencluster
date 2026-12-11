import type { Metadata } from "next";
import { resolveLocale } from "@/i18n";

export async function generateMetadata({ params }: PageProps<"/[lang]/privacy">): Promise<Metadata> {
  const { t } = resolveLocale((await params).lang);
  return { title: t.pages.privacyTitle };
}

export default async function Page({ params }: PageProps<"/[lang]/privacy">) {
  const { t } = resolveLocale((await params).lang);
  return (
    <div className="page page--narrow">
      <header className="page-head">
        <span className="eyebrow">{t.brand.tagline}</span>
        <h1 className="page-title">{t.pages.privacyTitle}</h1>
      </header>
      <div className="prose" data-testid="legal-text">
        <p className="meta">{t.pages.legalEffective}</p>
        {t.pages.privacy.map((section) => (
          <section key={section.heading} aria-label={section.heading}>
            <h2>{section.heading}</h2>
            {section.paragraphs.map((paragraph, i) => (
              <p key={i}>{paragraph}</p>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
