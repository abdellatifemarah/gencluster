"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { href, localeLabel, locales, switchLocalePath, type Locale } from "@/i18n/config";

export type NavLabels = {
  main: string;
  menu: string;
  language: string;
  items: { path: string; label: string }[];
  account: { path: string; label: string };
};

function LocaleLinks({ locale, label }: { locale: Locale; label: string }) {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  return (
    <div className="lang-switch" role="group" aria-label={label}>
      {locales.map((l) => (
        <Link
          key={l}
          href={switchLocalePath(pathname, l) + (search ? `?${search}` : "")}
          hrefLang={l}
          lang={l}
          aria-current={l === locale ? "true" : undefined}
          data-testid={`lang-${l}`}
        >
          {localeLabel[l]}
        </Link>
      ))}
    </div>
  );
}

export function HeaderNav({ locale, labels }: { locale: Locale; labels: NavLabels }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [lastPath, setLastPath] = useState(pathname);
  // Close the mobile menu after navigating.
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const isCurrent = (path: string) => {
    const target = href(locale, path);
    return path === "/" ? pathname === target : pathname === target || pathname.startsWith(`${target}/`);
  };

  return (
    <>
      <button
        type="button"
        className="menu-toggle"
        aria-expanded={open}
        aria-controls="site-nav"
        aria-label={labels.menu}
        onClick={() => setOpen((v) => !v)}
      >
        <svg width="18" height="14" viewBox="0 0 18 14" fill="none" aria-hidden="true">
          <path d={open ? "M2 1l14 12M16 1L2 13" : "M0 1h18M0 7h18M0 13h18"} stroke="currentColor" strokeWidth="1.4" />
        </svg>
      </button>
      <nav id="site-nav" className="site-nav" aria-label={labels.main} data-open={open}>
        <ul>
          {labels.items.map((item) => (
            <li key={item.path}>
              <Link
                className="nav-link"
                href={href(locale, item.path)}
                aria-current={isCurrent(item.path) ? "page" : undefined}
              >
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
        <Suspense
          fallback={
            <div className="lang-switch" role="group" aria-label={labels.language}>
              {locales.map((l) => (
                <Link key={l} href={href(l)} aria-current={l === locale ? "true" : undefined}>
                  {localeLabel[l]}
                </Link>
              ))}
            </div>
          }
        >
          <LocaleLinks locale={locale} label={labels.language} />
        </Suspense>
        <Link className="account-link" href={href(locale, labels.account.path)}>
          <svg viewBox="0 0 30 30" fill="none" aria-hidden="true">
            <circle cx="15" cy="15" r="14" stroke="currentColor" strokeWidth="1" />
            <circle cx="15" cy="12" r="3.6" stroke="currentColor" strokeWidth="1" />
            <path
              d="M8.5 22c1.2-3 3.6-4.4 6.5-4.4s5.3 1.4 6.5 4.4"
              stroke="currentColor"
              strokeWidth="1"
              strokeLinecap="round"
            />
          </svg>
          {labels.account.label}
        </Link>
      </nav>
    </>
  );
}
