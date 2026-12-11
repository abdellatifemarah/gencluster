import type { Metadata } from "next";
import Link from "next/link";
import { resolveLocale } from "@/i18n";
import { href } from "@/i18n/config";
import { contactEmail } from "@/lib/env";

export async function generateMetadata({ params }: PageProps<"/[lang]/contact">): Promise<Metadata> {
  const { t } = resolveLocale((await params).lang);
  return { title: t.pages.contactTitle };
}

export default async function ContactPage({ params }: PageProps<"/[lang]/contact">) {
  const { locale, t } = resolveLocale((await params).lang);
  return (
    <div className="page page--narrow">
      <header className="page-head">
        <span className="eyebrow">{t.brand.tagline}</span>
        <h1 className="page-title">{t.pages.contactTitle}</h1>
      </header>
      <div className="prose">
        {t.pages.contact.map((paragraph, i) => (
          <p key={i}>{paragraph}</p>
        ))}
        {contactEmail ? (
          <p>
            <a href={`mailto:${contactEmail}`}>{contactEmail}</a>
          </p>
        ) : (
          <p className="notice" data-testid="contact-missing">
            {t.pages.contactEmailMissing}
          </p>
        )}
        <p>
          <Link className="btn" href={href(locale, "/submit?kind=correction")}>
            {t.profile.correction}
          </Link>
        </p>
      </div>
    </div>
  );
}
