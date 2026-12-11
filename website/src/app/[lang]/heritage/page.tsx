import type { Metadata } from "next";
import { DirectoryPage } from "@/components/Directory";
import { resolveLocale } from "@/i18n";

export async function generateMetadata({ params }: PageProps<"/[lang]/heritage">): Promise<Metadata> {
  const { t } = resolveLocale((await params).lang);
  return { title: t.directory.heritageTitle, description: t.directory.heritageLead };
}

export default async function Page({ params, searchParams }: PageProps<"/[lang]/heritage">) {
  const { locale, t } = resolveLocale((await params).lang);
  return <DirectoryPage locale={locale} t={t} category="heritage" raw={await searchParams} />;
}
