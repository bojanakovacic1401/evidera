import type { DemoDocument, DocumentImportResult, Evidence, ImportResult, InvoiceDecision, PaymentDecision, ProjectInput, ProjectSummary, ReviewMode, Snapshot } from "../shared/contracts.ts";
import { LocalizedError } from "../shared/language.ts";
import type { Language } from "../shared/language.ts";

async function request<T>(route: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`/api${route}`, options);
  if (!response.ok) {
    const body: { error?: string; errorEn?: string } = await response.json().catch(() => ({}));
    throw new LocalizedError([
      body.error ?? `Zahtev nije uspeo (${response.status}).`,
      body.errorEn ?? body.error ?? `The request failed (${response.status}).`,
    ]);
  }
  return response.json() as Promise<T>;
}

function post<T>(route: string, payload: unknown = {}): Promise<T> {
  return request(route, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

const projectRoute = (id: string, route: string) => `${route}?project=${encodeURIComponent(id)}`;

export const projectApi = (id: string) => {
  const path = (route: string) => projectRoute(id, route);
  const forCase = (caseId: string, action: string) => path(`/cases/${encodeURIComponent(caseId)}/${action}`);
  const forEvidence = (evidenceId: string) => `/evidence/${encodeURIComponent(evidenceId)}`;
  return {
    snapshot: (signal?: AbortSignal) => request<Snapshot>(path("/snapshot"), { signal }),
    loadDemo: () => post<Snapshot>(path("/demo/load")),
    reset: () => post<Snapshot>(path("/demo/reset")),
    importStatement: (csvText: string, fileName: string) => post<ImportResult>(path("/statement/import"), { csvText, fileName }),
    demoDocument: (fixtureId: DemoDocument) => post<DocumentImportResult>(path("/documents"), { fixtureId }),
    demoInvoicePdf: `/api${path("/demo/invoice.pdf")}`,
    addDocument: (document: unknown) => post<DocumentImportResult>(path("/documents"), { document }),
    addInvoicePdf: (file: File) => request<DocumentImportResult>(path("/documents/pdf") + "&fileName=" + encodeURIComponent(file.name), {
      method: "POST",
      body: file,
      headers: { "Content-Type": "application/pdf" },
    }),
    resolvePayment: (invoiceId: string, decision: PaymentDecision) =>
      post<Snapshot>(path(`/documents/${encodeURIComponent(invoiceId)}/payment-decision`), decision),
    confirm: (caseId: string, revision: string) => post<Snapshot>(forCase(caseId, "confirm"), { revision }),
    exclude: (caseId: string, revision: string) => post<Snapshot>(forCase(caseId, "exclude"), { revision }),
    review: (caseId: string, mode: ReviewMode) => post<Snapshot>(forCase(caseId, "review"), { mode }),
    resolveInvoice: (caseId: string, decision: InvoiceDecision) => post<Snapshot>(forCase(caseId, "invoice-decision"), decision),
    note: (caseId: string, note: string) => post<Snapshot>(forCase(caseId, "note"), { note }),
    setDraft: (entries: { id: string; revision: string }[]) => post<Snapshot>(path("/report/draft"), { entries }),
    evidence: (evidenceId: string, signal: AbortSignal) => request<Evidence>(path(forEvidence(evidenceId)), { signal }),
    evidencePdf: (evidenceId: string, language: Language = "sr") => `/api${path(`${forEvidence(evidenceId)}/pdf`)}&lang=${language}`,
    report: (format: "pdf" | "csv", language: Language = "sr") =>
      `/api${path(`/report.${format}`)}${format === "pdf" ? `&lang=${language}` : ""}`,
  };
};

export const api = {
  projects: (signal: AbortSignal) => request<{ projects: ProjectSummary[]; defaultProjectId: string }>("/projects", { signal }),
  createProject: (input: ProjectInput) => post<ProjectSummary>("/projects", input),
};
