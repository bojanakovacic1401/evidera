import { z } from "zod";
import { categories, demoDocuments } from "../../shared/contracts.ts";
import type { Evidence, EvidenceRef } from "../../shared/contracts.ts";
import { sourceIdSchema } from "./csv.ts";
import { InputError } from "./errors.ts";
import { maxAmountMinor } from "./money.ts";

const pageSchema = z.strictObject({
  page: z.number().int().min(1).max(200),
  anchors: z.array(z.strictObject({
    id: sourceIdSchema,
    text: z.string().trim().min(1).max(2_000),
  })).min(1).max(30),
});

const documentFields = {
  id: sourceIdSchema,
  title: z.string().trim().min(1).max(160),
  fileName: z.string().trim().min(1).max(160).regex(/^[^\u0000-\u001f]+$/).optional(),
  pages: z.array(pageSchema).min(1).max(20),
};

const ruleFields = {
  category: z.enum(categories),
  validFrom: z.iso.date(),
  validTo: z.iso.date(),
  allowed: z.boolean(),
  limitMinor: z.number().int().min(0).max(maxAmountMinor).nullable(),
  anchorId: sourceIdSchema,
};

const invoiceSchema = z.strictObject({
  ...documentFields,
  kind: z.literal("invoice"),
  transactionId: sourceIdSchema.nullish(),
  invoiceNumber: z.string().trim().min(1).max(80).regex(/^[^\u0000-\u001f]+$/).optional(),
  issuedOn: z.iso.date(),
  party: z.string().trim().min(1).max(160),
  amountMinor: z.number().int().positive().max(maxAmountMinor),
  currency: z.literal("RSD"),
  category: z.enum(categories).nullish(),
  anchorId: sourceIdSchema,
});

const agreementSchema = z.strictObject({
  ...documentFields,
  kind: z.literal("agreement"),
  rules: z.array(z.strictObject(ruleFields)).min(1).max(30),
});

const amendmentSchema = z.strictObject({
  ...documentFields,
  kind: z.literal("amendment"),
  agreementId: sourceIdSchema,
  rules: z.array(z.strictObject({ ...ruleFields, replacesAnchorId: sourceIdSchema })).min(1).max(30),
});

const documentSchema = z.discriminatedUnion("kind", [invoiceSchema, agreementSchema, amendmentSchema]);
export const documentRequestSchema = z.union([
  z.strictObject({ fixtureId: z.enum(demoDocuments) }),
  z.strictObject({ document: z.unknown() }),
]);

export type SourceDocument = z.infer<typeof documentSchema>;
export type Invoice = z.infer<typeof invoiceSchema>;
export type Rule = z.infer<typeof agreementSchema>["rules"][number];

export interface InvoiceSource {
  invoice: Invoice;
  evidence: Evidence;
  assignment?: { transactionId: string; amountMinor: number };
}

export interface RuleSource {
  rule: Rule;
  evidence: Evidence;
  replacesAnchorId: string | null;
}

export function normalizeParty(party: string): string {
  return party.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("sr-Latn");
}

export function invoiceNumber(invoice: Pick<Invoice, "id" | "invoiceNumber">): string {
  return invoice.invoiceNumber ?? invoice.id;
}

function sameInvoice(left: Invoice, right: Invoice) {
  const number = (invoice: Invoice) => invoiceNumber(invoice).normalize("NFC").toLocaleUpperCase("sr-Latn");
  return left.issuedOn.slice(0, 4) === right.issuedOn.slice(0, 4)
    && normalizeParty(left.party) === normalizeParty(right.party) && number(left) === number(right);
}

export function parseDocument(value: unknown): SourceDocument {
  const parsed = documentSchema.safeParse(value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path.join(".");
    throw new InputError(path
      ? [`Polje ${path} u dokumentu nije ispravno.`, `The document field ${path} is invalid.`]
      : ["Dokument ima neispravan format.", "The document format is invalid."]);
  }

  const document = parsed.data;
  const pageNumbers = new Set<number>();
  const anchorIds = new Set<string>();
  for (const { page, anchors } of document.pages) {
    if (pageNumbers.has(page)) throw new InputError([`Strana ${page} je navedena više puta.`, `Page ${page} is listed more than once.`]);
    pageNumbers.add(page);
    for (const anchor of anchors) {
      if (anchorIds.has(anchor.id)) throw new InputError([`Oznaka ${anchor.id} nije jedinstvena.`, `Reference ${anchor.id} is not unique.`]);
      anchorIds.add(anchor.id);
    }
  }
  const rules = document.kind === "invoice" ? [] : document.rules;
  const references = document.kind === "invoice" ? [document.anchorId] : rules.map(rule => rule.anchorId);
  if (references.some(id => !anchorIds.has(id))) throw new InputError(["Navedena oznaka ne postoji u dokumentu.", "The referenced section does not exist."]);
  if (new Set(references).size !== references.length) throw new InputError(["Svako pravilo mora da ima svoju oznaku.", "Each rule must have its own reference."]);
  if (rules.some(rule => rule.validTo < rule.validFrom)) throw new InputError(["Period važenja pravila nije ispravan.", "The rule's effective dates are invalid."]);
  return document;
}

export function putDocument(documents: Map<string, SourceDocument>, document: SourceDocument) {
  const next = new Map(documents);
  const existing = documents.get(document.id);
  if (existing) {
    if (JSON.stringify(existing) !== JSON.stringify(document)) {
      throw new InputError([`Dokument ${document.id} već postoji sa drugačijim sadržajem.`,
        `Document ${document.id} already exists with different content.`], 409);
    }
    return next;
  }
  if (document.kind === "invoice" && [...documents.values()].some(item => item.kind === "invoice" && sameInvoice(item, document))) {
    const number = invoiceNumber(document);
    throw new InputError([`Račun ${number} ovog dobavljača već postoji. Otvori ga u Dokumentima da proveriš uplate.`,
      `Invoice ${number} for this supplier already exists. Open it in Documents to review its payments.`], 409);
  }

  if (document.kind === "agreement" && [...documents.values()].some(item => item.kind === "agreement")) {
    throw new InputError(["Grant već ima osnovni ugovor. Za izmenu dodaj aneks.",
      "The grant already has an agreement. Add an amendment to change it."], 409);
  }
  if (document.kind === "amendment") {
    const agreement = documents.get(document.agreementId);
    if (agreement?.kind !== "agreement") throw new InputError(["Prvo dodaj ugovor na koji se aneks odnosi.",
      "Add the agreement that this amendment refers to first."], 409);
    for (const rule of document.rules) {
      const base = agreement.rules.find(r => r.anchorId === rule.replacesAnchorId && r.category === rule.category);
      if (!base) throw new InputError([`U ugovoru nema odredbe ${rule.replacesAnchorId} za tu kategoriju.`,
        `The agreement does not contain clause ${rule.replacesAnchorId} for this category.`]);
    }
  }

  next.set(document.id, document);
  return next;
}

export function documentEvidence(document: SourceDocument): Evidence[] {
  return document.pages.flatMap(({ page, anchors }) => anchors.map(anchor => ({
    id: `document:${document.id}:${anchor.id}`,
    kind: document.kind,
    fileName: document.fileName ?? `${document.id}.json`,
    location: `Strana ${page} · ${anchor.id}`,
    locationEn: `Page ${page} · ${anchor.id}`,
    text: anchor.text,
  })));
}

export function evidenceRef({ text: _text, ...reference }: Evidence): EvidenceRef {
  return reference;
}

export function indexDocuments(documents: Map<string, SourceDocument>) {
  const invoices: InvoiceSource[] = [];
  const rules: RuleSource[] = [];
  const evidence = new Map<string, Evidence>();
  for (const document of documents.values()) {
    const anchors = documentEvidence(document);
    for (const anchor of anchors) evidence.set(anchor.id, anchor);
    // parseDocument has already verified that every referenced anchor exists.
    function at(id: string): Evidence {
      const anchor = evidence.get(`document:${document.id}:${id}`);
      if (!anchor) throw new Error(`Missing parsed anchor ${id}`);
      return anchor;
    }
    if (document.kind === "invoice") {
      invoices.push({ invoice: document, evidence: at(document.anchorId) });
      continue;
    }
    for (const rule of document.rules) {
      const replacesAnchorId = "replacesAnchorId" in rule ? String(rule.replacesAnchorId) : null;
      rules.push({ rule, evidence: at(rule.anchorId), replacesAnchorId });
    }
  }
  return { invoices, rules, evidence };
}
