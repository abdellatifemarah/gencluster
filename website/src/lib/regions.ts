import type { Locale } from "@/i18n/config";

/** ISO 3166-2:UA subdivisions. Codes are stored; names are display only. */
export const REGIONS: { code: string; uk: string }[] = [
  { code: "UA-43", uk: "Автономна Республіка Крим" },
  { code: "UA-05", uk: "Вінницька область" },
  { code: "UA-07", uk: "Волинська область" },
  { code: "UA-12", uk: "Дніпропетровська область" },
  { code: "UA-14", uk: "Донецька область" },
  { code: "UA-18", uk: "Житомирська область" },
  { code: "UA-21", uk: "Закарпатська область" },
  { code: "UA-23", uk: "Запорізька область" },
  { code: "UA-26", uk: "Івано-Франківська область" },
  { code: "UA-30", uk: "Київ" },
  { code: "UA-32", uk: "Київська область" },
  { code: "UA-35", uk: "Кіровоградська область" },
  { code: "UA-09", uk: "Луганська область" },
  { code: "UA-46", uk: "Львівська область" },
  { code: "UA-48", uk: "Миколаївська область" },
  { code: "UA-51", uk: "Одеська область" },
  { code: "UA-53", uk: "Полтавська область" },
  { code: "UA-56", uk: "Рівненська область" },
  { code: "UA-40", uk: "Севастополь" },
  { code: "UA-59", uk: "Сумська область" },
  { code: "UA-61", uk: "Тернопільська область" },
  { code: "UA-63", uk: "Харківська область" },
  { code: "UA-65", uk: "Херсонська область" },
  { code: "UA-68", uk: "Хмельницька область" },
  { code: "UA-71", uk: "Черкаська область" },
  { code: "UA-77", uk: "Чернівецька область" },
  { code: "UA-74", uk: "Чернігівська область" },
];

const byCode = new Map(REGIONS.map((r) => [r.code, r]));

export const isRegionCode = (code: string): boolean => byCode.has(code);

export function regionName(code: string | null, locale: Locale): string | null {
  if (!code) return null;
  return byCode.get(code)?.[locale] ?? null;
}
