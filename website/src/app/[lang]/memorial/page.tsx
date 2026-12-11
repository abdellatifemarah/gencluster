import type { Metadata } from "next";
import { DirectoryPage } from "@/components/Directory";
import { resolveLocale } from "@/i18n";

export async function generateMetadata({ params }: PageProps<"/[lang]/memorial">): Promise<Metadata> {
  const { t } = resolveLocale((await params).lang);
  return { title: t.directory.memorialTitle, description: t.directory.memorialLead };
}

export default async function Page({ params, searchParams }: PageProps<"/[lang]/memorial">) {
  const { locale, t } = resolveLocale((await params).lang);
  return <DirectoryPage locale={locale} t={t} category="memorial" raw={await searchParams} />;
}
