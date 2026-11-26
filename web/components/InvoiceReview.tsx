import { FileText } from "lucide-react";
import type { EvidenceRef, InvoiceDecision, InvoiceReview as Review } from "../../shared/contracts.ts";
import { useLanguage } from "../language.tsx";

interface Props {
  review: Review;
  revision: string;
  busy: boolean;
  onEvidence: (reference: EvidenceRef) => void;
  onAdd: () => void;
  onDecision: (decision: InvoiceDecision) => void;
}

export function InvoiceReview({ review, revision, busy, onEvidence, onAdd, onDecision }: Props) {
  const { t, categoryLabels, formatDate } = useLanguage();
  if (review.kind === "category") {
    const { proposal, invoice, declared, state, clause } = review;
    const label = state === "confirm" && declared && declared !== proposal.category
      ? t("Neslaganje kategorije", "Category mismatch")
      : t("Predlog kategorije", "Category proposal");
    return (
      <section className="case-review-change invoice-review" aria-label={label}>
        <h2>{label}</h2>
        <dl className="invoice-categories">
          <div><dt>{t("Upisana kategorija", "Entered category")}</dt>
            <dd>{declared ? categoryLabels[declared] : t("Nepopunjena", "Not entered")}</dd></div>
          <div><dt>{t("Predlog agenta za račun", "Invoice agent proposal")}</dt><dd>{categoryLabels[proposal.category]}</dd></div>
        </dl>
        <blockquote>„{proposal.quote}“</blockquote>
        <p className="invoice-evidence">
          {t("Račun", "Invoice")} <button type="button" className="text-button" onClick={() => onEvidence(invoice)}>{invoice.fileName}</button>
        </p>
        {clause && <p className="invoice-evidence">
          {t("Važeća odredba", "Applicable clause")} <button type="button" className="text-button" onClick={() => onEvidence(clause)}>
            {clause.fileName} · {t(clause.location, clause.locationEn)}
          </button>
        </p>}
        {state === "confirm" && <button type="button" className="button primary compact" disabled={busy} onClick={() => onDecision({
          action: "confirm_category", revision, evidenceId: invoice.id, category: proposal.category,
        })}>{t("Potvrdi kategoriju", "Confirm category")}</button>}
        {state === "confirmed" && <p className="muted">{t("Kategorija je potvrđena.", "Category confirmed.")}</p>}
        {state === "unverified" && <p className="muted">{t("Predlog čeka potvrdu kroz proveru ugovora.",
          "The proposal needs confirmation against the agreement.")}</p>}
      </section>
    );
  }

  const title = t("Šta je potrebno za proveru", "What this review needs");
  return (
    <section className="case-review-change invoice-review" aria-label={title}>
      <h2>{title}</h2>
      {review.kind === "multiple" ? (
        <>
          <p>{t("Više računa odgovara ovoj uplati. Otvori dokaze i potvrdi broj pravog računa.",
            "More than one invoice matches this payment. Check the evidence and confirm the correct invoice number.")}</p>
          <ul className="invoice-choices">
            {review.choices.map(choice => <li key={choice.id}>
              <div>
                <button type="button" className="text-button" onClick={() => onEvidence(choice.evidence)}>
                  <FileText size={16} /> {choice.id}
                </button>
                <span>{choice.title} · {formatDate(choice.issuedOn)}</span>
              </div>
              <button type="button" className="button secondary compact" disabled={busy}
                onClick={() => onDecision({ action: "select_invoice", revision, evidenceId: choice.evidence.id })}>
                {t("Izaberi račun", "Select invoice")} {choice.id}
              </button>
            </li>)}
          </ul>
        </>
      ) : (
        <>
          <p>{review.kind === "unclear" ? t("Potreban je račun sa preciznijim opisom stavke.",
            "Provide an invoice with a clearer item description.")
            : review.kind === "mismatch" ? t("Dodaj račun sa istim iznosom, valutom i dobavljačem kao na izvodu.",
              "Add an invoice with the same amount, currency and supplier as the statement.")
              : t("Dodaj račun koji odgovara ovoj uplati pa će Evidera ponovo proveriti trošak.",
                "Add the invoice for this payment and Evidera will review the expense again.")}</p>
          {review.kind === "unclear" && <button type="button" className="text-button" onClick={() => onEvidence(review.invoice)}>{review.invoice.fileName}</button>}
          <button type="button" className="button secondary compact" disabled={busy} onClick={onAdd}>
            {t("Dodaj račun", "Add invoice")}
          </button>
        </>
      )}
    </section>
  );
}
