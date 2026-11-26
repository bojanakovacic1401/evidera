import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";
import { paymentDemoProjectId } from "../shared/contracts.ts";
import type { DocumentImportResult, Snapshot } from "../shared/contracts.ts";
import { createApp } from "../server/app.ts";
import { demoDocument } from "../server/demo.ts";
import { localAnswer } from "../server/mozaik/agents.ts";
import { createAiRunner, readAiSettings } from "../server/mozaik/aiRunner.ts";

const deploymentUrl = "https://api.app.jigjoy.ai/v1/agents/test-agent/messages";

type OpenAiRequestBody = {
  model: string;
  store: boolean;
  input: { role: string; content: { text: string }[] }[];
  text: { format: { name: string; strict: boolean } };
};

function jigJoyStream(value: unknown, complete: boolean) {
  const text = "```json\n" + JSON.stringify(value) + "\n```";
  const split = Math.floor(text.length / 2);
  const events = [
    'event: call\r\ndata: {"id":"demo"}\r\n\r\n',
    'event: step\r\ndata: {"label":"Provera računa"}\r\n\r\n',
    ...[text.slice(0, split), text.slice(split)]
      .map(part => `event: text\r\ndata: ${JSON.stringify({ text: part })}\r\n\r\n`),
    complete ? "event: done\r\ndata: {}\r\n\r\n" : "",
  ].join("");
  const bytes = new TextEncoder().encode(events);
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let index = 0; index < bytes.length; index += 7) controller.enqueue(bytes.slice(index, index + 7));
      controller.close();
    },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream" } });
}

test("JigJoy settings select the deployment and stay local with incomplete configuration", () => {
  const env = {
    NAMENSKI_AI_ENABLED: "1",
    NAMENSKI_AI_PROVIDER: "jigjoy",
    NAMENSKI_AI_MODEL: "claude-sonnet-5-5",
    JIGJOY_DEPLOYMENT_URL: deploymentUrl,
    JIGJOY_API_KEY: "test-key",
    OPENAI_API_KEY: "unused-test-key",
  };
  assert.deepEqual(readAiSettings(env), {
    provider: "jigjoy", deploymentUrl, apiKey: "test-key", model: "claude-sonnet-5-5",
  });
  assert.equal(readAiSettings({ ...env, NAMENSKI_AI_ENABLED: "0" }), null);
  assert.equal(readAiSettings({ ...env, JIGJOY_API_KEY: "" }), null);
  assert.equal(readAiSettings({ ...env, JIGJOY_DEPLOYMENT_URL: "https://example.test/v1/agents/test-agent/messages" }), null);
});

for (const providerName of ["openai", "jigjoy"] as const) {
  test(`${providerName} review overlaps three Mozaik calls, cross-checks evidence and can be retried`, async t => {
    let failure: "invalid" | "unavailable" | "bank-format" | "bank-mismatch" | "invented-quote" | "disagree" | "false-reference" | null = null;
    let quoteFullExcerpt = false;
    let bankFormatAttempts = 0;
    let active = 0;
    let maximumActive = 0;
    const calls: string[] = [];

    const provider: typeof fetch = async (url, init) => {
      let input: Parameters<typeof localAnswer>[0];
      if (providerName === "jigjoy") {
        assert.equal(String(url), deploymentUrl);
        assert.equal(new Headers(init?.headers).get("authorization"), "Bearer test-key");
        assert.equal(init?.redirect, "error");
        const body = JSON.parse(String(init?.body)) as { message: string; stream: boolean; conversation?: string };
        assert.equal(body.stream, true);
        assert.equal(body.conversation, undefined);
        assert.match(body.message, /JSON šema\n\{/);
        const marker = "\nJSON ulaz\n";
        assert.ok(body.message.includes(marker));
        input = JSON.parse(body.message.slice(body.message.indexOf(marker) + marker.length));
      } else {
        assert.equal(String(url), "https://api.openai.com/v1/responses");
        const body = JSON.parse(String(init?.body)) as OpenAiRequestBody;
        assert.equal(body.model, "test-model");
        assert.equal(body.store, false);
        assert.equal(body.text.format.strict, true);
        const prompt = body.input.find(item => item.role === "user");
        assert.ok(prompt);
        input = JSON.parse(prompt.content[0].text);
        assert.equal(body.text.format.name, `namenski_${input.role}`);
      }

      calls.push(input.role);
      active++;
      maximumActive = Math.max(maximumActive, active);
      await setTimeout(12);
      active--;
      const unavailable = failure === "unavailable" && input.role === "bank";
      const valid = localAnswer(input);
      let value: unknown = failure === "invalid" && input.role === "documents"
        ? { evidenceId: "document:izmisljeno:stavka-1", category: "representation", quote: "Poslovni ručak" }
        : valid;
      if (failure === "invented-quote" && input.role === "documents") {
        value = { ...valid, quote: "Tekst koji ne postoji ni u jednom računu." };
      }
      if (quoteFullExcerpt && input.role === "documents") {
        value = { ...valid, quote: input.invoices[0]?.evidence.text ?? null };
      }
      if (failure === "disagree" && input.role === "cross_check") {
        value = { ...valid, accepted: false };
      }
      if (failure === "false-reference" && input.role === "payment_match") {
        value = { ...valid, bankEvidenceId: "bank:UP-102" };
      }
      if (input.role === "bank" && failure === "bank-format") {
        const { amountMinor, date, direction } = input.transaction;
        const [year, month, day] = date.split("-");
        bankFormatAttempts++;
        value = bankFormatAttempts === 1 ? { evidenceId: input.evidence.id } : {
          ...valid, date: `${Number(day)}.${Number(month)}.${year}.`, amountMinor: String(amountMinor),
          currency: " rsd ", direction: direction.toUpperCase(),
        };
      }
      if (input.role === "bank" && failure === "bank-mismatch") {
        value = { ...valid, amountMinor: input.transaction.amountMinor / 100 };
      }
      if (providerName === "jigjoy") return jigJoyStream(value, !unavailable);
      if (unavailable) return new Response(null, { status: 503 });
      return Response.json({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(value) }] }] });
    };
    const settings = { apiKey: "test-key", model: "test-model" };
    const providerSettings = providerName === "jigjoy" ? { ...settings, provider: providerName, deploymentUrl } : settings;
    const server = createApp({ model: settings.model, runner: createAiRunner(providerSettings, provider) })
      .listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const host = `http://127.0.0.1:${address.port}/api`;
    const get = (route: string) => fetch(`${host}${route}?project=zajednica-2025`);
    const post = (route: string, value: unknown, project = "zajednica-2025") => fetch(`${host}${route}?project=${project}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(value),
    });

    async function json<T extends Snapshot = Snapshot>(response: Response): Promise<T> {
      assert.equal(response.status, 200);
      return response.json() as Promise<T>;
    }
    function lunch(snapshot: Snapshot) {
      const item = snapshot.cases.find(entry => entry.transaction.id === "ZJ-001");
      assert.ok(item);
      return item;
    }
    const review = async () => lunch(await json(await post("/cases/ZJ-001/review", { mode: "ai" })));

    const initial = await json(await get("/snapshot"));
    assert.equal(initial.grant.budgetMinor, 300_000_000);
    assert.equal(initial.totals.outflowMinor, 126_000_000);
    assert.equal(initial.cases.filter(item => item.assessment.status === "approved").length, 15);
    assert.equal(lunch(initial).activity?.mode, "local");
    assert.deepEqual(calls, []);

    const over = await review();
    assert.equal(over.activity?.mode, "ai");
    assert.equal(over.assessment.calculation?.overMinor, 800_000);
    assert.equal(over.activity?.runs.filter(run => run.stage === "initial").length, 3);
    assert.ok((over.activity?.overlapMs ?? 0) > 0);
    assert.equal(maximumActive, 3);
    assert.equal(calls.length, 4);
    assert.equal(calls.at(-1), "cross_check");
    assert.deepEqual(over.activity?.runs.find(run => run.stage === "cross_check")?.evidenceIds, [
      "bank:ZJ-001", "document:RG-125:stavka-1", "document:UG-2025:clan-2",
    ]);

    const lateSnapshot = await json<DocumentImportResult>(await post("/documents", { fixtureId: "aneks-kasniji" }));
    const late = lunch(lateSnapshot);
    assert.deepEqual(lateSnapshot.documentImport, { added: true, reviewedCaseIds: [] });
    assert.equal(late.activity?.runId, over.activity?.runId);
    assert.equal(calls.length, 4);
    assert.equal(late.revision, over.revision);
    assert.equal(late.assessment.calculation?.overMinor, 800_000);

    const changed = await json<DocumentImportResult>(await post("/documents", { fixtureId: "aneks-vazeci" }));
    const approved = lunch(changed);
    assert.deepEqual(changed.documentImport.reviewedCaseIds, ["ZJ-001", "ZJ-002", "ZJ-003"]);
    assert.equal(changed.cases.find(item => item.transaction.id === "OP-101")?.activity?.runId,
      initial.cases.find(item => item.transaction.id === "OP-101")?.activity?.runId);
    assert.equal(calls.length, 16);
    assert.equal(approved.activity?.mode, "ai");
    assert.equal(approved.assessment.status, "approved");
    assert.equal(approved.assessment.calculation?.remainingMinor, 200_000);
    assert.equal(approved.assessment.evidence.at(-1)?.fileName, "Aneks_2.pdf");
    assert.equal(approved.documentReview?.before.status, "over_limit");
    assert.equal(approved.documentReview?.before.rule?.limitMinor, 1_000_000);
    assert.equal(approved.documentReview?.after.status, "approved");
    assert.equal(approved.documentReview?.after.rule?.limitMinor, 2_000_000);
    assert.equal(approved.documentReview?.after.rule?.source.id, approved.documentReview?.document.id);
    assert.equal(approved.confirmed, false);
    const duplicate = await json<DocumentImportResult>(await post("/documents", { fixtureId: "aneks-vazeci" }));
    assert.deepEqual(duplicate.documentImport, { added: false, reviewedCaseIds: [] });
    assert.equal(calls.length, 16);
    assert.equal((await post("/cases/ZJ-001/confirm", { revision: over.revision })).status, 409);
    const confirmed = lunch(await json(await post("/cases/ZJ-001/confirm", { revision: approved.revision })));
    assert.equal(confirmed.confirmed, true);
    quoteFullExcerpt = true;
    const sameDecision = await review();
    assert.equal(sameDecision.revision, confirmed.revision);
    assert.equal(sameDecision.confirmed, true);
    quoteFullExcerpt = false;

    failure = "invalid";
    const invalid = await review();
    assert.equal(invalid.assessment.status, "needs_review");
    assert.equal(invalid.activity?.runs.find(run => run.role === "documents")?.issue, "invalid");
    assert.equal(invalid.activity?.runs.some(run => run.stage === "cross_check"), false);
    assert.equal(invalid.confirmed, false);

    failure = "unavailable";
    const unavailable = await review();
    assert.equal(unavailable.assessment.status, "needs_review");
    assert.equal(unavailable.activity?.runs.find(run => run.role === "bank")?.issue, "unavailable");

    failure = null;
    const recovered = await review();
    assert.equal(recovered.assessment.status, "approved");
    assert.ok(recovered.history.some(activity => activity.runs.some(run => run.issue === "unavailable")));

    const pdf = await get("/report.pdf");
    assert.equal(pdf.status, 200);
    assert.equal(pdf.headers.get("content-type"), "application/pdf");
    assert.ok((await pdf.text()).startsWith("%PDF"));
    const evidence = await get("/evidence/document%3ARG-125%3Astavka-1/pdf");
    assert.equal(evidence.status, 200);
    assert.ok((await evidence.text()).startsWith("%PDF"));

    if (providerName === "jigjoy") {
      failure = "bank-format";
      const retryStart = calls.length;
      const corrected = await review();
      assert.equal(corrected.assessment.status, "approved");
      assert.equal(bankFormatAttempts, 2);
      const retryCalls = calls.slice(retryStart);
      assert.deepEqual(retryCalls.sort(), ["agreement", "bank", "bank", "cross_check", "documents"]);

      failure = "bank-mismatch";
      const mismatchStart = calls.length;
      const mismatch = await review();
      assert.equal(mismatch.assessment.status, "needs_review");
      assert.match(mismatch.assessment.reason, /iznos u parama/);
      assert.match(mismatch.activity?.runs.find(run => run.role === "bank")?.diagnostic ?? "", /iznos u parama/);
      assert.match(mismatch.assessment.reasonEn ?? "", /amount in minor units/);
      assert.deepEqual(calls.slice(mismatchStart).sort(), ["agreement", "bank", "documents"]);
      failure = null;
    }

    await json(await post("/demo/load", {}, "starter"));
    const invoice = await json<DocumentImportResult>(await post("/documents", {
      document: demoDocument("racun-rucak"),
    }, "starter"));
    assert.deepEqual(invoice.documentImport, { added: true, reviewedCaseIds: ["TX-003"] });
    const invoiced = invoice.cases.find(item => item.transaction.id === "TX-003");
    assert.equal(invoiced?.activity?.mode, "ai");
    assert.equal(invoiced?.documentReview?.before.status, "needs_review");
    assert.equal(invoiced?.documentReview?.after.status, "over_limit");
    assert.equal(invoiced?.documentReview?.document.kind, "invoice");

    failure = "unavailable";
    const interrupted = await json<DocumentImportResult>(
      await post("/documents", { fixtureId: "aneks-vazeci" }, "starter"),
    );
    assert.deepEqual(interrupted.documentImport, { added: true, reviewedCaseIds: ["TX-003"] });
    const interruptedCase = interrupted.cases.find(item => item.transaction.id === "TX-003");
    assert.equal(interruptedCase?.assessment.status, "needs_review");
    assert.equal(interruptedCase?.documentReview?.after.rule?.limitMinor, 2_000_000);
    assert.ok(interrupted.documents.some(item => item.id === "A-01"));
    failure = null;
    const retried = await json(await post("/cases/TX-003/review", { mode: "ai" }, "starter"));
    assert.equal(retried.cases.find(item => item.transaction.id === "TX-003")?.assessment.status, "approved");

    await json(await post("/demo/reset", {}, "starter"));
    await json(await post("/demo/load", {}, "starter"));
    const candidate = await json(await post("/documents", { fixtureId: "racun-pogresna-kategorija" }, "starter"));
    const classified = candidate.cases.find(item => item.transaction.id === "TX-003");
    assert.ok(classified?.assessment.invoiceReview?.kind === "category");
    assert.equal(classified.assessment.invoiceReview.proposal.category, "representation");
    assert.equal(classified.assessment.invoiceReview.declared, "services");
    assert.equal(classified.assessment.invoiceReview.state, "confirm");

    failure = "invented-quote";
    const withoutQuote = await json(await post("/cases/TX-003/review", { mode: "ai" }, "starter"));
    const rejected = withoutQuote.cases.find(item => item.transaction.id === "TX-003");
    assert.equal(rejected?.assessment.status, "needs_review");
    assert.equal(rejected?.assessment.invoiceReview, undefined);
    assert.match(rejected?.assessment.reasonEn ?? "", /exact excerpt/);
    assert.equal(rejected?.activity?.runs.some(run => run.stage === "cross_check"), false);

    failure = "disagree";
    const disagreement = await json(await post("/cases/TX-003/review", { mode: "ai" }, "starter"));
    const unverified = disagreement.cases.find(item => item.transaction.id === "TX-003");
    assert.ok(unverified?.assessment.invoiceReview?.kind === "category");
    assert.equal(unverified.assessment.invoiceReview.state, "unverified");
    const decision = {
      action: "confirm_category", revision: unverified.revision, evidenceId: unverified.assessment.invoiceReview.invoice.id, category: "representation",
    };
    assert.equal((await post("/cases/TX-003/invoice-decision", decision, "starter")).status, 409);

    failure = "false-reference";
    const forged = await json(await post("/documents", { fixtureId: "uplata-referenca" }, paymentDemoProjectId));
    assert.equal(forged.paymentReviews[0].status, "needs_choice");
    assert.deepEqual(forged.paymentReviews[0].selected, []);
    assert.equal(forged.paymentReviews[0].activity?.runs[0].issue, "invalid");
    assert.equal(forged.cases.find(item => item.transaction.id === "UP-102")?.assessment.status, "needs_review");

    await json(await post("/demo/reset", {}, paymentDemoProjectId));
    await json(await post("/demo/load", {}, paymentDemoProjectId));
    failure = null;
    const start = calls.length;
    const matched = await json(await post("/documents", { fixtureId: "uplata-referenca" }, paymentDemoProjectId));
    assert.equal(matched.paymentReviews[0].activity?.mode, "ai");
    assert.deepEqual(matched.paymentReviews[0].selected, ["UP-101"]);
    assert.equal(calls[start], "payment_match");
    assert.equal(calls.at(-1), "cross_check");
    assert.equal(calls.length - start, 5);
    const expense = matched.cases.find(item => item.transaction.id === "UP-101");
    assert.equal(expense?.activity?.mode, "ai");
    assert.equal(expense?.assessment.calculation?.overMinor, 800_000);
  });
}
