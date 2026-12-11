import Link from "next/link";
import type { Dictionary } from "@/i18n";
import { href, type Locale } from "@/i18n/config";
import { isModeratorRole, type SessionUser } from "@/lib/supabase/server";
import { HeaderNav, type NavLabels } from "./HeaderNav";
import { Logo } from "./Logo";

export function SiteHeader({
  locale,
  t,
  user,
  family = false,
}: {
  locale: Locale;
  t: Dictionary;
  user: SessionUser | null;
  family?: boolean;
}) {
  const items = [
    { path: "/", label: t.nav.home },
    { path: "/memory", label: t.nav.memory },
    { path: "/submit", label: t.nav.submit },
    { path: "/about", label: t.nav.about },
  ];
  if (user && family) items.push({ path: "/family", label: t.family.nav });
  if (user && isModeratorRole(user.role)) items.push({ path: "/admin", label: t.nav.admin });
  const labels: NavLabels = {
    main: t.nav.main,
    menu: t.nav.menu,
    language: t.nav.language,
    items,
    account: user ? { path: "/account", label: t.nav.account } : { path: "/sign-in", label: t.nav.signIn },
  };
  return (
    <header className="site-header">
      <Link className="brand" href={href(locale)}>
        <Logo />
        <span>
          <span className="brand-name">GENCLUSTER</span>
          <span className="brand-country">UKRAINE</span>
        </span>
      </Link>
      <span className="brand-tagline">{t.brand.tagline}</span>
      <HeaderNav locale={locale} labels={labels} />
    </header>
  );
}

export function SiteFooter({ locale, t }: { locale: Locale; t: Dictionary }) {
  return (
    <footer className="site-footer">
      <span>GENCLUSTER | Ukraine · {t.footer.note}</span>
      <ul>
        <li>
          <Link href={href(locale, "/about")}>{t.nav.about}</Link>
        </li>
        <li>
          <Link href={href(locale, "/privacy")}>{t.footer.privacy}</Link>
        </li>
        <li>
          <Link href={href(locale, "/terms")}>{t.footer.terms}</Link>
        </li>
        <li>
          <Link href={href(locale, "/contact")}>{t.footer.contact}</Link>
        </li>
      </ul>
    </footer>
  );
}
