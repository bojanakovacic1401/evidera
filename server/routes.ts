import { raw, Router } from "express";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { categories, maxInvoicePdfBytes, paymentDemoProjectId } from "../shared/contracts.ts";
import { readLanguage, translate } from "../shared/language.ts";
import type { LocalizedText } from "../shared/language.ts";
import { sourceIdSchema, maxTransactions } from "./domain/csv.ts";
import { documentRequestSchema, parseDocument } from "./domain/documents.ts";
import { InputError } from "./domain/errors.ts";
import { parseInvoicePdf } from "./domain/invoicePdf.ts";
import { maxAmountMinor } from "./domain/money.ts";
import { evidencePdf, reportPdf } from "./domain/pdf.ts";
import { reportCsv } from "./domain/report.ts";
import type { Projects } from "./projects.ts";
import type { Workspace } from "./workspace.ts";

const fileNameSchema = z.string().trim().min(1).max(160).regex(/^[^\u0000-\u001f]+$/);
const importSchema = z.strictObject({
  csvText: z.string().min(1).max(256_000),
  fileName: fileNameSchema.optional(),
});
const creationSchema = z.strictObject({
  title: z.string().trim().min(1).max(100),
  organization: z.string().trim().min(1).max(100),
  periodStart: z.iso.date(),
  periodEnd: z.iso.date(),
  budgetMinor: z.number().int().positive().max(maxAmountMinor),
}).refine(project => project.periodStart <= project.periodEnd);
const confirmSchema = z.strictObject({ revision: z.uuid() });
const draftSchema = z.strictObject({
  entries: z.array(z.strictObject({ id: sourceIdSchema, revision: z.uuid() })).max(maxTransactions),
});
const reviewSchema = z.strictObject({ mode: z.enum(["local", "ai"]) });
const noteSchema = z.strictObject({ note: z.string().trim().max(2000) });
const invoiceDecisionFields = { revision: z.uuid(), evidenceId: z.string().min(1).max(300) };
const invoiceDecisionSchema = z.discriminatedUnion("action", [
  z.strictObject({ ...invoiceDecisionFields, action: z.literal("select_invoice") }),
  z.strictObject({ ...invoiceDecisionFields, action: z.literal("confirm_category"), category: z.enum(categories) }),
]);
const paymentDecisionSchema = z.strictObject({
  revision: z.uuid(),
  transactionIds: z.array(sourceIdSchema).min(1).max(maxTransactions),
});

function body<S extends z.ZodType>(schema: S, value: unknown, message: LocalizedText): z.output<S> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new InputError(message);
  return parsed.data;
}

export function apiRoutes(projects: Projects) {
  const api = Router();
  api.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (req.method === "POST") {
      if (req.path === "/documents/pdf") {
        if (!req.is("application/pdf")) throw new InputError(["Pošalji PDF račun.", "Send the invoice as a PDF."], 415);
      } else if (!req.is("application/json")) {
        throw new InputError(["Pošalji zahtev kao JSON.", "Send the request as JSON."], 415);
      }
    }
    next();
  });

  api.get("/projects", (_req, res) => {
    res.json({ projects: projects.summaries(), defaultProjectId: projects.defaultProjectId });
  });

  api.post("/projects", (req, res) => {
    const input = body(creationSchema, req.body, ["Proveri naziv, organizaciju, budžet i datume projekta.",
      "Check the project name, organisation, budget and dates."]);
    res.status(201).json(projects.create(input));
  });

  api.use(async (req, res, next) => {
    res.locals.workspace = await projects.workspace(req.query.project);
    next();
  });

  api.get("/snapshot", (_req, res) => {
    res.json((res.locals.workspace as Workspace).snapshot());
  });

  api.post("/demo/load", async (_req, res) => {
    res.json(await (res.locals.workspace as Workspace).loadDemo());
  });

  api.post("/demo/reset", async (_req, res) => {
    res.json(await (res.locals.workspace as Workspace).reset());
  });

  api.get("/demo/invoice.pdf", (_req, res) => {
    if ((res.locals.workspace as Workspace).id !== paymentDemoProjectId) {
      throw new InputError(["Ovaj projekat nema taj demo dokument.", "This demo document is not available for the current project."], 404);
    }
    res.download(fileURLToPath(new URL("../data/demo-racun-BM-401.pdf", import.meta.url)));
  });

  api.post("/statement/import", async (req, res) => {
    const payload = body(importSchema, req.body, ["Zahtev mora da sadrži CSV izvod i opciono naziv fajla.",
      "The request must include a CSV statement and may include a file name."]);
    res.json(await (res.locals.workspace as Workspace).importStatement(payload.csvText, payload.fileName));
  });

  api.post("/documents", async (req, res) => {
    const input = body(documentRequestSchema, req.body, ["Pošalji ID demo dokumenta ili strukturirani JSON dokument.",
      "Send a demo document ID or a structured JSON document."]);
    const workspace = res.locals.workspace as Workspace;
    res.json(await ("fixtureId" in input ? workspace.addFixture(input.fixtureId) : workspace.addDocument(parseDocument(input.document))));
  });

  api.post("/documents/pdf", raw({ type: "application/pdf", limit: maxInvoicePdfBytes, inflate: false }), async (req, res) => {
    const fileName = body(fileNameSchema, req.query.fileName, ["Naziv PDF računa nije ispravan.", "The invoice PDF filename is invalid."]);
    if (!Buffer.isBuffer(req.body)) throw new InputError(["Izaberi PDF račun.", "Choose an invoice PDF."]);
    const document = await parseInvoicePdf(req.body, fileName);
    res.json(await (res.locals.workspace as Workspace).addDocument(document, req.body));
  });

  api.post("/documents/:id/payment-decision", async (req, res) => {
    const decision = body(paymentDecisionSchema, req.body, ["Izaberi uplatu sa aktuelnog pregleda računa.",
      "Choose a payment from the current invoice review."]);
    res.json(await (res.locals.workspace as Workspace).resolvePayment(req.params.id, decision));
  });

  api.get("/evidence/:id", (req, res) => {
    res.json((res.locals.workspace as Workspace).getEvidence(req.params.id));
  });

  api.get("/evidence/:id/pdf", (req, res) => {
    const language = readLanguage(req.query.lang);
    const { title, titleEn, fileName, evidence, original } = (res.locals.workspace as Workspace).evidenceDocument(req.params.id);
    res.type("application/pdf").set("Content-Disposition", "inline");
    if (original) {
      res.send(original);
      return;
    }
    evidencePdf(translate(language, title, titleEn), fileName, evidence, res, language);
  });

  api.post("/cases/:id/confirm", async (req, res) => {
    const { revision } = body(confirmSchema, req.body, ["Potvrda mora da sadrži aktuelnu reviziju.",
      "The confirmation must include the current revision."]);
    res.json(await (res.locals.workspace as Workspace).confirm(req.params.id, revision));
  });

  api.post("/cases/:id/exclude", async (req, res) => {
    const { revision } = body(confirmSchema, req.body, ["Odluka mora da sadrži aktuelnu reviziju.",
      "The decision must include the current revision."]);
    res.json(await (res.locals.workspace as Workspace).exclude(req.params.id, revision));
  });

  api.post("/cases/:id/review", async (req, res) => {
    const { mode } = body(reviewSchema, req.body, ["Izaberi lokalnu ili AI proveru.", "Choose local or AI review."]);
    res.json(await (res.locals.workspace as Workspace).recheck(req.params.id, mode));
  });

  api.post("/cases/:id/invoice-decision", async (req, res) => {
    const decision = body(invoiceDecisionSchema, req.body, ["Pošalji odluku o računu i trenutnu reviziju troška.",
      "Send an invoice decision and the current expense revision."]);
    res.json(await (res.locals.workspace as Workspace).resolveInvoice(req.params.id, decision));
  });

  api.post("/cases/:id/note", async (req, res) => {
    const { note } = body(noteSchema, req.body, ["Napomena može da ima do 2.000 znakova.", "Notes can contain up to 2,000 characters."]);
    res.json(await (res.locals.workspace as Workspace).saveNote(req.params.id, note));
  });

  api.post("/report/draft", async (req, res) => {
    const { entries } = body(draftSchema, req.body, ["Nacrt mora da sadrži ID i reviziju svake izabrane stavke.",
      "The draft must include the ID and revision of each selected expense."]);
    res.json(await (res.locals.workspace as Workspace).setDraft(entries));
  });

  api.get("/report.csv", (_req, res) => {
    res.attachment("evidera-nacrt.csv").type("text/csv").send(reportCsv((res.locals.workspace as Workspace).snapshot()));
  });

  api.get("/report.pdf", (req, res) => {
    const language = readLanguage(req.query.lang);
    res.attachment(translate(language, "evidera-nacrt.pdf", "evidera-draft.pdf")).type("application/pdf");
    reportPdf((res.locals.workspace as Workspace).snapshot(), res, language);
  });

  api.use((_req, _res) => {
    throw new InputError(["API ruta nije pronađena.", "API route not found."], 404);
  });
  return api;
}
