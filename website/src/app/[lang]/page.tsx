import Link from "next/link";
import { PersonCard } from "@/components/Directory";
import { Hero } from "@/components/hero/Hero";
import { StarGlyph } from "@/components/Logo";
import { Waves } from "@/components/Waves";
import { resolveLocale } from "@/i18n";
import { href } from "@/i18n/config";
import { getRepository } from "@/lib/data";
import { getHeroPeople } from "@/lib/data/demo";
import "./home.css";

export default async function HomePage({ params }: PageProps<"/[lang]">) {
  const { locale, t } = resolveLocale((await params).lang);
  const hero = getHeroPeople(locale);
  const { items: heritage } = await getRepository().search({ category: "heritage", limit: 300 }, locale);
  const items = heritage.slice(0, 6);
  // The hero is curated content; with a live database a name links only if that profile is published.
  const published = new Set(heritage.map((p) => p.slug));
  const people = hero.people.map((p) => ({ ...p, hasProfile: published.has(p.slug) }));

  return (
    <>
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-bg" aria-hidden="true" />
        <Waves />
        <div className="hero-stage">
          <div className="hero-copy">
            <h1 id="hero-title" className="hero-title">
              {t.home.headline.map((line, i) => (
                <span key={i} className={i === t.home.headline.length - 1 ? "hero-title-gold" : undefined}>
                  {line}{" "}
                </span>
              ))}
            </h1>
            <p className="hero-lead">{t.home.lead}</p>
            <div className="hero-cta">
              <Link className="btn btn--gold" href={href(locale, "/memory")}>
                {t.home.cta}
                <svg width="16" height="10" viewBox="0 0 16 10" fill="none" aria-hidden="true">
                  <path d="M0 5h14M10 1l4 4-4 4" stroke="currentColor" strokeWidth="1.2" />
                </svg>
              </Link>
              <Link className="btn" href={href(locale, "/about")}>
                <svg width="10" height="12" viewBox="0 0 10 12" fill="currentColor" aria-hidden="true">
                  <path d="M0 0l10 6-10 6z" />
                </svg>
                {t.home.about}
              </Link>
            </div>
          </div>

          <Hero
            people={people}
            startIndex={hero.startIndex}
            count={hero.count}
            profileBase={href(locale, "/people")}
            labels={{
              eyebrow: t.home.eyebrow,
              selector: t.home.selector,
              previous: t.home.previous,
              next: t.home.next,
              pause: t.home.pause,
              play: t.home.play,
              of: t.home.of,
              heroLabel: t.home.heroLabel,
              profileLink: t.home.profileLink,
              artwork: t.demo.artwork,
            }}
          />

          <nav className="hero-cards" aria-label={t.home.sectionTitle}>
            <Link className="hero-card" href={href(locale, "/heritage")}>
              <span className="hero-card-icon">
                <svg viewBox="0 0 26 14" fill="none" aria-hidden="true">
                  <path
                    d="M13 7c-2-3.4-4-5-6.5-5a5 5 0 0 0 0 10c2.5 0 4.5-1.6 6.500-5zm0 0c2 3.400 4 5 6.500 5a5 5 0 0 0 0-10c-2.5 0-4.5 1.6-6.500 5z"
                    stroke="currentColor"
                    strokeWidth="1.2"
                  />
                </svg>
              </span>
              <span>
                <span className="hero-card-title">{t.home.cardHeritageTitle}</span>
                <span className="hero-card-sub">{t.home.cardHeritageSub}</span>
              </span>
            </Link>
            <Link className="hero-card" href={href(locale, "/memorial")}>
              <span className="hero-card-icon">
                <StarGlyph />
              </span>
              <span>
                <span className="hero-card-title">{t.home.cardMemorialTitle}</span>
                <span className="hero-card-sub">{t.home.cardMemorialSub}</span>
              </span>
            </Link>
          </nav>

          <a className="hero-scroll" href="#explore">
            <span>{t.home.scroll}</span>
            <svg viewBox="0 0 20 44" fill="none" aria-hidden="true">
              <rect x="0.5" y="0.5" width="19" height="43" rx="9.5" stroke="currentColor" />
              <circle cx="10" cy="22" r="1.8" fill="currentColor" />
            </svg>
          </a>
        </div>
      </section>

      <section id="explore" className="page home-explore" aria-labelledby="explore-title">
        <header className="page-head">
          <span className="eyebrow">{t.brand.tagline}</span>
          <h2 id="explore-title" className="page-title">
            {t.home.sectionTitle}
          </h2>
        </header>
        <div className="home-columns">
          <div className="panel">
            <h3>{t.directory.heritageTitle}</h3>
            <p>{t.home.sectionHeritage}</p>
            <p>
              <Link className="btn btn--small" href={href(locale, "/heritage")}>
                {t.home.cardHeritageTitle} {t.home.cardHeritageSub}
              </Link>
            </p>
          </div>
          <div className="panel">
            <h3>{t.directory.memorialTitle}</h3>
            <p>{t.home.sectionMemorial}</p>
            <p>
              <Link className="btn btn--small" href={href(locale, "/memorial")}>
                {t.directory.memorialTitle}
              </Link>
            </p>
          </div>
          <div className="panel">
            <h3>{t.profile.star}</h3>
            <p>{t.home.sectionStar}</p>
            <p>
              <Link className="btn btn--small" href={href(locale, "/memory")}>
                {t.nav.memory}
              </Link>
            </p>
          </div>
        </div>
        <ul className="card-grid">
          {items.map((p) => (
            <li key={p.id}>
              <PersonCard person={p} locale={locale} t={t} headingLevel={3} />
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
