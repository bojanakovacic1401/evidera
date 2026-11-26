import { randomUUID } from "node:crypto";
import {
  createAgent, createHuman, defineRuntime, DeveloperMessageItem, ModelContext, ModelMessageItem,
  RuntimeState, SemanticEvent, SituationSpecification,
} from "@mozaik-ai/core";
import type { InferenceRunner, SituationContext, SituationHandler } from "@mozaik-ai/core";
import { agentRoles } from "../../shared/contracts.ts";
import type { AgentRole, AgentRun, ReviewActivity } from "../../shared/contracts.ts";
import type { ReviewInput } from "../domain/assessment.ts";
import { agentNames, crossCheckRequest, instructionFor, requestFor, structuredFormat, validatedFinding } from "./agents.ts";
import type { AgentTask, CrossCheckRequest, PaymentMatchRequest } from "./agents.ts";
import { localRunner } from "./localRunner.ts";

interface PendingReview {
  id: string;
  input: ReviewInput;
  starts: Map<AgentTask, Omit<AgentRun, "finishedAt" | "evidenceIds">>;
  runs: Map<AgentTask, AgentRun>;
  crossCheck: CrossCheckRequest | null;
  complete: (activity: ReviewActivity) => void;
}

interface PendingPaymentMatch {
  id: string;
  input: PaymentMatchRequest;
  start?: Omit<AgentRun, "finishedAt" | "evidenceIds">;
  complete: (activity: ReviewActivity) => void;
}

class ReviewState extends RuntimeState {
  pending: PendingReview | undefined;
  matching: PendingPaymentMatch | undefined;
}

function onEvent(
  matches: (context: SituationContext) => boolean,
  apply: (context: SituationContext) => void,
): SituationHandler {
  return {
    specification: new (class extends SituationSpecification {
      isSatisfiedBy(context: SituationContext) { return matches(context); }
    })(),
    processor: { apply },
  };
}

function answerValue(answer: unknown): unknown {
  if (!(answer instanceof ModelMessageItem)) return null;
  try { return JSON.parse(answer.content.text); } catch { return null; }
}

function overlapMs(runs: AgentRun[]): number {
  const firstPass = runs.filter(run => run.stage === "initial");
  let longest = 0;
  for (const [index, a] of firstPass.entries()) {
    for (const b of firstPass.slice(index + 1)) {
      longest = Math.max(longest, Math.min(a.finishedAt, b.finishedAt) - Math.max(a.startedAt, b.startedAt));
    }
  }
  return longest;
}

const timestamp = () => performance.timeOrigin + performance.now();

export function createReviewRuntime(ai?: { runner: InferenceRunner; model: string }) {
  // Telemetry is optional and can use a project key or the paired credentials.
  if (process.env.NAMENSKI_MOZAIK_CLOUD_ENABLED !== "1") {
    process.env.MOZAIK_API_KEY = "";
  }
  const mode = ai ? "ai" : "local";
  const state = new ReviewState();
  const runtime = defineRuntime<ReviewState>();
  runtime.initializeRuntime({ state, inferenceRunnerConfig: { runner: ai?.runner ?? localRunner } });
  const reviewer = createHuman({ name: "Evidera", capabilities: [], handlers: [] });
  const rolesById = new Map<string, AgentRole>();

  function publish(type: string, review: PendingReview) {
    const sender = reviewer.getId();
    runtime.sendEvent(SemanticEvent.create(type, sender, { caseId: review.input.bank.transaction.id, runId: review.id }), sender);
  }

  function complete(review: PendingReview) {
    const runs = [...agentRoles, "cross_check" as const].flatMap(task => {
      const run = review.runs.get(task);
      return run ? [run] : [];
    });
    review.complete({ runId: review.id, mode, model: ai?.model ?? null, overlapMs: overlapMs(runs), runs });
  }

  const observer = createHuman({
    name: "Evidencija provera",
    capabilities: [],
    handlers: [onEvent(
      ({ event }) => rolesById.has(event.producerId)
        && (event.type === "message_received.started" || event.type === "model.answer"),
      ({ event }) => {
        const pending = state.pending;
        const role = rolesById.get(event.producerId);
        const payload = event.payload as { loopId?: string; answer?: unknown };
        if (!role || !payload.loopId) return;
        const matching = state.matching;
        if (matching && role === "bank") {
          if (event.type === "message_received.started") {
            matching.start = { role, stage: "payment_match", loopId: payload.loopId, startedAt: timestamp() };
          } else if (matching.start?.loopId === payload.loopId) {
            const finding = validatedFinding(matching.input, answerValue(payload.answer));
            matching.complete({
              runId: matching.id, mode, model: ai?.model ?? null, overlapMs: 0,
              runs: [{ ...matching.start, finishedAt: timestamp(), ...finding }],
            });
          }
          return;
        }
        if (!pending) return;

        const isCrossCheck = role === "agreement" && pending.crossCheck !== null;
        const task: AgentTask = isCrossCheck ? "cross_check" : role;
        if (event.type === "message_received.started") {
          pending.starts.set(task, {
            role, stage: isCrossCheck ? "cross_check" : "initial", loopId: payload.loopId, startedAt: timestamp(),
          });
          return;
        }

        const start = pending.starts.get(task);
        if (start?.loopId !== payload.loopId) return;
        const request = isCrossCheck ? pending.crossCheck! : requestFor(role, pending.input);
        const finding = validatedFinding(request, answerValue(payload.answer));
        pending.runs.set(task, { ...start, finishedAt: timestamp(), ...finding });
        if (task === "cross_check") {
          complete(pending);
        } else if (pending.runs.size === agentRoles.length) {
          const [bank, documents, agreement] = agentRoles.map(key => pending.runs.get(key)!);
          pending.crossCheck = crossCheckRequest(pending.input, bank, documents, agreement);
          if (pending.crossCheck) publish("case.cross_check", pending);
          else complete(pending);
        }
      },
    )],
  });
  runtime.join(observer);
  runtime.join(reviewer);

  function runAgent(id: string, request: PaymentMatchRequest | CrossCheckRequest | ReturnType<typeof requestFor>) {
    const context = ModelContext.create().addContextItem(DeveloperMessageItem.create(instructionFor(request.role)));
    runtime.runLoop(id, JSON.stringify(request), {
      model: ai?.model ?? "evidera-local", context, structuredOutput: structuredFormat(request.role),
    });
  }

  for (const role of agentRoles) {
    function acceptsEvent(type: string) {
      return type === "case.requested" || (role === "agreement" && type === "case.cross_check")
        || (role === "bank" && type === "invoice.match_requested");
    }
    const agent = createAgent({
      name: agentNames[role],
      instruction: instructionFor(role),
      capabilities: ["inference"],
      tools: [],
      handlers: [onEvent(
        ({ event }) => acceptsEvent(event.type) && event.producerId === reviewer.getId(),
        ({ event, participant }) => {
          if (event.type === "invoice.match_requested") {
            if (state.matching) runAgent(participant.getId(), state.matching.input);
            return;
          }
          const pending = state.pending;
          if (!pending) return;
          const request = event.type === "case.cross_check" ? pending.crossCheck : requestFor(role, pending.input);
          if (!request) return;
          runAgent(participant.getId(), request);
        },
      )],
    });
    rolesById.set(agent.getId(), role);
    runtime.join(agent);
  }

  async function waitForActivity(start: (resolve: (activity: ReviewActivity) => void) => void) {
    if (state.pending || state.matching) throw new Error("A review is already running.");
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      return await new Promise<ReviewActivity>((resolve, reject) => {
        timeout = setTimeout(() => reject(new Error("Mozaik review did not finish")), ai ? 65_000 : 5_000);
        start(resolve);
      });
    } finally {
      clearTimeout(timeout);
      state.pending = undefined;
      state.matching = undefined;
    }
  }

  return {
    check(input: ReviewInput) {
      return waitForActivity(resolve => {
        state.pending = { id: randomUUID(), input, starts: new Map(), runs: new Map(), crossCheck: null, complete: resolve };
        publish("case.requested", state.pending);
      });
    },
    matchPayment(input: PaymentMatchRequest) {
      return waitForActivity(resolve => {
        const runId = randomUUID();
        state.matching = { id: runId, input, complete: resolve };
        const sender = reviewer.getId();
        runtime.sendEvent(SemanticEvent.create("invoice.match_requested", sender, { invoiceId: input.invoice.id, runId }), sender);
      });
    },
  };
}
