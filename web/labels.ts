import type { AgentRole, EvidenceKind, Status } from "../shared/contracts.ts";
import { categoryLabelsByLanguage, formatDate, formatMoney, formatNumber, translate } from "../shared/language.ts";
import type { Language } from "../shared/language.ts";

const statusLabels: Record<Language, Record<Status, string>> = {
  sr: { inflow: "Priliv", needs_review: "U proveri", over_limit: "Limit prekoračen", approved: "U okviru", outside_grant: "Van granta" },
  en: { inflow: "Inflow", needs_review: "Needs review", over_limit: "Over limit", approved: "Within limits", outside_grant: "Outside grant" },
};
const evidenceLabels: Record<Language, Record<EvidenceKind, string>> = {
  sr: { bank: "Izvod", invoice: "Račun", agreement: "Ugovor", amendment: "Aneks" },
  en: { bank: "Bank statement", invoice: "Invoice", agreement: "Agreement", amendment: "Amendment" },
};
const agentLabels: Record<Language, Record<AgentRole, string>> = {
  sr: { bank: "Plaćanje", documents: "Račun i vrsta troška", agreement: "Ugovor i limit" },
  en: { bank: "Payment", documents: "Invoice and expense type", agreement: "Agreement and limit" },
};

export const percent = (part: number, total: number) => total > 0 ? Math.round(100 * part / total) : 0;
export function labelsFor(language: Language) {
  const t = (serbian: string, english?: string) => translate(language, serbian, english);
  return {
    t,
    number: (value: number) => formatNumber(language, value),
    money: (minor: number) => formatMoney(language, minor),
    formatDate: (iso: string) => formatDate(language, iso),
    milliseconds: (value: number) => formatNumber(language, value) + " ms",
    categoryLabels: categoryLabelsByLanguage[language],
    statusLabels: statusLabels[language],
    evidenceLabels: evidenceLabels[language],
    agentLabels: agentLabels[language],
    relativeTime(time: number) {
      const minutes = Math.max(0, Math.floor((Date.now() - time) / 60_000));
      if (!minutes) return t("upravo", "just now");
      if (minutes < 60) return t(`pre ${minutes} min`, `${minutes} min ago`);
      const hours = Math.floor(minutes / 60);
      if (minutes < 1440) return t(`pre ${hours} h`, `${hours} h ago`);
      return formatDate(language, new Date(time).toISOString());
    },
  };
}

export const caseLink = (id: string) => `#troskovi/${encodeURIComponent(id)}`;
