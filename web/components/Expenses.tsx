import { ChevronRight, Plus, Search } from "lucide-react";
import { useState } from "react";
import type { Snapshot } from "../../shared/contracts.ts";
import { caseLink } from "../labels.ts";
import { useLanguage } from "../language.tsx";
import { PageTitle, StatusBadge } from "./UI.tsx";

export const expenseFilters = [
  { id: "svi", label: ["Svi troškovi", "All expenses"] },
  { id: "usklađeni", label: ["Usklađeni", "Within limits"] },
  { id: "odstupanja", label: ["Odstupanja", "Exceptions"] },
  { id: "provera", label: ["U proveri", "Needs review"] },
] as const;
export type ExpenseFilter = (typeof expenseFilters)[number]["id"];

export function Expenses({ snapshot, filter, onImport, disabled }: {
  snapshot: Snapshot; filter: ExpenseFilter; onImport: () => void; disabled: boolean;
}) {
  const { t, language, categoryLabels, formatDate, money } = useLanguage();
  const [search, setSearch] = useState("");
  const searchLocale = language === "en" ? "en" : "sr-Latn";
  const needle = search.trim().toLocaleLowerCase(searchLocale);
  const expenses = snapshot.cases.filter(item => {
    if (item.transaction.direction !== "outflow") return false;
    const { status, category } = item.assessment;
    if (filter === "usklađeni" && status !== "approved") return false;
    if (filter === "odstupanja" && status !== "over_limit" && status !== "outside_grant") return false;
    if (filter === "provera" && status !== "needs_review") return false;
    return `${t(item.title, item.titleEn)} ${item.transaction.party} ${item.transaction.id} ${category ? categoryLabels[category] : ""}`
      .toLocaleLowerCase(searchLocale).includes(needle);
  }).reverse();

  return (
    <>
      <PageTitle title={t("Troškovi", "Expenses")} description={t("Pregledajte transakcije i rezultate provere.", "Browse transactions and review results.")}
        action={<button type="button" className="button primary" disabled={disabled} onClick={onImport}><Plus size={16} /> {t("Uvezi izvod", "Import statement")}</button>} />
      <div className="list-toolbar">
        <nav className="tab-strip" aria-label={t("Filter troškova", "Expense filters")}>
          {expenseFilters.map(item => (
            <a key={item.id} href={item.id === "svi" ? "#troskovi" : `#troskovi/${item.id}`}
              aria-current={item.id === filter ? "page" : undefined}>{t(item.label[0], item.label[1])}</a>
          ))}
        </nav>
        <label className="search-field"><Search size={17} /><input type="search"
          aria-label={t("Pretraži troškove", "Search expenses")} placeholder={t("Pretraži troškove", "Search expenses")}
          value={search} onChange={event => setSearch(event.currentTarget.value)} /></label>
      </div>
      <section className="surface table-wrap">
        {expenses.length ? (
          <table>
            <thead><tr><th>{t("Trošak", "Expense")}</th><th>{t("Datum", "Date")}</th><th>{t("Kategorija", "Category")}</th>
              <th className="numeric">{t("Iznos", "Amount")}</th><th>Status</th><th><span className="sr-only">{t("Detalji", "Details")}</span></th></tr></thead>
            <tbody>
              {expenses.map(item => (
                <tr key={item.transaction.id}>
                  <td><a className="row-link" href={caseLink(item.transaction.id)}>{t(item.title, item.titleEn)}</a><small>{item.transaction.id} · {item.transaction.party}</small></td>
                  <td className="nowrap">{formatDate(item.transaction.date)}</td>
                  <td>{item.assessment.category ? categoryLabels[item.assessment.category] : "—"}</td>
                  <td className="numeric nowrap">{money(item.transaction.amountMinor)}</td>
                  <td><StatusBadge status={item.assessment.status} /></td>
                  <td><a className="icon-button" href={caseLink(item.transaction.id)}
                    aria-label={t(`Otvori ${item.title}`, `Open ${item.titleEn ?? item.title}`)}><ChevronRight size={18} /></a></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="empty-inline">{t("Nema troškova za izabrani prikaz.", "No expenses match this view.")}</p>}
      </section>
    </>
  );
}
