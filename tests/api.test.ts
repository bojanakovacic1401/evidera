import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import PDFDocument from "pdfkit";
import { paymentDemoProjectId } from "../shared/contracts.ts";
import type { Snapshot } from "../shared/contracts.ts";
import { createApp } from "../server/app.ts";
import { demoStatement } from "../server/demo.ts";

test("runs the demo through HTTP from missing invoice to evidence-backed CSV", async context => {
  const server = createApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  context.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const url = `http://127.0.0.1:${address.port}/api`;
  const get = (path: string) => fetch(url + path);
  const post = (path: string, body: unknown = {}) => fetch(url + path, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });

  async function snapshot(response: Response): Promise<Snapshot> {
    assert.equal(response.status, 200);
    return response.json() as Promise<Snapshot>;
  }
  function lunch(result: Snapshot) {
    const item = result.cases.find(c => c.transaction.id === "TX-003");
    assert.ok(item);
    return item;
  }

  assert.equal((await snapshot(await get("/snapshot"))).cases.length, 0);
  const initial = await snapshot(await post("/demo/load"));
  const pending = lunch(initial);
  assert.deepEqual(initial.totals, {
    inflowMinor: 20_000_000, outflowMinor: 4_800_000, approvedMinor: 3_000_000, draftMinor: 3_000_000,
  });
  assert.equal(pending.assessment.status, "needs_review");
  assert.deepEqual(pending.assessment.invoiceReview, { kind: "missing" });
  assert.equal(pending.assessment.reasonEn, "The invoice for this payment is missing.");
  assert.equal(pending.activity?.runs.length, 3);
  assert.equal(new Set(pending.activity?.runs.map(run => run.loopId)).size, 3);
  assert.ok((pending.activity?.overlapMs ?? 0) > 0);
  assert.equal(lunch(await snapshot(await post("/demo/load"))).revision, pending.revision);
  assert.equal((await post("/cases/TX-003/confirm", { revision: pending.revision })).status, 409);

  const evidenceResponse = await get("/evidence/bank%3ATX-003");
  assert.equal(evidenceResponse.status, 200);
  const bank = await evidenceResponse.json();
  assert.equal(bank.location, "Red 4");
  assert.match(bank.text, /18000\.00,RSD,Bistro Most/);
  assert.equal((await get("/evidence/unknown")).status, 404);

  const imported = await post("/statement/import", { csvText: demoStatement() });
  assert.equal(imported.status, 200);
  assert.equal((await imported.json()).added, 0);
  const badStatement = await post("/statement/import", { csvText: "bad" });
  assert.equal(badStatement.status, 400);
  assert.match((await badStatement.json()).errorEn, /Use the CSV header/);
  assert.equal((await post("/documents", { fixtureId: "../../other" })).status, 400);

  const withInvoice = await snapshot(await post("/documents", { fixtureId: "racun-rucak" }));
  const overLimit = lunch(withInvoice);
  assert.equal(overLimit.assessment.status, "over_limit");
  assert.equal(overLimit.assessment.calculation?.overMinor, 800_000);
  assert.deepEqual(overLimit.assessment.evidence.map(item => item.kind), ["bank", "invoice", "agreement"]);

  const late = lunch(await snapshot(await post("/documents", { fixtureId: "aneks-kasniji" })));
  assert.equal(late.revision, overLimit.revision);
  assert.equal(late.assessment.calculation?.overMinor, 800_000);

  const withAnnex = await snapshot(await post("/documents", { fixtureId: "aneks-vazeci" }));
  const approved = lunch(withAnnex);
  assert.equal(approved.assessment.status, "approved");
  assert.equal(approved.assessment.calculation?.remainingMinor, 200_000);
  assert.equal(approved.assessment.evidence.at(-1)?.kind, "amendment");
  assert.equal(withAnnex.totals.draftMinor, 3_000_000);
  assert.equal((await post("/cases/TX-003/confirm", { revision: late.revision })).status, 409);

  const confirmed = await snapshot(await post("/cases/TX-003/confirm", { revision: approved.revision }));
  assert.equal(confirmed.totals.draftMinor, 4_800_000);
  const response = await get("/report.csv");
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-disposition") ?? "", /evidera-nacrt\.csv/);
  const csv = await response.text();
  assert.match(csv, /TX-002.*30000\.00/);
  assert.match(csv, /TX-003.*18000\.00.*Red 4.*BM-114.*A-01/);
  assert.doesNotMatch(csv, /TX-001/);

  const englishPdf = await get("/report.pdf?lang=en");
  assert.equal(englishPdf.status, 200);
  assert.match(englishPdf.headers.get("content-disposition") ?? "", /evidera-draft\.pdf/);
  assert.ok((await englishPdf.text()).startsWith("%PDF"));

  assert.equal((await snapshot(await post("/demo/reset"))).cases.length, 0);
  assert.equal((await get("/evidence/bank%3ATX-003")).status, 404);
  await snapshot(await post("/demo/load"));
  assert.equal((await post("/cases/TX-003/confirm", { revision: approved.revision })).status, 409);

  for (const [fixtureId, declared] of [["racun-bez-kategorije", null], ["racun-pogresna-kategorija", "services"]] as const) {
    await snapshot(await post("/demo/reset"));
    await snapshot(await post("/demo/load"));
    const proposed = lunch(await snapshot(await post("/documents", { fixtureId })));
    const categoryReview = proposed.assessment.invoiceReview;
    assert.equal(proposed.assessment.status, "needs_review");
    assert.equal(proposed.assessment.calculation, null);
    assert.ok(categoryReview?.kind === "category");
    assert.equal(categoryReview.declared, declared);
    assert.equal(categoryReview.state, "confirm");
    assert.equal(categoryReview.proposal.category, "representation");
    assert.equal(categoryReview.clause?.id, "document:U-01:clan-4");
    const cited = await get("/evidence/" + encodeURIComponent(categoryReview.invoice.id));
    assert.ok((await cited.json()).text.includes(categoryReview.proposal.quote));

    const decision = {
      action: "confirm_category", revision: proposed.revision, evidenceId: categoryReview.invoice.id, category: "representation",
    };
    assert.equal((await post("/cases/TX-003/confirm", { revision: proposed.revision })).status, 409);
    assert.equal((await post("/cases/TX-003/invoice-decision", { ...decision, category: "services" })).status, 409);
    const classified = lunch(await snapshot(await post("/cases/TX-003/invoice-decision", decision)));
    assert.equal(classified.assessment.status, "over_limit");
    assert.equal(classified.assessment.category, "representation");
    assert.equal(classified.assessment.calculation?.overMinor, 800_000);
    assert.notEqual(classified.revision, proposed.revision);
    assert.equal((await post("/cases/TX-003/invoice-decision", decision)).status, 409);

    const withTwo = lunch(await snapshot(await post("/documents", { fixtureId: "racun-drugi" })));
    const options = withTwo.assessment.invoiceReview;
    assert.equal(withTwo.assessment.status, "needs_review");
    assert.ok(options?.kind === "multiple");
    assert.equal(options.choices.length, 2);
    assert.equal(withTwo.activity?.runs.find(run => run.role === "documents")?.diagnosticEn,
      "Multiple invoices match the payment. Confirm the correct invoice number.");
    const select = { action: "select_invoice", revision: withTwo.revision, evidenceId: categoryReview.invoice.id };
    assert.equal((await post("/cases/TX-003/invoice-decision", { ...select, evidenceId: "fake" })).status, 409);
    const selected = lunch(await snapshot(await post("/cases/TX-003/invoice-decision", select)));
    assert.equal(selected.assessment.status, "over_limit");
    assert.equal(selected.assessment.evidence.find(item => item.kind === "invoice")?.id, categoryReview.invoice.id);

    const afterAnnex = lunch(await snapshot(await post("/documents", { fixtureId: "aneks-vazeci" })));
    assert.equal(afterAnnex.assessment.status, "approved");
    assert.equal(afterAnnex.assessment.calculation?.remainingMinor, 200_000);
    assert.ok(afterAnnex.assessment.invoiceReview?.kind === "category");
    assert.equal(afterAnnex.assessment.invoiceReview.state, "confirmed");
    assert.equal(afterAnnex.assessment.invoiceReview.clause?.kind, "amendment");
  }
});

test("matches invoice references and keeps ambiguous, duplicate and instalment payments out of the draft until resolved", async context => {
  const server = createApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  context.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const url = (path: string) => "http://127.0.0.1:" + address.port + "/api" + path + "?project=" + paymentDemoProjectId;
  const post = (path: string, body: unknown = {}) => fetch(url(path), {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  async function snapshot(response: Response): Promise<Snapshot> {
    assert.equal(response.status, 200);
    return response.json() as Promise<Snapshot>;
  }
  const fixture = async (fixtureId: string) => snapshot(await post("/documents", { fixtureId }));
  function findCase(result: Snapshot, id: string) {
    const item = result.cases.find(entry => entry.transaction.id === id);
    assert.ok(item);
    return item;
  }
  function payment(result: Snapshot, invoiceNumber: string) {
    const item = result.paymentReviews.find(entry => entry.invoiceNumber === invoiceNumber);
    assert.ok(item);
    return item;
  }
  const decide = (item: ReturnType<typeof payment>, transactionIds: string[]) =>
    post("/documents/" + item.invoiceId + "/payment-decision", { revision: item.revision, transactionIds });

  const auto = await fixture("uplata-referenca");
  const linked = payment(auto, "BM-401");
  assert.deepEqual(linked.candidates.map(item => item.id), ["UP-101", "UP-102"]);
  assert.equal(linked.candidates[0].reference, "Račun: BM-401");
  assert.equal(linked.method, "reference");
  assert.deepEqual(linked.selected, ["UP-101"]);
  assert.equal(linked.activity?.runs[0].stage, "payment_match");
  assert.deepEqual(linked.activity?.runs[0].evidenceIds, ["bank:UP-101", linked.invoice.id]);
  assert.equal(findCase(auto, "UP-101").assessment.calculation?.overMinor, 800_000);
  assert.equal(findCase(auto, "UP-102").assessment.invoiceReview?.kind, "missing");
  const evidence = await fetch(url("/evidence/" + encodeURIComponent("bank:UP-101")));
  assert.match((await evidence.json()).text, /Račun: BM-401/);

  const missingRef = await fixture("uplata-izbor");
  const choice = payment(missingRef, "BP-402");
  assert.equal(choice.status, "needs_choice");
  assert.equal(choice.candidates.length, 2);
  assert.equal((await decide(choice, ["UP-101"])).status, 409);
  assert.equal((await decide(choice, ["UP-201", "UP-202"])).status, 409);
  const manual = await snapshot(await decide(choice, ["UP-202"]));
  assert.deepEqual(payment(manual, "BP-402").selected, ["UP-202"]);
  assert.equal(payment(manual, "BP-402").method, "manual");
  assert.equal((await decide(choice, ["UP-201"])).status, 409);

  const duplicate = await fixture("uplata-duplikat");
  const warning = payment(duplicate, "SP-403");
  assert.equal(warning.status, "duplicate");
  assert.deepEqual(warning.candidates.map(item => item.id), ["UP-301", "UP-302"]);
  assert.equal((await post("/cases/UP-301/confirm", { revision: findCase(duplicate, "UP-301").revision })).status, 409);
  assert.equal((await decide(warning, ["UP-301", "UP-302"])).status, 409);
  const acknowledged = await snapshot(await decide(warning, ["UP-301"]));
  assert.equal(findCase(acknowledged, "UP-301").assessment.status, "approved");
  assert.equal(findCase(acknowledged, "UP-302").assessment.status, "needs_review");
  assert.equal((await post("/documents", { document: {
    id: "SP-COPY", kind: "invoice", title: "Oprema", invoiceNumber: "SP-403", transactionId: "UP-302",
    party: "Studio Pribor", issuedOn: "2026-11-11", amountMinor: 600_000, currency: "RSD", anchorId: "stavka-1",
    pages: [{ page: 1, anchors: [{ id: "stavka-1", text: "Oprema · SP-403" }] }],
  } })).status, 409);

  const partial = await fixture("uplata-rate");
  const instalments = payment(partial, "SO-404");
  assert.equal(instalments.status, "installments");
  assert.deepEqual(instalments.installmentIds, ["UP-401", "UP-402"]);
  assert.equal(findCase(partial, "UP-401").assessment.status, "needs_review");
  assert.equal((await decide(instalments, ["UP-401"])).status, 409);
  assert.equal((await decide(instalments, ["UP-401", "UP-401"])).status, 409);
  const split = await snapshot(await decide(instalments, ["UP-401", "UP-402"]));
  assert.equal(payment(split, "SO-404").method, "installments");
  const first = findCase(split, "UP-401");
  const second = findCase(split, "UP-402");
  for (const row of [first, second]) {
    assert.equal(row.assessment.status, "approved");
    assert.equal(row.assessment.evidence.find(item => item.kind === "invoice")?.id, instalments.invoice.id);
  }
  const draft = await snapshot(await post("/report/draft", { entries: [first, second].map(item => ({
    id: item.transaction.id, revision: item.revision,
  })) }));
  assert.equal(draft.totals.draftMinor, 1_200_000);

  const imported = await post("/statement/import", { csvText: [
    "id,date,direction,amount,currency,party,reference",
    "UP-403,2026-11-22,outflow,12000.00,RSD,Studio Oprema,SO-404",
  ].join("\n") });
  assert.equal(imported.status, 200);
  const later = (await imported.json()).snapshot as Snapshot;
  assert.equal(payment(later, "SO-404").status, "duplicate");
  assert.equal(later.totals.draftMinor, 0);
  assert.equal(findCase(later, "UP-401").assessment.status, "needs_review");
  assert.equal((await post("/cases/UP-401/confirm", { revision: first.revision })).status, 409);
});

test("imports a text PDF invoice with a page reference and keeps the original PDF available", async context => {
  const server = createApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  context.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const url = (path: string) => "http://127.0.0.1:" + address.port + "/api" + path + "?project=" + paymentDemoProjectId;
  const download = await fetch(url("/demo/invoice.pdf"));
  assert.equal(download.status, 200);
  const original = await download.arrayBuffer();
  const upload = (source: ArrayBuffer, fileName: string) => fetch(url("/documents/pdf") + "&fileName=" + fileName, {
    method: "POST", headers: { "Content-Type": "application/pdf" }, body: source,
  });
  const uploaded = await upload(original, "demo-racun-BM-401.pdf");
  assert.equal(uploaded.status, 200);
  const view = (await uploaded.json()) as Snapshot;
  const match = view.paymentReviews[0];
  assert.equal(match.invoiceNumber, "BM-401");
  assert.deepEqual(match.selected, ["UP-101"]);
  assert.match(match.invoice.location, /^Strana 1/);
  const evidence = await fetch(url("/evidence/" + encodeURIComponent(match.invoice.id)));
  assert.match((await evidence.json()).text, /Poslovni ručak za projektni tim/);
  const pdf = await fetch(url("/evidence/" + encodeURIComponent(match.invoice.id) + "/pdf"));
  assert.deepEqual(await pdf.arrayBuffer(), original);
  const repeated = await upload(original, "demo-racun-BM-401.pdf");
  assert.equal((await repeated.json()).documentImport.added, false);

  const mockScan = new PDFDocument();
  const chunks: Buffer[] = [];
  mockScan.on("data", (chunk: Buffer) => chunks.push(chunk));
  const ended = once(mockScan, "end");
  mockScan.rect(20, 20, 300, 400).fill("#ccc");
  mockScan.end();
  await ended;
  const invalid = await upload(Uint8Array.from(Buffer.concat(chunks)).buffer, "scan.pdf");
  assert.equal(invalid.status, 400);
  assert.match((await invalid.json()).errorEn, /no text layer/);
});
