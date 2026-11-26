import { categoryLabels } from "./contracts.ts";
import type { Category } from "./contracts.ts";

export type Language = "sr" | "en";
export type LocalizedText = readonly [serbian: string, english: string];

export function readLanguage(value: unknown): Language {
  return value === "en" ? "en" : "sr";
}

export function translate(language: Language, serbian: string, english?: string): string {
  return language === "en" ? english ?? serbian : serbian;
}

export const categoryLabelsByLanguage: Record<Language, Record<Category, string>> = {
  sr: categoryLabels,
  en: { equipment: "Equipment", services: "Services", representation: "Hospitality", travel: "Travel", other: "Other" },
};

const numberFormats = {
  sr: new Intl.NumberFormat("sr-Latn-RS", { useGrouping: true, maximumFractionDigits: 2 }),
  en: new Intl.NumberFormat("en-GB", { useGrouping: true, maximumFractionDigits: 2 }),
};

const englishDate = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
});

export function formatNumber(language: Language, value: number) {
  return numberFormats[language].format(value);
}

export function formatMoney(language: Language, minor: number) {
  return formatNumber(language, minor / 100) + " RSD";
}

export function formatDate(language: Language, iso: string) {
  const date = iso.slice(0, 10);
  if (language === "en") return englishDate.format(new Date(date + "T00:00:00Z"));
  const [year, month, day] = date.split("-");
  return day + "." + month + "." + year + ".";
}

export class LocalizedError extends Error {
  constructor(readonly text: LocalizedText) {
    super(text[0]);
  }
}
