import { ArrowLeft, ArrowRight, ChevronRight, Download, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { categories } from "../../shared/contracts.ts";
import type { CaseView, Snapshot } from "../../shared/contracts.ts";
import { projectApi } from "../api.ts";
import { caseLink, percent } from "../labels.ts";
import { useLanguage } from "../language.tsx";
import { PageTitle, ProjectIcon } from "./UI.tsx";

type DraftEntry = { id: string; revision: string };

function Preview({ snapshot, chosen, generated }: { snapshot: Snapshot; chosen: CaseView[]; generated: boolean }) {
  const { t, language, money, categoryLabels } = useLanguage();
  const total = chosen.reduce((sum, item) => sum + item.transaction.amountMinor, 0);
  const totals = categories.map(category => ({
    category, amount: chosen.filter(item => item.assessment.category === category).reduce((sum, item) => sum + item.transaction.amountMinor, 0),
  })).filter(item => item.amount > 0);
  return (
    <section className="surface report-preview">
      <h2>{t("Nacrt izveštaja", "Draft report")}</h2>
      <div className="surface report-sheet">
        <header>
          <ProjectIcon />
          <div><strong>{t(snapshot.grant.title, snapshot.grant.titleEn)}</strong><p>{t("Izveštaj o utrošku sredstava", "Grant expenditure report")}</p></div>
          <span className="doc-label bank">{t("Nacrt", "Draft")}</span>
        </header>
        {totals.length ? (
          <table>
            <thead><tr><th>{t("Kategorija", "Category")}</th><th className="numeric">{t("Iznos", "Amount")}</th>
              <th className="numeric">{t("% od granta", "% of grant")}</th></tr></thead>
            <tbody>{totals.map(({ category, amount }) => (
              <tr key={category}><td>{categoryLabels[category]}</td><td className="numeric">{money(amount)}</td>
                <td className="numeric">{percent(amount, snapshot.grant.budgetMinor)}%</td></tr>
            ))}</tbody>
            <tfoot><tr><th>{t("Ukupno", "Total")}</th><th className="numeric">{money(total)}</th>
              <th className="numeric">{percent(total, snapshot.grant.budgetMinor)}%</th></tr></tfoot>
          </table>
        ) : <p className="empty-inline">{t("Izaberi troškove za nacrt.", "Select expenses for the draft.")}</p>}
        {generated && <div className="page-actions export-actions">
          <a className="button secondary compact" href={projectApi(snapshot.projectId).report("csv")}>CSV</a>
          <a className="button primary" href={projectApi(snapshot.projectId).report("pdf", language)}>
            <Download size={17} /> {t("Preuzmi PDF", "Download PDF")}
          </a>
        </div>}
      </div>
    </section>
  );
}

export function Reports({ snapshot, busy, onCommit }: {
  snapshot: Snapshot; busy: boolean; onCommit: (entries: DraftEntry[]) => Promise<boolean>;
}) {
  const { t, money } = useLanguage();
  const steps = [t("Odabir troškova", "Select expenses"), t("Pregled i dopuna", "Review and adjust"), t("Generisanje", "Generate")];
  const [step, setStep] = useState(0);
  const [expanded, setExpanded] = useState<"approved" | "exceptions" | null>(null);
  const [selected, setSelected] = useState(() => new Set(snapshot.cases.filter(item => item.confirmed).map(item => item.transaction.id)));
  const eligible = snapshot.cases.filter(item => item.assessment.status === "approved");
  const exceptions = snapshot.cases.filter(item => ["over_limit", "outside_grant"].includes(item.assessment.status) && !item.excluded);
  const chosen = eligible.filter(item => selected.has(item.transaction.id));

  function toggle(id: string) {
    setSelected(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <>
      <PageTitle title={t("Izveštaji", "Reports")} description={t(
        "Pripremite i preuzmite izveštaj za donatora.", "Prepare and download a donor report.",
      )} />
      <div className="reports-grid">
        <section className="surface report-work">
          <nav aria-label={t("Koraci izveštaja", "Report steps")} className="report-steps">
            {steps.map((label, index) => <button key={index} type="button" aria-current={step === index ? "step" : undefined}
              disabled={busy || index > step} onClick={() => setStep(index)}><span>{index + 1}</span>{label}</button>)}
          </nav>
          <div className="report-step-content">
            <h2>{steps[step]}</h2>
            {step === 0 && (
              <>
                <p>{t("Izaberite koji se troškovi uključuju u nacrt izveštaja.", "Choose which expenses to include in the draft report.")}</p>
                <div className="report-groups">
                  <div className="group-line">
                    <input type="checkbox" aria-label={t("Izaberi sve usklađene troškove", "Select all eligible expenses")} checked={eligible.length > 0 && chosen.length === eligible.length}
                      disabled={!eligible.length} onChange={event => setSelected(new Set(event.currentTarget.checked ? eligible.map(item => item.transaction.id) : []))} />
                    <button type="button" onClick={() => setExpanded(expanded === "approved" ? null : "approved")} aria-expanded={expanded === "approved"}>
                      <span><strong>{eligible.length}</strong> {t("usklađenih troškova", eligible.length === 1 ? "eligible expense" : "eligible expenses")}</span><ChevronRight size={17} /></button>
                  </div>
                  {expanded === "approved" && <ul className="report-items">{eligible.map(item => (
                    <li key={item.transaction.id}>
                      <label><input type="checkbox" checked={selected.has(item.transaction.id)} onChange={() => toggle(item.transaction.id)} />{t(item.title, item.titleEn)}</label>
                      <small>{money(item.transaction.amountMinor)}</small>
                    </li>
                  ))}</ul>}
                  <div className="group-line exception-group">
                    <TriangleAlert size={17} />
                    <button type="button" onClick={() => setExpanded(expanded === "exceptions" ? null : "exceptions")} aria-expanded={expanded === "exceptions"}>
                      <span><strong>{exceptions.length}</strong> {t("odstupanja za pregled", exceptions.length === 1 ? "exception to review" : "exceptions to review")}</span><ChevronRight size={17} /></button>
                  </div>
                  {expanded === "exceptions" && (
                    <ul className="report-items">
                      {exceptions.map(item => <li key={item.transaction.id}><a className="row-link" href={caseLink(item.transaction.id)}>{t(item.title, item.titleEn)}</a>
                        <small>{money(item.transaction.amountMinor)}</small></li>)}
                      {!exceptions.length && <li>{t("Nema otvorenih odstupanja.", "No open exceptions.")}</li>}
                    </ul>
                  )}
                </div>
                <div className="page-actions step-actions">
                  <button type="button" className="button primary" disabled={!chosen.length || busy} onClick={() => setStep(1)}>{t("Nastavi", "Continue")} <ArrowRight size={17} /></button>
                </div>
              </>
            )}
            {step === 1 && (
              <>
                <p>{t(`Proverite ${chosen.length} izabranih stavki i zbir u nacrtu.`, "Review the selected expenses and the draft total.")}</p>
                <ul className="report-items review-items">{chosen.map(item => (
                  <li key={item.transaction.id}><a className="row-link" href={caseLink(item.transaction.id)}>{t(item.title, item.titleEn)}</a>
                    <small>{money(item.transaction.amountMinor)}</small></li>
                ))}</ul>
                <div className="page-actions step-actions">
                  <button type="button" className="button secondary" disabled={busy} onClick={() => setStep(0)}><ArrowLeft size={16} /> {t("Nazad", "Back")}</button>
                  <button type="button" className="button primary" disabled={busy || !chosen.length}
                    onClick={async () => {
                      if (await onCommit(chosen.map(item => ({ id: item.transaction.id, revision: item.revision })))) setStep(2);
                    }}>{t("Generiši nacrt", "Generate draft")} <ArrowRight size={17} /></button>
                </div>
              </>
            )}
            {step === 2 && <><p>{t(
              "Nacrt je spreman za preuzimanje. PDF uključuje lokacije dokaza za svaku stavku.",
              "The draft is ready to download. The PDF includes evidence references for each expense.",
            )}</p>
              <div className="page-actions step-actions">
                <button type="button" className="button secondary" onClick={() => setStep(0)}><ArrowLeft size={16} /> {t("Izmeni izbor", "Edit selection")}</button>
              </div></>}
          </div>
        </section>
        <Preview snapshot={snapshot} chosen={chosen} generated={step === 2} />
      </div>
    </>
  );
}
