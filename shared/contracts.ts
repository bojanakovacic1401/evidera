export const categories = ["equipment", "services", "representation", "travel", "other"] as const;
export type Category = (typeof categories)[number];
export const categoryLabels: Record<Category, string> = {
  equipment: "Oprema", services: "Usluge", representation: "Reprezentacija", travel: "Putni troškovi", other: "Ostalo",
};

export type Direction = "inflow" | "outflow";
export type Status = "inflow" | "needs_review" | "over_limit" | "approved" | "outside_grant";
export const agentRoles = ["bank", "documents", "agreement"] as const;
export type AgentRole = (typeof agentRoles)[number];
export type ReviewMode = "local" | "ai";
export type FindingIssue = "unavailable" | "invalid";
export type EvidenceKind = "bank" | "invoice" | "agreement" | "amendment";
export const maxInvoicePdfBytes = 2 * 1024 * 1024;

export interface Grant {
  title: string;
  titleEn?: string;
  organization: string;
  periodStart: string;
  periodEnd: string;
  currency: "RSD";
  budgetMinor: number;
}

export interface Transaction {
  id: string;
  date: string;
  direction: Direction;
  amountMinor: number;
  currency: "RSD";
  party: string;
  reference?: string;
}

export interface EvidenceRef {
  id: string;
  kind: EvidenceKind;
  fileName: string;
  location: string;
  locationEn?: string;
}

export interface Evidence extends EvidenceRef {
  text: string;
}

export interface Calculation {
  amountMinor: number;
  usedBeforeMinor: number;
  limitMinor: number;
  overMinor: number;
  remainingMinor: number;
}

export interface Assessment {
  status: Status;
  category: Category | null;
  reason: string;
  reasonEn?: string;
  calculation: Calculation | null;
  evidence: EvidenceRef[];
  invoiceReview?: InvoiceReview;
}

export interface CategoryProposal {
  evidenceId: string;
  category: Category;
  quote: string;
}

export interface InvoiceChoice {
  id: string;
  title: string;
  issuedOn: string;
  evidence: EvidenceRef;
}

export type InvoiceReview =
  | { kind: "missing" | "mismatch" }
  | { kind: "multiple"; choices: InvoiceChoice[] }
  | { kind: "unclear"; invoice: EvidenceRef }
  | {
    kind: "category";
    invoice: EvidenceRef;
    proposal: CategoryProposal;
    declared: Category | null;
    state: "unverified" | "confirm" | "verified" | "confirmed";
    clause?: EvidenceRef;
  };

export type InvoiceDecision =
  | { action: "select_invoice"; evidenceId: string; revision: string }
  | { action: "confirm_category"; evidenceId: string; category: Category; revision: string };

export interface PaymentChoice {
  id: string;
  date: string;
  amountMinor: number;
  reference?: string;
  referenceMatches: boolean;
  evidence: EvidenceRef;
}

export interface PaymentReview {
  invoiceId: string;
  invoiceNumber: string;
  invoice: EvidenceRef;
  amountMinor: number;
  revision: string;
  status: "unmatched" | "needs_choice" | "duplicate" | "installments" | "linked";
  method?: "reference" | "manual" | "installments";
  candidates: PaymentChoice[];
  selected: string[];
  installmentIds: string[];
  activity?: ReviewActivity;
}

export interface PaymentDecision {
  revision: string;
  transactionIds: string[];
}

export interface AgentRun {
  role: AgentRole;
  stage: "initial" | "cross_check" | "payment_match";
  loopId: string;
  startedAt: number;
  finishedAt: number;
  evidenceIds: string[];
  issue?: FindingIssue;
  diagnostic?: string;
  diagnosticEn?: string;
  categoryProposal?: CategoryProposal;
}

export interface ReviewActivity {
  runId: string;
  mode: ReviewMode;
  model: string | null;
  overlapMs: number;
  runs: AgentRun[];
}

export interface ExpenseReviewState {
  status: Status;
  rule: Pick<LimitView, "source" | "limitMinor" | "allowed"> | null;
}

export interface DocumentReviewChange {
  document: EvidenceRef;
  before: ExpenseReviewState;
  after: ExpenseReviewState;
}

export interface CaseView {
  transaction: Transaction;
  title: string;
  titleEn?: string;
  assessment: Assessment;
  revision: string;
  confirmed: boolean;
  excluded: boolean;
  note: string;
  activity: ReviewActivity | null;
  history: ReviewActivity[];
  documentReview?: DocumentReviewChange;
}

export interface WorkspaceDocument {
  id: string;
  title: string;
  titleEn?: string;
  fileName: string;
  kind: EvidenceKind;
  addedOn: string;
  evidence: EvidenceRef[];
}

export interface LimitView {
  category: Category;
  limitMinor: number | null;
  usedMinor: number;
  allowed: boolean;
  source: EvidenceRef;
}

export interface WorkspaceActivity {
  id: string;
  kind: "document" | "review" | "draft";
  title: string;
  titleEn?: string;
  description: string;
  descriptionEn?: string;
  timestamp: number;
  caseId?: string;
  documentId?: string;
}

export interface Snapshot {
  grant: Grant;
  projectId: string;
  demoLoaded: boolean;
  cases: CaseView[];
  documents: WorkspaceDocument[];
  paymentReviews: PaymentReview[];
  limits: LimitView[];
  activity: WorkspaceActivity[];
  ai: { available: boolean; model: string | null };
  totals: {
    inflowMinor: number;
    outflowMinor: number;
    approvedMinor: number;
    draftMinor: number;
  };
}

export interface ProjectSummary {
  id: string;
  grant: Grant;
  status: "active" | "completed";
  outflowMinor: number;
}

export interface ProjectInput {
  title: string;
  organization: string;
  periodStart: string;
  periodEnd: string;
  budgetMinor: number;
}

export interface ImportResult {
  added: number;
  snapshot: Snapshot;
}

export interface DocumentImportResult extends Snapshot {
  documentImport: {
    added: boolean;
    reviewedCaseIds: string[];
  };
}

export const originalDemoDocuments = [
  "racun-rucak", "aneks-vazeci", "aneks-kasniji",
  "racun-bez-kategorije", "racun-pogresna-kategorija", "racun-drugi",
] as const;
export type OriginalDemoDocument = (typeof originalDemoDocuments)[number];
export const paymentDemoProjectId = "uparivanje-uplata";
export const paymentDemoDocuments = ["uplata-referenca", "uplata-izbor", "uplata-duplikat", "uplata-rate"] as const;
export type PaymentDemoDocument = (typeof paymentDemoDocuments)[number];
export const demoDocuments = [...originalDemoDocuments, ...paymentDemoDocuments] as const;
export type DemoDocument = (typeof demoDocuments)[number];
