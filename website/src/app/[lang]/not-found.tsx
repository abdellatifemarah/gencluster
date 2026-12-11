import Link from "next/link";
import { lang } from "next/root-params";
import { getDictionary } from "@/i18n";
import { defaultLocale, href, isLocale } from "@/i18n/config";

export default async function NotFound() {
  const value = await lang();
  const locale = isLocale(value) ? value : defaultLocale;
  const t = getDictionary(locale);
  return (
    <div className="page page--narrow">
      <div className="empty">
        <h1 className="page-title">{t.errors.notFoundTitle}</h1>
        <p>{t.errors.notFound}</p>
        <Link className="btn btn--gold" href={href(locale)}>
          {t.errors.home}
        </Link>
      </div>
    </div>
  );
}
