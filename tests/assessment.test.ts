import assert from "node:assert/strict";
import { test } from "node:test";
import { demoDocument } from "../server/demo.ts";
import { mergeStatement, parseStatement } from "../server/domain/csv.ts";
import { parseDocument } from "../server/domain/documents.ts";
import { InputError } from "../server/domain/errors.ts";
import { parseAmountMinor } from "../server/domain/money.ts";
import { Workspace } from "../server/workspace.ts";
import type { Snapshot } from "../shared/contracts.ts";

const header = "id,date,direction,amount,currency,party";

function findCase(snapshot: Snapshot, id: string) {
  const result = snapshot.cases.find(item => item.transaction.id === id);
  assert.ok(result, `Missing case ${id}`);
  return result;
}

test("imports exact RSD amounts and retains physical evidence locations", () => {
  const csv = `\uFEFF${header}\r\n\r\nTX-010,2026-11-15,outflow,0.10,RSD,"Studio, Novi Sad"\r\n`;
  const [row] = parseStatement(csv, "promet.csv");
  assert.equal(row.transaction.amountMinor, 10);
  assert.equal(row.transaction.party, "Studio, Novi Sad");
  assert.equal(row.evidence.location, "Red 3");
  assert.equal(row.evidence.fileName, "promet.csv");
  assert.match(row.evidence.text, /"Studio, Novi Sad"$/);
  assert.equal(parseAmountMinor("0.10")! + parseAmountMinor("0.20")!, 30);
  assert.equal(parseAmountMinor("1.009"), null);
  assert.equal(parseAmountMinor("0.00"), null);
  assert.throws(() => parseStatement(csv.replace("2026-11-15", "2026-11-31")), InputError);
  assert.throws(() => parseStatement(csv.replace(",RSD,", ",EUR,")), InputError);
});

test("identical IDs are idempotent and a conflicting import cannot partially commit", () => {
  const [row] = parseStatement(`${header}\nTX-010,2026-11-15,outflow,1,RSD,Bistro Most`);
  const [newRow, conflict] = parseStatement(`${header}\nTX-011,2026-11-15,outflow,2,RSD,Most\nTX-010,2026-11-15,outflow,3,RSD,Bistro Most`);
  const previous = new Map([[row.transaction.id, row]]);
  assert.equal(mergeStatement(previous, [row]).size, 1);
  assert.throws(() => mergeStatement(previous, [newRow, conflict]), { status: 409 });
  assert.equal(previous.size, 1);
});

test("new earlier spending changes the calculation and invalidates the confirmed revision", async () => {
  const workspace = new Workspace();
  await workspace.loadDemo();
  const lunch = demoDocument("racun-rucak");
  assert.equal(lunch.kind, "invoice");
  if (lunch.kind !== "invoice") throw new Error("Unexpected fixture kind");
  await workspace.addDocument(lunch);
  const initial = findCase(await workspace.addDocument(demoDocument("aneks-vazeci")), "TX-003");
  await workspace.confirm("TX-003", initial.revision);

  await workspace.importStatement(`${header}\nTX-004,2026-11-13,outflow,3000,RSD,Bistro Most`);
  const earlierInvoice = parseDocument({
    ...lunch,
    id: "BM-113",
    transactionId: "TX-004",
    issuedOn: "2026-11-13",
    amountMinor: 300_000,
    pages: [{ page: 1, anchors: [{ id: lunch.anchorId, text: "Bistro Most · TX-004 · 3.000 RSD · Reprezentacija" }] }],
  });
  const snapshot = await workspace.addDocument(earlierInvoice);
  const after = findCase(snapshot, "TX-003");

  assert.equal(after.assessment.status, "over_limit");
  assert.equal(after.assessment.calculation?.usedBeforeMinor, 300_000);
  assert.equal(after.assessment.calculation?.overMinor, 100_000);
  assert.deepEqual(snapshot.documentImport.reviewedCaseIds, ["TX-004", "TX-003"]);
  assert.equal(after.documentReview?.before.status, "approved");
  assert.equal(after.documentReview?.after.status, "over_limit");
  assert.equal(after.documentReview?.document.id, `document:BM-113:${lunch.anchorId}`);
  assert.equal(after.confirmed, false);
  assert.notEqual(after.revision, initial.revision);
  assert.equal(snapshot.totals.draftMinor, 3_000_000);
  await assert.rejects(workspace.confirm("TX-003", initial.revision), { status: 409 });
});
