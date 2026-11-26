import { DeveloperMessageItem, UserMessageItem } from "@mozaik-ai/core";
import type { InferenceInput, InferenceRunner } from "@mozaik-ai/core";
import { bankAnswerHasValidFormat } from "./agents.ts";
import { modelText } from "./localRunner.ts";

export interface JigJoySettings {
  provider: "jigjoy";
  apiKey: string;
  model: string;
  deploymentUrl: string;
}

const maxEventSize = 1_000_000;
const maxAnswerSize = 100_000;

function requestMessage(input: InferenceInput) {
  const messages = input.context.getItems();
  const instructions = messages
    .filter(item => item instanceof DeveloperMessageItem)
    .map(item => item.content.text);
  const request = messages.findLast(item => item instanceof UserMessageItem);
  if (!request || !input.structuredOutput) throw new Error("Review requires a request and an output schema");

  return [
    ...instructions,
    "Vrati jedan JSON objekat. Koristi izvore iz ulaza i poštuj šemu.",
    "JSON šema",
    JSON.stringify(input.structuredOutput.schema),
    "JSON ulaz",
    request.content.text,
  ].join("\n");
}

function parseEvent(frame: string) {
  const lines = frame.split(/\r?\n/);
  return {
    name: lines.find(line => line.startsWith("event:"))?.slice(6).trim(),
    data: lines.filter(line => line.startsWith("data:")).map(line => line.slice(5).replace(/^ /, "")).join("\n"),
  };
}

async function readAnswer(body: ReadableStream<Uint8Array>): Promise<string | null> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  let answer = "";

  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) return null;
      pending += decoder.decode(chunk.value, { stream: true });
      let separator = /\r?\n\r?\n/.exec(pending);
      while (separator) {
        const { name, data } = parseEvent(pending.slice(0, separator.index));
        pending = pending.slice(separator.index + separator[0].length);
        if (name === "done") return answer.trim() || null;
        if (name === "error") return null;
        if (name === "text") {
          const part: unknown = JSON.parse(data);
          if (!part || typeof part !== "object" || !("text" in part) || typeof part.text !== "string") return null;
          answer += part.text;
          if (answer.length > maxAnswerSize) return null;
        }
        separator = /\r?\n\r?\n/.exec(pending);
      }
      if (pending.length > maxEventSize) return null;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

function unwrapJson(text: string) {
  return /^\x60{3}(?:json)?\s*([\s\S]*?)\s*\x60{3}$/i.exec(text)?.[1] ?? text;
}

export function createJigJoyRunner(settings: JigJoySettings, fetchResponse: typeof fetch): InferenceRunner {
  async function ask(message: string, signal: AbortSignal): Promise<string | null> {
    try {
      const response = await fetchResponse(settings.deploymentUrl, {
        method: "POST",
        headers: {
          Authorization: "Bearer " + settings.apiKey,
          "Content-Type": "application/json",
          Accept: "text/event-stream",
        },
        body: JSON.stringify({ message, stream: true }),
        signal,
        redirect: "error",
      });
      if (!response.ok || !response.body) {
        await response.body?.cancel();
        return null;
      }
      const answer = await readAnswer(response.body);
      return answer === null ? null : unwrapJson(answer);
    } catch {
      return null;
    }
  }

  return {
    async run(input) {
      try {
        const message = requestMessage(input);
        const signal = AbortSignal.timeout(30_000);
        let answer = await ask(message, signal);
        if (answer !== null && input.structuredOutput?.name === "namenski_bank"
          && !bankAnswerHasValidFormat(answer) && !signal.aborted) {
          const reminder = "Vrati samo JSON sa svih šest polja. amountMinor je ceo broj u parama, datum je YYYY-MM-DD, a nepotvrđeno polje ima vrednost null.";
          answer = await ask(reminder + "\n" + message, signal) ?? answer;
        }
        if (answer !== null) return modelText(answer);
      } catch {
        // Complete the loop even when the request context cannot be serialized.
      }
      return modelText('{"issue":"unavailable"}');
    },

    async *stream() {
      throw new Error("Evidera collects the full response before validating its findings.");
    },
  };
}
