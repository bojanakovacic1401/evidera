import { ExternalLink, FileText, Plus } from "lucide-react";
import { useState } from "react";
import type { EvidenceKind, EvidenceRef, PaymentDecision, Snapshot, WorkspaceDocument } from "../../shared/contracts.ts";
import type { LocalizedText } from "../../shared/language.ts";
import { useLanguage } from "../language.tsx";
import { PaymentReviews } from "./PaymentReviews.tsx";
import { PageTitle, StatusBadge } from "./UI.tsx";

function DocumentTable({ documents, onOpen }: { documents: WorkspaceDocument[]; onOpen: (reference: EvidenceRef) => void }) {
  const { t, evidenceLabels, formatDate } = useLanguage();
  if (!documents.length) return <div className="surface empty-inline">{t("Nema dokumenata za ovaj prikaz.", "No documents match this view.")}</div>;
  return (
    <div className="surface table-wrap">
      <table className="document-table">
        <thead><tr><th>{t("Naziv", "Name")}</th><th>{t("Tip", "Type")}</th><th>{t("Datum dodavanja", "Date added")}</th>
          <th><span className="sr-only">{t("Otvori", "Open")}</span></th></tr></thead>
        <tbody>
          {documents.map(document => (
            <tr key={document.id}>
              <td><button type="button" className="document-name" onClick={() => onOpen(document.evidence[0])}>
                <FileText size={19} strokeWidth={1.7} />{document.fileName}
              </button></td>
              <td><span className={`doc-label ${document.kind}`}>{evidenceLabels[document.kind]}</span></td>
              <td className="nowrap">{formatDate(document.addedOn)}</td>
              <td><button type="button" className="icon-button" aria-label={t("Otvori", "Open") + " " + document.fileName}
                onClick={() => onOpen(document.evidence[0])}><ExternalLink size={17} /></button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const filters: { id: "all" | EvidenceKind; label: LocalizedText }[] = [
  { id: "all", label: ["Svi", "All"] }, { id: "invoice", label: ["Računi", "Invoices"] }, { id: "bank", label: ["Izvodi", "Statements"] },
  { id: "agreement", label: ["Ugovori", "Agreements"] }, { id: "amendment", label: ["Aneksi", "Amendments"] },
];

interface DocumentProps {
  snapshot: Snapshot;
  onOpen: (reference: EvidenceRef) => void;
  onAdd: () => void;
  disabled: boolean;
}

export function Documents({ snapshot, onOpen, onAdd, disabled, onPaymentDecision, demoPdf }: DocumentProps & {
  onPaymentDecision: (invoiceId: string, decision: PaymentDecision) => void;
  demoPdf?: string;
}) {
  const { t } = useLanguage();
  const [tab, setTab] = useState<"all" | EvidenceKind>("all");
  const filtered = tab === "all" ? snapshot.documents : snapshot.documents.filter(entry => entry.kind === tab);
  return (
    <>
      <PageTitle title={t("Dokumenti", "Documents")} description={t("Svi dokumenti vezani za projekat.", "All documents for this project.")}
        action={<div className="page-actions">
          {demoPdf && <a href={demoPdf} className="button secondary"><FileText size={17} />{t("Preuzmi probni PDF", "Download sample PDF")}</a>}
          <button type="button" className="button primary" disabled={disabled} onClick={onAdd}><Plus size={17} /> {t("Dodaj dokument", "Add document")}</button>
        </div>} />
      <PaymentReviews reviews={snapshot.paymentReviews} busy={disabled} onOpen={onOpen} onDecision={onPaymentDecision} />
      <div className="tab-strip" role="group" aria-label={t("Vrsta dokumenta", "Document type")}>
        {filters.map(({ id, label }) => (
          <button type="button" key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>
            {t(...label)} ({id === "all" ? snapshot.documents.length : snapshot.documents.filter(entry => entry.kind === id).length})
          </button>
        ))}
      </div>
      <DocumentTable documents={filtered} onOpen={onOpen} />
    </>
  );
}

export function Contract({ snapshot, onOpen, onAdd, disabled }: DocumentProps) {
  const { t, categoryLabels, money } = useLanguage();
  const [tab, setTab] = useState<"agreement" | "amendment">("agreement");
  const amendments = snapshot.documents.filter(document => document.kind === "amendment");
  const agreement = snapshot.documents.find(document => document.kind === "agreement");
  return (
    <>
      <PageTitle title={t("Ugovor i limiti", "Agreement and limits")} description={t(
        "Pravila trošenja i dozvoljeni limiti po kategorijama.", "Spending rules and limits by category.",
      )} action={<button type="button" className="button primary" disabled={disabled} onClick={onAdd}><Plus size={17} /> {t("Dodaj aneks", "Add amendment")}</button>} />
      <div className="tab-strip" role="group" aria-label={t("Ugovorna dokumentacija", "Agreement documents")}>
        <button type="button" aria-pressed={tab === "agreement"} onClick={() => setTab("agreement")}>{t("Ugovor", "Agreement")}</button>
        <button type="button" aria-pressed={tab === "amendment"} onClick={() => setTab("amendment")}>{t("Aneksi", "Amendments")} ({amendments.length})</button>
      </div>
      {tab === "amendment" ? <DocumentTable documents={amendments} onOpen={onOpen} /> : (
        <>
          {snapshot.limits.length ? (
            <div className="surface table-wrap">
              <table className="limit-table">
                <thead><tr><th>{t("Kategorija", "Category")}</th><th>Limit</th><th>{t("Iskorišćeno", "Used")}</th><th>Status</th></tr></thead>
                <tbody>
                  {snapshot.limits.map(limit => (
                    <tr key={limit.category}>
                      <td><button type="button" className="row-link" onClick={() => onOpen(limit.source)}
                        title={`${limit.source.fileName} · ${t(limit.source.location, limit.source.locationEn)}`}>{categoryLabels[limit.category]}</button></td>
                      <td>{limit.limitMinor === null ? t("Bez limita", "No limit") : money(limit.limitMinor)}</td>
                      <td>{money(limit.usedMinor)}</td>
                      <td>{!limit.allowed ? <StatusBadge status="outside_grant" />
                        : limit.limitMinor !== null && limit.usedMinor > limit.limitMinor ? <StatusBadge status="over_limit" />
                          : <StatusBadge status="approved" />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <div className="surface empty-inline">{t(
            "Dodaj ugovor sa pravilima trošenja na ekranu Dokumenti.", "Add an agreement with spending rules from the Documents page.",
          )}</div>}
          {agreement && <button type="button" className="text-button source-button" onClick={() => onOpen(agreement.evidence[0])}>
            <FileText size={16} /> {t("Otvori osnovni ugovor", "Open original agreement")}
          </button>}
        </>
      )}
    </>
  );
}
