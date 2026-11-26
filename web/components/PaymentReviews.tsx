import { CircleAlert, CircleCheck, FileText } from "lucide-react";
import type { EvidenceRef, PaymentDecision, PaymentReview } from "../../shared/contracts.ts";
import type { LocalizedText } from "../../shared/language.ts";
import { caseLink } from "../labels.ts";
import { useLanguage } from "../language.tsx";

const headings: Record<PaymentReview["status"], LocalizedText> = {
  unmatched: ["Nema odgovarajuće uplate", "No matching payment"],
  needs_choice: ["Potrebna je potvrda uplate", "Confirm a payment"],
  duplicate: ["Moguća dvostruka uplata", "Possible duplicate payment"],
  installments: ["Potvrdi plaćanje na rate", "Confirm instalments"],
  linked: ["Uplata je povezana", "Payment linked"],
};

interface Props {
  reviews: PaymentReview[];
  busy: boolean;
  onOpen: (source: EvidenceRef) => void;
  onDecision: (invoiceId: string, decision: PaymentDecision) => void;
}

export function PaymentReviews({ reviews, busy, onOpen, onDecision }: Props) {
  const { t, money, formatDate } = useLanguage();
  if (!reviews.length) return null;
  return (
    <section className="payment-reviews" aria-labelledby="payment-reviews-title">
      <h2 id="payment-reviews-title">{t("Uparivanje računa i uplata", "Invoice and payment matching")}</h2>
      {reviews.map(review => {
        const { invoice, invoiceId, invoiceNumber, amountMinor, status, method, selected, candidates, activity, installmentIds, revision } = review;
        const linked = status === "linked";
        const run = activity?.runs[0];
        const choose = (transactionIds: string[]) => onDecision(invoiceId, { revision, transactionIds });
        return (
          <article key={invoiceId} className="surface payment-review" data-status={status} aria-label={invoiceNumber}>
            <div className="payment-review-heading">
              <h3>{status === "duplicate" ? <CircleAlert size={19} /> : linked ? <CircleCheck size={19} /> : null} {t(...headings[status])}</h3>
              <button className="text-button" type="button" onClick={() => onOpen(invoice)}>
                <FileText size={16} /> {t("Račun", "Invoice")} {invoiceNumber}
              </button>
              <strong>{money(amountMinor)}</strong>
            </div>
            {status === "duplicate" && <p>{t("Više redova izvoda upućuje na isti račun, a njihov zbir premašuje iznos računa. Pregledaj dokaze i potvrdi koje plaćanje pokriva račun.",
              "Several statement lines refer to the same invoice and their total exceeds it. Check the evidence and confirm the payment that covers the invoice.")}</p>}
            {status === "needs_choice" && <p>{candidates.some(candidate => candidate.amountMinor === amountMinor)
              ? t("Dokazi još ne potvrđuju jednu uplatu celog iznosa. Otvori redove izvoda i izaberi uplatu ako možeš da je potvrdiš.",
                "The evidence does not yet establish one full payment. Open the statement lines and choose a payment you can verify.")
              : t("Pronađene rate još ne pokrivaju ceo račun. Uvezi izvod sa preostalim uplatama.",
                "The instalments found so far do not cover the full invoice. Import the statement with the remaining payments.")}</p>}
            {status === "unmatched" && <p>{t("Uvezi izvod sa ovom uplatom. Evidera će ponovo proveriti račun kada stignu novi redovi izvoda.",
              "Import the statement with this payment. Evidera will review the invoice again when new statement lines arrive.")}</p>}
            {status === "installments" && <p>{t("Izvod pokazuje pojedinačne rate, a njihov zbir odgovara iznosu računa. Potvrdi ih za proveru troška.",
              "The statement shows each instalment and their sum matches the invoice total. Confirm them to review the expenses.")}</p>}
            {method === "reference" && <p>{t("Agent za plaćanje potvrdio je vezu preko broja računa u izvodu.", "The Payment agent verified the link using the invoice number in the statement.")}</p>}
            {method === "installments" && <p>{t("Rate su potvrđene. Svaki trošak koristi iznos i datum svoje uplate.", "The instalments are confirmed. Each expense uses its own payment amount and date.")}</p>}
            {run?.issue && <p className="muted">{t(run.diagnostic ?? "Agent za plaćanje nije potvrdio vezu.",
              run.diagnosticEn ?? "The Payment agent did not verify the link.")}</p>}
            {candidates.length > 0 && <ul className="payment-candidates">
              {candidates.map(candidate => (
                <li key={candidate.id}>
                  <div>
                    <a className="row-link" href={caseLink(candidate.id)}>{candidate.id}</a>
                    <span>{formatDate(candidate.date)} · {money(candidate.amountMinor)}</span>
                    <span className={candidate.referenceMatches ? "payment-reference" : "muted"}>{t("Poziv na broj", "Payment reference")} {candidate.reference ?? "—"}</span>
                  </div>
                  <button className="text-button" type="button" onClick={() => onOpen(candidate.evidence)}>
                    {t("Red izvoda", "Statement line")} · {t(candidate.evidence.location, candidate.evidence.locationEn)}
                  </button>
                  {selected.includes(candidate.id) && <span className="status-badge approved"><CircleCheck size={13} />{t("Povezano", "Linked")}</span>}
                  {!linked && candidate.amountMinor === amountMinor && (
                    <button className="button secondary compact" type="button" disabled={busy} onClick={() => choose([candidate.id])}>
                      {t("Izaberi uplatu", "Select payment")} {candidate.id}
                    </button>
                  )}
                </li>
              ))}
            </ul>}
            {!linked && installmentIds.length > 0 && (
              <button className="button primary compact" type="button" disabled={busy} onClick={() => choose(installmentIds)}>
                {t("Potvrdi plaćanje na rate", "Confirm instalments")} · {money(amountMinor)}
              </button>
            )}
            {activity && <p className="payment-agent-mode muted">{t("Agent Plaćanje", "Payment agent")}
              {" · "}{activity.mode === "ai" ? activity.model : t("Lokalni demo", "Local demo")}</p>}
          </article>
        );
      })}
    </section>
  );
}
