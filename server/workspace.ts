import { randomUUID } from "node:crypto";
import type { InferenceRunner } from "@mozaik-ai/core";
import { categories, originalDemoDocuments, paymentDemoDocuments, paymentDemoProjectId } from "../shared/contracts.ts";
import type {
  CaseView, Category, DemoDocument, DocumentImportResult, Evidence, ExpenseReviewState, Grant, LimitView,
  InvoiceDecision, PaymentDecision, PaymentReview, ReviewActivity, ReviewMode, Snapshot, WorkspaceActivity, WorkspaceDocument,
} from "../shared/contracts.ts";
import type { LocalizedText } from "../shared/language.ts";
import { demoDocument, demoStatement, grant as starterGrant, paymentDemoDocument } from "./demo.ts";
import { activeRule, applicableRules, checkExpense, checkMovement, invoiceCategoryProposal, matchingInvoices } from "./domain/assessment.ts";
import type { ReviewInput } from "./domain/assessment.ts";
import { mergeStatement, parseStatement } from "./domain/csv.ts";
import type { BankRecord } from "./domain/csv.ts";
import { documentEvidence, evidenceRef, indexDocuments, invoiceNumber, putDocument } from "./domain/documents.ts";
import type { InvoiceSource, SourceDocument } from "./domain/documents.ts";
import { InputError } from "./domain/errors.ts";
import { paymentCandidates, referencesInvoice, reviewPaymentOptions } from "./domain/payments.ts";
import { createReviewRuntime } from "./mozaik/runtime.ts";
import { primaryProjectId, sampleFixture } from "./sampleProjects.ts";

interface CaseRecord {
  sourceKey: string;
  rule: ExpenseReviewState["rule"];
  usedBeforeMinor: number;
  invoiceSelection?: InvoiceSelection;
  view: CaseView;
}

interface InvoiceSelection {
  evidenceId?: string;
  confirmedCategory?: ReviewInput["confirmedCategory"];
}

interface State {
  rows: Map<string, BankRecord>;
  documents: Map<string, SourceDocument>;
  cases: Map<string, CaseRecord>;
  evidence: Map<string, Evidence>;
  payments: Map<string, PaymentRecord>;
  demoLoaded: boolean;
}

interface PaymentRecord {
  sourceKey: string;
  decision?: string[];
  view: PaymentReview;
}

interface SampleSeed {
  rows: BankRecord[];
  documents: SourceDocument[];
  titles: Record<string, LocalizedText>;
}

export interface WorkspaceOptions {
  id?: string;
  grant?: Grant;
  sample?: SampleSeed;
  ai?: { runner: InferenceRunner; model: string };
}

interface RevisionRef {
  id: string;
  revision: string;
}

interface ReviewOptions {
  retry?: { id: string; mode: ReviewMode };
  document?: SourceDocument;
  invoiceSelection?: { id: string; selection: InvoiceSelection };
  paymentDecision?: { invoiceId: string; transactionIds: string[] };
}

function emptyState(): State {
  return { rows: new Map(), documents: new Map(), cases: new Map(), evidence: new Map(), payments: new Map(), demoLoaded: false };
}

function expenseSources(input: ReviewInput, activity?: ReviewActivity | null) {
  const { bank, invoices, rules } = input;
  const matches = matchingInvoices(bank.transaction, invoices);
  const match = matches.length === 1 ? matches[0] : undefined;
  const proposal = match && invoiceCategoryProposal(activity, match.evidence.id);
  const confirmed = match && input.confirmedCategory?.evidenceId === match.evidence.id ? input.confirmedCategory : undefined;
  const category = proposal?.category ?? confirmed?.category ?? match?.invoice.category ?? null;
  const active = category ? activeRule(rules, category, bank.transaction.date) : undefined;
  const rule = active ? {
    source: evidenceRef(active.evidence), allowed: active.rule.allowed, limitMinor: active.rule.limitMinor,
  } : null;
  const ruleIds = match && !category
    ? categories.map(item => activeRule(rules, item, bank.transaction.date)?.evidence.id)
    : [rule?.source.id];
  const sourceKey = JSON.stringify([bank.evidence.id, invoices.map(source => [source.evidence.id, source.assignment?.amountMinor]), ruleIds]);
  return { sourceKey, category, rule };
}

function assessmentKey({ invoiceReview, ...assessment }: CaseView["assessment"]) {
  const review = invoiceReview?.kind === "category" ? {
    ...invoiceReview, proposal: { evidenceId: invoiceReview.proposal.evidenceId, category: invoiceReview.proposal.category },
  } : invoiceReview;
  return JSON.stringify([assessment, review]);
}

const today = () => new Date().toISOString().slice(0, 10);

function caseTitle({ title, titleEn }: CaseView): LocalizedText {
  return [title, titleEn ?? title];
}

export class Workspace {
  private data = emptyState();
  private localRuntime = createReviewRuntime();
  private aiRuntime?: ReturnType<typeof createReviewRuntime>;
  private previous: Promise<void> = Promise.resolve();
  private timestamps = new Map<string, string>();
  private originals = new Map<string, Buffer>();
  private events: WorkspaceActivity[] = [];
  readonly id: string;
  readonly grant: Grant;

  constructor(private readonly options: WorkspaceOptions = {}) {
    this.id = options.id ?? "starter";
    this.grant = options.grant ?? starterGrant;
  }

  private enqueue<T>(operation: () => T | Promise<T>): Promise<T> {
    const result = this.previous.then(operation);
    this.previous = result.then(() => undefined, () => undefined);
    return result;
  }

  private get aiReviewer() {
    return this.options.ai && (this.aiRuntime ??= createReviewRuntime(this.options.ai));
  }

  get outflowMinor() {
    return [...this.data.rows.values()].reduce((sum, { transaction }) => sum
      + (transaction.direction === "outflow" ? transaction.amountMinor : 0), 0);
  }

  snapshot(): Snapshot {
    const cases = [...this.data.cases.values()].map(({ view }) => view);
    const totals = { inflowMinor: 0, outflowMinor: 0, approvedMinor: 0, draftMinor: 0 };
    for (const { transaction, assessment, confirmed } of cases) {
      if (transaction.direction === "inflow") totals.inflowMinor += transaction.amountMinor;
      else {
        totals.outflowMinor += transaction.amountMinor;
        if (assessment.status === "approved") {
          totals.approvedMinor += transaction.amountMinor;
          if (confirmed) totals.draftMinor += transaction.amountMinor;
        }
      }
    }
    return {
      grant: this.grant, projectId: this.id, cases, totals, demoLoaded: this.data.demoLoaded,
      documents: this.documentList(), limits: this.limits(cases), activity: this.events,
      paymentReviews: [...this.data.payments.values()].map(record => record.view),
      ai: { available: Boolean(this.options.ai), model: this.options.ai?.model ?? null },
    };
  }

  private documentList(): WorkspaceDocument[] {
    const statements = new Map<string, WorkspaceDocument>();
    for (const { evidence, transaction } of this.data.rows.values()) {
      const { fileName } = evidence;
      const document = statements.get(fileName);
      if (document) {
        document.evidence.push(evidenceRef(evidence));
      } else {
        statements.set(fileName, {
          id: `statement:${fileName}`, title: "Bankovni izvod", titleEn: "Bank statement", fileName, kind: "bank",
          addedOn: this.timestamps.get(`statement:${fileName}`) ?? transaction.date,
          evidence: [evidenceRef(evidence)],
        });
      }
    }
    const documents = [...this.data.documents.values()].map(document => ({
      id: document.id, title: document.title, kind: document.kind,
      fileName: document.fileName ?? `${document.id}.json`,
      addedOn: this.timestamps.get(document.id) ?? this.grant.periodStart,
      evidence: documentEvidence(document).map(evidenceRef),
    }));
    return [...documents, ...statements.values()].sort((a, b) => b.addedOn.localeCompare(a.addedOn));
  }

  private limits(cases: CaseView[]): LimitView[] {
    const { rules } = indexDocuments(this.data.documents);
    const categories = [...new Set(rules.filter(source => source.replacesAnchorId === null).map(source => source.rule.category))];
    return categories.flatMap(category => {
      const related = cases.filter(item => item.assessment.category === category);
      const latest = related.at(-1)?.transaction.date ?? this.grant.periodEnd;
      const source = activeRule(rules, category, latest);
      if (!source) return [];
      return [{
        category, limitMinor: source.rule.limitMinor, allowed: source.rule.allowed, source: evidenceRef(source.evidence),
        usedMinor: related.reduce((sum, item) => sum + item.transaction.amountMinor, 0),
      }];
    });
  }

  getEvidence(id: string): Evidence {
    const evidence = this.data.evidence.get(id);
    if (!evidence) throw new InputError(["Dokaz nije pronađen.", "Evidence not found."], 404);
    return evidence;
  }

  evidenceDocument(id: string) {
    const focus = this.getEvidence(id);
    const document = this.documentList().find(item => item.evidence.some(reference => reference.id === id));
    const evidence = document?.evidence.map(reference => this.getEvidence(reference.id)) ?? [focus];
    return {
      title: document?.title ?? focus.fileName, titleEn: document?.titleEn, fileName: focus.fileName, evidence,
      original: document && this.originals.get(document.id),
    };
  }

  loadDemo(): Promise<Snapshot> {
    return this.enqueue(async () => {
      if (this.data.demoLoaded) return this.snapshot();
      if (!this.options.sample && this.id !== "starter") {
        throw new InputError(["Ovaj projekat nema demo podatke.", "This project has no demo data."], 404);
      }
      const initialDocuments = this.options.sample?.documents ?? [demoDocument("ugovor"), demoDocument("racun-oprema")];
      const documents = initialDocuments.reduce(putDocument, this.data.documents);
      const initialRows = this.options.sample?.rows ?? parseStatement(demoStatement());
      const rows = mergeStatement(this.data.rows, initialRows);
      const staged = await this.reviewSources(rows, documents, true);
      const seeded = new Set(this.options.sample ? initialRows.map(row => row.transaction.id) : ["TX-002"]);
      for (const [id, record] of staged.cases) {
        if (seeded.has(id) && record.view.assessment.status === "approved" && !record.view.excluded) {
          staged.cases.set(id, { ...record, view: { ...record.view, confirmed: true } });
        }
      }
      for (const document of initialDocuments) {
        const day = document.kind === "invoice" ? document.issuedOn
          : document.kind === "amendment" ? document.rules[0].validFrom : this.grant.periodStart;
        if (!this.timestamps.has(document.id)) this.timestamps.set(document.id, day);
      }
      for (const { evidence, transaction } of initialRows) {
        const key = `statement:${evidence.fileName}`;
        const current = this.timestamps.get(key);
        if (!current || transaction.date > current) this.timestamps.set(key, transaction.date);
      }
      this.data = staged;
      if (this.id === primaryProjectId && !this.events.length) this.seedActivity();
      return this.snapshot();
    });
  }

  private seedActivity() {
    const now = Date.now();
    this.log("document", ["Dodat je aneks ugovora", "Agreement amendment added"], "Aneks_1.pdf",
      { documentId: "A-1", timestamp: now - 60 * 60_000 });
    this.log("review", ["Ponovna provera – poslovni ručak", "Business lunch reviewed again"],
      ["Ažuriran status: Limit prekoračen", "Status updated to Over limit"], { caseId: "ZJ-001", timestamp: now - 24 * 60_000 });
    this.log("document", ["Dodat je novi račun", "New invoice added"], "Račun_RG-125.pdf",
      { documentId: "RG-125", timestamp: now - 10 * 60_000 });
  }

  private log(kind: WorkspaceActivity["kind"], [title, titleEn]: LocalizedText, description: string | LocalizedText,
    target: Pick<WorkspaceActivity, "documentId" | "caseId"> & { timestamp?: number } = {}) {
    const [descriptionSr, descriptionEn] = typeof description === "string" ? [description] : description;
    this.events = [{
      id: randomUUID(), kind, title, titleEn, description: descriptionSr, descriptionEn, timestamp: Date.now(), ...target,
    }, ...this.events].slice(0, 40);
  }

  importStatement(text: string, fileName?: string) {
    return this.enqueue(async () => {
      const imported = parseStatement(text, fileName);
      const rows = mergeStatement(this.data.rows, imported);
      const added = rows.size - this.data.rows.size;
      if (added) {
        this.data = await this.reviewSources(rows, this.data.documents, this.data.demoLoaded);
        const name = imported[0].evidence.fileName;
        const documentId = `statement:${name}`;
        this.timestamps.set(documentId, today());
        this.log("document", ["Dodat je bankovni izvod", "Bank statement added"], name, { documentId });
      }
      return { added, snapshot: this.snapshot() };
    });
  }

  addFixture(id: DemoDocument) {
    if (this.id === paymentDemoProjectId) {
      const fixture = paymentDemoDocuments.find(item => item === id);
      if (fixture) return this.addDocument(paymentDemoDocument(fixture));
    }
    if (this.id === "starter" || this.id === primaryProjectId) {
      const fixture = originalDemoDocuments.find(item => item === id);
      if (fixture) return this.addDocument(this.id === "starter" ? demoDocument(fixture) : sampleFixture(fixture));
    }
    throw new InputError(["Ovaj projekat nema taj demo dokument.", "This demo document is not available for the current project."], 404);
  }

  addDocument(document: SourceDocument, original?: Buffer): Promise<DocumentImportResult> {
    return this.enqueue(async () => {
      const documents = putDocument(this.data.documents, document);
      if (documents.size === this.data.documents.size) {
        return { ...this.snapshot(), documentImport: { added: false, reviewedCaseIds: [] } };
      }

      const staged = await this.reviewSources(this.data.rows, documents, this.data.demoLoaded, { document });
      const reviewed = [...staged.cases.values()].filter(({ view }) =>
        view.documentReview && view.documentReview !== this.data.cases.get(view.transaction.id)?.view.documentReview);
      this.data = staged;
      if (original) this.originals.set(document.id, original);
      this.timestamps.set(document.id, today());
      const title = {
        invoice: ["Dodat je novi račun", "New invoice added"],
        agreement: ["Dodat je ugovor", "Agreement added"],
        amendment: ["Dodat je aneks ugovora", "Agreement amendment added"],
      } as const;
      this.log("document", title[document.kind], document.fileName ?? `${document.id}.json`, { documentId: document.id });
      const first = reviewed[0]?.view;
      if (first) {
        const description: LocalizedText = reviewed.length === 1 ? caseTitle(first)
          : [`Ponovo provereni troškovi (${reviewed.length})`, `Expenses reviewed again (${reviewed.length})`];
        this.log("review", ["Automatska provera posle uvoza", "Automatic review after import"], description, { caseId: first.transaction.id });
      }
      return {
        ...this.snapshot(),
        documentImport: { added: true, reviewedCaseIds: reviewed.map(({ view }) => view.transaction.id) },
      };
    });
  }

  recheck(id: string, mode: ReviewMode): Promise<Snapshot> {
    return this.enqueue(async () => {
      const record = this.requireCase(id);
      if (!record.view.activity) throw new InputError(["Ova transakcija nije predmet provere troška.", "This transaction is not eligible for expense review."], 409);
      if (mode === "ai" && !this.options.ai) throw new InputError(["Uključi AI režim i podesi API ključ na serveru.",
        "Enable AI mode and configure the API key on the server."], 409);
      this.data = await this.reviewSources(this.data.rows, this.data.documents, this.data.demoLoaded, { retry: { id, mode } });
      this.log("review", mode === "ai" ? ["Završena AI provera", "AI review completed"] : ["Završena lokalna provera", "Local review completed"],
        caseTitle(record.view), { caseId: id });
      return this.snapshot();
    });
  }

  resolveInvoice(id: string, decision: InvoiceDecision): Promise<Snapshot> {
    return this.enqueue(async () => {
      const record = this.requireCase(id, decision.revision);
      const review = record.view.assessment.invoiceReview;
      let selection: InvoiceSelection;
      if (decision.action === "select_invoice") {
        if (review?.kind !== "multiple" || !review.choices.some(choice => choice.evidence.id === decision.evidenceId)) {
          throw new InputError(["Izaberi jedan od prikazanih računa za ovu uplatu.",
            "Select one of the matching invoices for this payment."], 409);
        }
        const confirmed = record.invoiceSelection?.confirmedCategory;
        selection = {
          evidenceId: decision.evidenceId,
          confirmedCategory: confirmed?.evidenceId === decision.evidenceId ? confirmed : undefined,
        };
      } else {
        if (review?.kind !== "category" || review.state !== "confirm" || review.proposal.category !== decision.category
          || review.invoice.id !== decision.evidenceId) {
          throw new InputError(["Potvrdi aktuelni predlog kategorije sa dokazima.",
            "Confirm the current category proposal with its evidence."], 409);
        }
        selection = {
          ...record.invoiceSelection,
          confirmedCategory: { evidenceId: decision.evidenceId, category: decision.category },
        };
      }
      this.data = await this.reviewSources(this.data.rows, this.data.documents, this.data.demoLoaded, {
        invoiceSelection: { id, selection },
        retry: decision.action === "select_invoice" ? { id, mode: this.options.ai ? "ai" : "local" } : undefined,
      });
      this.log("review", decision.action === "select_invoice" ? ["Potvrđen račun za uplatu", "Invoice confirmed for payment"]
        : ["Potvrđena kategorija troška", "Expense category confirmed"], caseTitle(record.view), { caseId: id });
      return this.snapshot();
    });
  }

  resolvePayment(invoiceId: string, decision: PaymentDecision): Promise<Snapshot> {
    return this.enqueue(async () => {
      const review = this.data.payments.get(invoiceId)?.view;
      if (!review || review.revision !== decision.revision || review.status === "linked") {
        throw new InputError(["Otvori aktuelni pregled uplata za ovaj račun.", "Open the current payment review for this invoice."], 409);
      }
      const { transactionIds } = decision;
      const candidate = review.candidates.find(item => item.id === transactionIds[0]);
      const full = transactionIds.length === 1 && candidate?.amountMinor === review.amountMinor;
      const selected = new Set(transactionIds);
      const installments = review.installmentIds.length >= 2 && selected.size === transactionIds.length
        && selected.size === review.installmentIds.length && review.installmentIds.every(id => selected.has(id));
      if (!full && !installments) {
        throw new InputError(["Izaberi jednu uplatu celog iznosa ili sve ponuđene rate koje pokrivaju račun.",
          "Select one payment for the full amount or all suggested instalments covering the invoice."], 409);
      }

      const selectedIds = installments ? review.installmentIds : transactionIds;
      this.data = await this.reviewSources(this.data.rows, this.data.documents, this.data.demoLoaded, {
        paymentDecision: { invoiceId, transactionIds: selectedIds },
      });
      this.log("review", installments ? ["Potvrđeno plaćanje na rate", "Payment in instalments confirmed"]
        : ["Uplata je potvrđena za račun", "Payment confirmed for invoice"], review.invoiceNumber, { caseId: selectedIds[0] });
      return this.snapshot();
    });
  }

  confirm(id: string, revision: string): Promise<Snapshot> {
    return this.enqueue(() => {
      const record = this.requireEligible({ id, revision });
      this.data.cases.set(id, { ...record, view: { ...record.view, confirmed: true, excluded: false } });
      if (!record.view.confirmed) this.log("draft", ["Trošak je uvršten u nacrt", "Expense added to draft"], caseTitle(record.view), { caseId: id });
      return this.snapshot();
    });
  }

  exclude(id: string, revision: string): Promise<Snapshot> {
    return this.enqueue(() => {
      const record = this.requireCase(id, revision);
      if (record.view.transaction.direction !== "outflow") throw new InputError(["Samo troškovi ulaze u nacrt.", "Only expenses can be included in the draft."], 409);
      this.data.cases.set(id, { ...record, view: { ...record.view, confirmed: false, excluded: true } });
      if (!record.view.excluded) this.log("draft", ["Trošak je izostavljen iz nacrta", "Expense excluded from draft"], caseTitle(record.view), { caseId: id });
      return this.snapshot();
    });
  }

  setDraft(entries: RevisionRef[]): Promise<Snapshot> {
    return this.enqueue(() => {
      const selected = new Set(entries.map(entry => {
        this.requireEligible(entry);
        return entry.id;
      }));
      for (const [id, record] of this.data.cases) {
        const confirmed = selected.has(id);
        if (record.view.confirmed !== confirmed || (confirmed && record.view.excluded)) {
          this.data.cases.set(id, { ...record, view: { ...record.view, confirmed, excluded: confirmed ? false : record.view.excluded } });
        }
      }
      return this.snapshot();
    });
  }

  saveNote(id: string, note: string): Promise<Snapshot> {
    return this.enqueue(() => {
      const record = this.requireCase(id);
      this.data.cases.set(id, { ...record, view: { ...record.view, note } });
      return this.snapshot();
    });
  }

  reset(): Promise<Snapshot> {
    return this.enqueue(() => {
      this.data = emptyState();
      this.timestamps = new Map();
      this.originals = new Map();
      this.events = [];
      this.localRuntime = createReviewRuntime();
      this.aiRuntime = undefined;
      return this.snapshot();
    });
  }

  private requireCase(id: string, revision?: string): CaseRecord {
    const record = this.data.cases.get(id);
    if (!record) throw new InputError(["Transakcija nije pronađena.", "Transaction not found."], 404);
    if (revision && record.view.revision !== revision) {
      throw new InputError(["Stavka je ponovo proverena. Otvori novu procenu pre potvrde.",
        "This expense has been reviewed again. Open the latest assessment before confirming."], 409);
    }
    return record;
  }

  private requireEligible({ id, revision }: RevisionRef) {
    const record = this.requireCase(id, revision);
    if (record.view.assessment.status !== "approved") {
      throw new InputError(["Samo usklađen trošak može da se doda u nacrt.", "Only expenses within the grant rules can be added to the draft."], 409);
    }
    return record;
  }

  private async linkPayments(
    rows: BankRecord[], invoices: InvoiceSource[], paymentDecision?: ReviewOptions["paymentDecision"],
  ) {
    const eligible = rows.filter(bank => !checkMovement(bank, this.grant));
    const payments = new Map<string, PaymentRecord>();
    const linked = new Map<string, InvoiceSource[]>();
    function link(id: string, source: InvoiceSource) {
      const entries = linked.get(id) ?? [];
      entries.push(source);
      linked.set(id, entries);
    }

    for (const source of invoices) {
      const { invoice, evidence } = source;
      const number = invoiceNumber(invoice);
      const candidates = paymentCandidates(invoice, eligible);
      if (invoice.transactionId && !candidates.some(({ transaction }) =>
        transaction.id !== invoice.transactionId && referencesInvoice(transaction.reference, number))) {
        link(invoice.transactionId, source);
        continue;
      }
      const sourceKey = JSON.stringify(candidates.map(row => row.transaction.id));
      const previous = this.data.payments.get(invoice.id);
      const unchanged = previous?.sourceKey === sourceKey;
      const currentDecision = paymentDecision?.invoiceId === invoice.id ? paymentDecision : undefined;
      const decision = currentDecision?.transactionIds ?? (unchanged ? previous.decision : undefined);
      const options = reviewPaymentOptions(invoice, candidates);
      const activity = unchanged ? previous.view.activity : !candidates.length ? undefined
        : await (this.aiReviewer ?? this.localRuntime).matchPayment({
          role: "payment_match", invoice: {
            id: invoice.id, invoiceNumber: invoice.invoiceNumber, transactionId: invoice.transactionId, amountMinor: invoice.amountMinor,
            currency: invoice.currency, party: invoice.party, issuedOn: invoice.issuedOn,
          }, invoiceEvidence: evidence, candidates,
        });
      const verified = candidates.find(row => activity?.runs[0]?.evidenceIds.includes(row.evidence.id));
      const selected = decision ?? (verified ? [verified.transaction.id] : []);
      const method = decision ? (decision.length > 1 ? "installments" : "manual") : verified ? "reference" : undefined;
      const view: PaymentReview = {
        invoiceId: invoice.id, invoiceNumber: number, invoice: evidenceRef(evidence), amountMinor: invoice.amountMinor,
        revision: unchanged && !currentDecision ? previous.view.revision : randomUUID(),
        status: selected.length ? "linked" : options.status,
        candidates: candidates.map(({ transaction, evidence }) => ({
          id: transaction.id, date: transaction.date, amountMinor: transaction.amountMinor, reference: transaction.reference,
          referenceMatches: referencesInvoice(transaction.reference, number), evidence: evidenceRef(evidence),
        })),
        selected, method, installmentIds: options.installmentIds, activity,
      };
      payments.set(invoice.id, { sourceKey, decision, view });
      for (const { transaction } of candidates) {
        if (selected.includes(transaction.id)) {
          link(transaction.id, { ...source, assignment: { transactionId: transaction.id, amountMinor: transaction.amountMinor } });
        }
      }
    }
    return { payments, linked };
  }

  private async reviewSources(
    rows: Map<string, BankRecord>,
    documents: Map<string, SourceDocument>,
    demoLoaded: boolean,
    { retry, document, invoiceSelection, paymentDecision }: ReviewOptions = {},
  ): Promise<State> {
    const index = indexDocuments(documents);
    const introduced = document ? documentEvidence(document).map(evidenceRef) : [];
    const introducedById = new Map(introduced.map(reference => [reference.id, reference]));
    const invoiceAnchor = document?.kind === "invoice" ? `document:${document.id}:${document.anchorId}` : null;
    const cases = new Map<string, CaseRecord>();
    const spent = new Map<Category, number>();
    const ordered = [...rows.values()].sort((a, b) => a.transaction.date.localeCompare(b.transaction.date)
      || (a.transaction.id < b.transaction.id ? -1 : a.transaction.id > b.transaction.id ? 1 : 0));
    const { linked, payments } = await this.linkPayments(ordered, index.invoices, paymentDecision);

    for (const bank of ordered) {
      const { transaction } = bank;
      const { id } = transaction;
      index.evidence.set(bank.evidence.id, bank.evidence);
      const movement = checkMovement(bank, this.grant);
      const previous = this.data.cases.get(id);
      const selection = invoiceSelection?.id === id ? invoiceSelection.selection : previous?.invoiceSelection;
      const invoices = movement ? [] : (linked.get(id) ?? []);
      const selected = selection?.evidenceId ? invoices.find(source => source.evidence.id === selection.evidenceId) : undefined;
      const input: ReviewInput = {
        bank,
        invoices: selected ? [selected] : invoices,
        rules: movement ? [] : applicableRules(index.rules, transaction.date),
        confirmedCategory: selection?.confirmedCategory,
      };
      const preview = expenseSources(input, previous?.view.activity);
      const sameSources = previous?.sourceKey === preview.sourceKey;
      const balanceChanged = previous && preview.rule?.allowed && preview.rule.limitMinor !== null
        && previous.usedBeforeMinor !== (preview.category ? spent.get(preview.category) ?? 0 : 0);
      const autoReview = document && previous && !movement && (!sameSources || balanceChanged);
      const explicitRetry = retry?.id === id;
      const useAi = (explicitRetry && retry.mode === "ai") || autoReview
        || (!sameSources && (paymentDecision?.transactionIds.includes(id) || invoices.some(source => source.assignment)));
      const runtime = (useAi && this.aiReviewer) || this.localRuntime;
      const cached = sameSources && !explicitRetry && !autoReview ? previous.view.activity : null;
      const activity = movement ? null : cached ?? await runtime.check(input);
      const { sourceKey, category, rule } = expenseSources(input, activity);
      const usedBeforeMinor = category ? spent.get(category) ?? 0 : 0;
      const assessment = movement ?? checkExpense(input, activity!, spent);
      const unchanged = previous?.sourceKey === sourceKey && assessmentKey(previous.view.assessment) === assessmentKey(assessment);
      const old = previous?.view;
      const history = activity && activity !== old?.activity
        ? [activity, ...(old?.history ?? [])].slice(0, 12) : (old?.history ?? []);
      const [title, titleEn] = this.options.sample?.titles[id] ?? [input.invoices[0]?.invoice.title ?? transaction.party];
      let documentReview = old?.documentReview;
      if (autoReview) {
        const relatedRule = input.rules.find(source => source.rule.category === category && introducedById.has(source.evidence.id));
        const anchor = invoiceAnchor ?? (rule && introducedById.has(rule.source.id) ? rule.source.id : relatedRule?.evidence.id);
        documentReview = {
          document: (anchor && introducedById.get(anchor)) || introduced[0],
          before: { status: previous.view.assessment.status, rule: previous.rule },
          after: { status: assessment.status, rule },
        };
      }
      cases.set(id, { sourceKey, rule, usedBeforeMinor, invoiceSelection: selection, view: {
        title, titleEn, transaction, assessment, activity, history,
        revision: unchanged ? previous.view.revision : randomUUID(),
        confirmed: unchanged ? previous.view.confirmed : false,
        excluded: old?.excluded ?? false,
        note: old?.note ?? "",
        documentReview,
      } });
    }

    return { rows, documents, cases, evidence: index.evidence, payments, demoLoaded };
  }
}
