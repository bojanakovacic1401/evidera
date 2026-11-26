import {
  ArrowLeft, ArrowRight, Check, ChevronRight, CircleAlert, CircleCheck, Clock3, ExternalLink, FileText, Landmark,
  Link2, MessageSquare, Paperclip, RefreshCw, Shield, ShieldAlert, TriangleAlert,
} from "lucide-react";
import { useState } from "react";
import type { AgentRun, CaseView, DocumentReviewChange, EvidenceRef, ExpenseReviewState, InvoiceDecision, PaymentReview, ReviewActivity, ReviewMode } from "../../shared/contracts.ts";
import { useLanguage } from "../language.tsx";
import { PageTitle, ProjectIcon, StatusBadge } from "./UI.tsx";
import { InvoiceReview } from "./InvoiceReview.tsx";

const workflow = [
  { role: "bank", Icon: Landmark, title: ["Plaćanje", "Payment"], description: ["Provera iznosa i datuma u izvodu", "Checks the payment amount and date against the statement"] },
  { role: "documents", Icon: Link2, title: ["Uparivanje", "Matching"], description: ["Povezivanje sa računom i vrstom troška", "Matches the payment to an invoice and expense type"] },
  { role: "agreement", Icon: Shield, title: ["Usklađenost", "Compliance"], description: ["Provera sa ugovorom i važećim limitima", "Checks the applicable agreement and limits"] },
] as const;

function findingsFor(item: CaseView, t: ReturnType<typeof useLanguage>["t"]) {
  const runs = item.activity?.runs ?? [];
  const bank = runs.find(run => run.role === "bank" && run.stage === "initial");
  const documents = runs.find(run => run.role === "documents" && run.stage === "initial");
  const contractCheck = runs.find(run => run.stage === "cross_check");
  const { status } = item.assessment;
  const exception = status === "over_limit" || status === "outside_grant";
  return [
    { tone: bank?.evidenceIds.length ? "success" : "pending",
      label: bank?.evidenceIds.length ? t("Potvrđeno", "Confirmed") : t("U proveri", "Needs review") },
    { tone: documents?.evidenceIds.length ? "success" : "pending",
      label: documents?.evidenceIds.length ? t("Upareno", "Matched") : t("U proveri", "Needs review") },
    { tone: exception ? "danger" : contractCheck?.evidenceIds.length ? "success" : "pending",
      label: status === "over_limit" ? t("Prekoračenje", "Over limit") : status === "outside_grant" ? t("Van granta", "Outside grant")
        : contractCheck?.evidenceIds.length ? t("U okviru", "Within limits") : t("U proveri", "Needs review") },
  ];
}

export function AgentCards({ item }: { item?: CaseView }) {
  const { t, agentLabels } = useLanguage();
  const findings = item ? findingsFor(item, t) : [];
  return (
    <div className={`agent-grid ${item ? "" : "workflow-grid"}`}>
      {workflow.map(({ role, title, description, Icon }, index) => {
        const finding = findings[index];
        const tone = finding?.tone ?? (role === "agreement" ? "danger" : "success");
        const CardIcon = role === "agreement" && tone === "danger" ? ShieldAlert : Icon;
        const FindingIcon = tone === "danger" ? TriangleAlert : tone === "pending" ? Clock3 : CircleCheck;
        return (
          <div className={`agent-card ${tone}`} key={role}>
            {index < workflow.length - 1 && <ArrowRight className="agent-arrow" size={20} aria-hidden="true" />}
            <span className="agent-emblem"><CardIcon size={31} strokeWidth={1.85} /></span>
            <strong>Agent {index + 1}</strong>
            <span>{item ? agentLabels[role] : t(title[0], title[1])}</span>
            {finding ? <b className="agent-finding"><FindingIcon size={16} />{finding.label}</b>
              : <p>{t(description[0], description[1])}</p>}
          </div>
        );
      })}
    </div>
  );
}

export function ProcessPage({ snapshotMode }: { snapshotMode: string }) {
  const { t } = useLanguage();
  return (
    <>
      <PageTitle title={t("Proces provere troškova", "Expense review process")} description={t(
        "Tri specijalizovana agenta proveravaju podatke u paraleli.", "Three specialised agents review the evidence in parallel.",
      )} />
      <div className="process-layout">
        <AgentCards />
        <section className="surface process-check">
          <div className="soft-icon"><Link2 size={24} /></div>
          <div><h2>{t("Međusobna provera", "Cross-check")}</h2><p>{t(
            "Agent za ugovor proverava kategoriju iz nalaza o računu prema datumu plaćanja i važećoj odredbi.",
            "The agreement agent checks the expense type from the invoice against the payment date and applicable clause.",
          )}</p>
            <p className="muted">{snapshotMode}</p></div>
        </section>
      </div>
    </>
  );
}

function EvidenceList({ sources, onOpen }: { sources: EvidenceRef[]; onOpen: (reference: EvidenceRef) => void }) {
  const { t } = useLanguage();
  if (!sources.length) return <p className="empty-inline">{t("Nema dokaza za ovu stavku.", "No evidence is available for this expense.")}</p>;
  return (
    <ul className="evidence-list">
      {sources.map(reference => (
        <li key={reference.id}>
          <button type="button" onClick={() => onOpen(reference)} title={t(reference.location, reference.locationEn)}>
            <FileText size={17} /><span>{reference.fileName}</span><ExternalLink size={16} />
          </button>
        </li>
      ))}
    </ul>
  );
}

function CalculationCard({ item }: { item: CaseView }) {
  const { t, money, categoryLabels } = useLanguage();
  const { calculation, category, reason, reasonEn } = item.assessment;
  return (
    <section className="case-calculation">
      <h2>{t("Detalji provere", "Review details")}</h2>
      <dl>
        {calculation && (
          <div><dt>{t("Dozvoljeni limit", "Allowed limit")}{category && ` (${categoryLabels[category].toLowerCase()})`}</dt>
            <dd>{money(calculation.limitMinor)}</dd></div>
        )}
        {Boolean(calculation?.usedBeforeMinor) && <div><dt>{t("Prethodni troškovi", "Prior expenses")}</dt><dd>{money(calculation!.usedBeforeMinor)}</dd></div>}
        <div><dt>{t("Iznos troška", "Expense amount")}</dt><dd>{money(item.transaction.amountMinor)}</dd></div>
        {calculation && (calculation.overMinor > 0
          ? <div className="calculation-alert"><dt>{t("Prekoračenje", "Amount over limit")}</dt><dd>{money(calculation.overMinor)}</dd></div>
          : <div className="calculation-ok"><dt>{t("Preostalo u limitu", "Remaining allowance")}</dt><dd>{money(calculation.remainingMinor)}</dd></div>)}
      </dl>
      {!calculation && <p className="case-reason">{t(reason, reasonEn)}</p>}
    </section>
  );
}

function DocumentReviewCard({ change, onEvidence }: {
  change: DocumentReviewChange; onEvidence: (reference: EvidenceRef) => void;
}) {
  const { t, money } = useLanguage();
  const steps = [
    { id: "before", label: t("Pre uvoza", "Before import"), ...change.before },
    { id: "after", label: t("Posle uvoza", "After import"), ...change.after },
  ];
  function limitLabel(rule: ExpenseReviewState["rule"]) {
    if (!rule) return t("Nije utvrđen", "Undetermined");
    if (!rule.allowed) return t("Trošak nije dozvoljen", "Expense is not allowed");
    return rule.limitMinor === null ? t("Bez iznosnog limita", "No spending limit") : money(rule.limitMinor);
  }
  return (
    <section className="case-review-change" aria-label={t("Šta se promenilo", "What changed")}>
      <h2>{t("Šta se promenilo", "What changed")}</h2>
      <p>{t("Provera posle uvoza", "Review after importing")} <button type="button" className="text-button" onClick={() => onEvidence(change.document)}>
        {change.document.fileName}
      </button></p>
      <div className="case-change-grid">
        {steps.map(({ id, label, status, rule }) => (
          <div key={id}>
            <div className="case-change-heading"><h3>{label}</h3><StatusBadge status={status} /></div>
            <dl><dt>{t("Važeći limit", "Applicable limit")}</dt><dd>{limitLabel(rule)}</dd></dl>
            {rule && <button type="button" className="text-button case-change-source" onClick={() => onEvidence(rule.source)}>
              <FileText size={15} /> <span>{rule.source.fileName} · {t(rule.source.location, rule.source.locationEn)}</span>
            </button>}
          </div>
        ))}
      </div>
    </section>
  );
}

function RunDetails({ activity, evidence, onEvidence }: {
  activity: ReviewActivity; evidence: EvidenceRef[]; onEvidence: (reference: EvidenceRef) => void;
}) {
  const { t, milliseconds, agentLabels } = useLanguage();
  const start = Math.min(...activity.runs.map(run => run.startedAt));
  const duration = Math.max(1, Math.max(...activity.runs.map(run => run.finishedAt)) - start);
  const sources = new Map(evidence.map(source => [source.id, source]));
  function runText(run: AgentRun) {
    if (run.diagnostic) return t(run.diagnostic, run.diagnosticEn);
    if (run.issue === "unavailable") return t("Odgovor modela nije dostupan", "Model response unavailable");
    if (run.issue === "invalid") return t("Nalaz se ne poklapa sa izvorom", "Finding does not match the source");
    const count = run.evidenceIds.length;
    if (run.stage === "cross_check" && count) return t("Nalaz računa i važeća odredba se poklapaju", "The invoice finding matches the applicable clause");
    return count ? t(`${count} potvrđenih dokaza`, count === 1 ? "1 verified source" : `${count} verified sources`)
      : t("Potvrda nedostaje", "Evidence not verified");
  }
  return (
    <div className="run-details">
      <div className="run-summary">
        <strong>{activity.mode === "ai" ? `${t("AI režim", "AI mode")} · ${activity.model}` : t("Lokalni demo", "Local demo")}</strong>
        <span>{t("Preklapanje prvog prolaza", "Initial review overlap")} {milliseconds(activity.overlapMs)}</span>
      </div>
      <ul>
        {activity.runs.map(run => (
          <li key={run.loopId}>
            <div className="run-label">
              <strong>{run.stage === "cross_check" ? t("Međusobna provera", "Cross-check") : agentLabels[run.role]}</strong>
              <span>{milliseconds(run.finishedAt - run.startedAt)}</span>
            </div>
            <div className="run-track" aria-hidden="true">
              <i className={run.issue ? "run-error" : ""} style={{
                left: `${100 * (run.startedAt - start) / duration}%`,
                width: `${Math.max(0.3, 100 * (run.finishedAt - run.startedAt) / duration)}%`,
              }} />
            </div>
            <div className="run-finding"><span>{runText(run)}</span>
              {run.evidenceIds.flatMap(id => {
                const source = sources.get(id);
                return source ? [<button type="button" className="text-button" key={id} onClick={() => onEvidence(source)}>{source.fileName}</button>] : [];
              })}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

interface DetailProps {
  item: CaseView;
  busy: boolean;
  busyMessage: string;
  aiAvailable: boolean;
  evidence: EvidenceRef[];
  onEvidence: (reference: EvidenceRef) => void;
  onReview: (mode: ReviewMode) => void;
  onConfirm: () => void;
  onExclude: () => void;
  onSaveNote: (note: string) => Promise<boolean>;
  onAddInvoice: () => void;
  onInvoiceDecision: (decision: InvoiceDecision) => void;
  paymentReview?: PaymentReview;
  feedback: React.ReactNode;
}

export function CaseDetails({
  item, busy, busyMessage, aiAvailable, evidence, onEvidence, onReview, onConfirm, onExclude, onSaveNote,
  onAddInvoice, onInvoiceDecision, paymentReview, feedback,
}: DetailProps) {
  const { t, formatDate, money, categoryLabels, statusLabels } = useLanguage();
  const [tab, setTab] = useState<"summary" | "evidence" | "history" | "notes">("summary");
  const [note, setNote] = useState(item.note);
  const { assessment, confirmed, excluded, transaction } = item;
  const status = assessment.status;
  const pendingPayment = paymentReview && paymentReview.status !== "linked";
  const tabs = [
    { id: "summary", label: t("Pregled", "Overview"), Icon: ChevronRight },
    { id: "evidence", label: `${t("Dokazi", "Evidence")} (${assessment.evidence.length})`, Icon: Paperclip },
    { id: "history", label: t("Istorija provere", "Review history"), Icon: Clock3 },
    { id: "notes", label: t("Napomene", "Notes"), Icon: MessageSquare },
  ] as const;
  return (
    <main className="case-window" id="glavni-sadrzaj">
      <a className="back-link" href="#troskovi"><ArrowLeft size={17} /> {t("Nazad na troškove", "Back to expenses")}</a>
      <header className="case-header">
        <ProjectIcon />
        <div className="case-title">
          <h1>{t(item.title, item.titleEn)}</h1>
          <div><span>{formatDate(transaction.date)}</span><span>{money(transaction.amountMinor)}</span>
            {assessment.category && <span>{categoryLabels[assessment.category]}</span>}</div>
        </div>
        <div className={`case-status ${status}`}>
          {status === "approved" ? <CircleCheck size={25} /> : status === "needs_review" ? <Clock3 size={25} /> : <CircleAlert size={25} />}
          <div><strong>{statusLabels[status]}</strong>
            {Boolean(assessment.calculation?.overMinor) && <small>{t("Prekoračenje:", "Amount over limit:")} {money(assessment.calculation!.overMinor)}</small>}</div>
        </div>
      </header>

      {feedback}
      <div className="case-body">
        <nav className="case-nav" aria-label={t("Detalji troška", "Expense details")}>
          {tabs.map(({ id, label, Icon }) => (
            <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}><Icon size={18} />{label}</button>
          ))}
        </nav>
        <div className="case-content">
          {tab === "summary" && (
            <>
              <div className="section-heading case-result"><h2>{t("Rezultat provere", "Review result")}</h2>
                {item.activity && <span className="mode-label">{item.activity.mode === "ai" ? t("AI režim", "AI mode") : t("Lokalni demo", "Local demo")}</span>}
              </div>
              <AgentCards item={item} />
              {paymentReview && <section className="case-review-change" aria-label={t("Uparivanje uplate", "Payment matching")}>
                <h2>{pendingPayment ? t("Uplata čeka potvrdu", "Payment needs confirmation")
                  : t("Račun je povezan sa uplatom", "Invoice linked to payment")}</h2>
                <p>{t("Račun", "Invoice")} {paymentReview.invoiceNumber}
                  {transaction.reference && ` · ${t("Poziv na broj", "Payment reference")} ${transaction.reference}`}</p>
                <a className="text-button" href="#dokumenti">{t("Otvori pregled uplata", "Open payment review")} <ChevronRight size={15} /></a>
              </section>}
              {assessment.invoiceReview && !(pendingPayment && assessment.invoiceReview.kind === "missing")
                && <InvoiceReview review={assessment.invoiceReview} revision={item.revision}
                busy={busy} onEvidence={onEvidence} onAdd={onAddInvoice} onDecision={onInvoiceDecision} />}
              {item.documentReview && <DocumentReviewCard change={item.documentReview} onEvidence={onEvidence} />}
              <div className="case-proof-grid">
                <CalculationCard item={item} />
                <section><h2>{t("Dokazi", "Evidence")}</h2><EvidenceList sources={assessment.evidence} onOpen={onEvidence} /></section>
              </div>
            </>
          )}
          {tab === "evidence" && (
            <section className="case-tab-content"><h2>{t("Dokazi o trošku", "Expense evidence")}</h2><EvidenceList sources={assessment.evidence} onOpen={onEvidence} /></section>
          )}
          {tab === "history" && (
            <section className="case-tab-content">
              <div className="section-heading">
                <h2>{t("Istorija provere", "Review history")}</h2>
                <button type="button" className="button secondary compact" disabled={busy || !item.activity}
                  onClick={() => onReview(aiAvailable ? "ai" : "local")}><RefreshCw size={16} />
                  {aiAvailable ? t("Proveri AI modelom", "Review with AI") : t("Ponovi proveru", "Run review again")}
                </button>
              </div>
              {item.history.length ? (
                <ul className="review-history">
                  {item.history.map((activity, index) => (
                    <li key={activity.runId}><details open={index === 0}>
                      <summary>{formatDate(new Date(activity.runs[0].startedAt).toISOString())} · {activity.mode === "ai"
                        ? t("AI provera", "AI review") : t("Lokalna provera", "Local review")}</summary>
                      <RunDetails activity={activity} evidence={evidence} onEvidence={onEvidence} />
                    </details></li>
                  ))}
                </ul>
              ) : <p className="muted">{t("Za ovu transakciju nema provere troška.", "This transaction has no expense review.")}</p>}
              {!aiAvailable && <p className="muted">{t(
                "Uključi AI režim u .env fajlu da pokreneš proveru sa modelom.", "Enable AI mode in the .env file to review with a model.",
              )}</p>}
            </section>
          )}
          {tab === "notes" && (
            <form className="case-tab-content notes" onSubmit={async event => {
              event.preventDefault();
              if (await onSaveNote(note)) setNote(note.trim());
            }}>
              <h2><label htmlFor="case-note">{t("Napomene", "Notes")}</label></h2>
              <textarea id="case-note" rows={6} maxLength={2000} value={note} onChange={event => setNote(event.currentTarget.value)}
                placeholder={t("Unesi napomenu o trošku…", "Add a note on this expense…")} />
              <button type="submit" className="button primary" disabled={busy || note.trim() === item.note}>{t("Sačuvaj napomenu", "Save note")}</button>
            </form>
          )}
        </div>
      </div>

      <footer className="case-footer">
        {busyMessage && <span role="status">{busyMessage}</span>}
        {!busyMessage && status === "over_limit" && <span className="case-footer-hint">{t(
          "U nacrt ulaze usklađeni troškovi.", "Only expenses within the grant rules can enter the draft.",
        )}</span>}
        <div className="page-actions">
          <button type="button" className="button secondary" disabled={busy || excluded || transaction.direction !== "outflow"}
            onClick={onExclude}>{excluded ? t("Izostavljeno iz izveštaja", "Excluded from report") : t("Odbaci iz izveštaja", "Exclude from report")}</button>
          <button type="button" className="button primary" disabled={busy || confirmed || status !== "approved"}
            onClick={onConfirm}><Check size={19} />{confirmed ? t("U nacrtu izveštaja", "In draft report") : t("Uvrsti u nacrt izveštaja", "Include in draft report")}</button>
        </div>
      </footer>
    </main>
  );
}
