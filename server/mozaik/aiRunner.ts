import { OpenAIResponses } from "@mozaik-ai/core";
import type { InferenceRunner } from "@mozaik-ai/core";
import { z } from "zod";
import { modelText } from "./localRunner.ts";
import { createJigJoyRunner } from "./jigJoyRunner.ts";
import type { JigJoySettings } from "./jigJoyRunner.ts";

interface OpenAiSettings {
  provider?: "openai";
  apiKey: string;
  model: string;
}

export type AiSettings = OpenAiSettings | JigJoySettings;

function readDeploymentUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.origin === "https://api.app.jigjoy.ai" && !url.username && !url.password && !url.search && !url.hash
      && /^\/v1\/agents\/[A-Za-z0-9_-]+\/messages$/.test(url.pathname)) return url.href;
  } catch {
    // An invalid deployment URL leaves the local demo available.
  }
  return null;
}

export function readAiSettings(env = process.env): AiSettings | null {
  if (env.NAMENSKI_AI_ENABLED !== "1") return null;
  const provider = env.NAMENSKI_AI_PROVIDER?.trim() || "openai";
  const model = env.NAMENSKI_AI_MODEL?.trim();

  if (provider === "jigjoy") {
    const apiKey = env.JIGJOY_API_KEY?.trim();
    const deploymentUrl = readDeploymentUrl(env.JIGJOY_DEPLOYMENT_URL?.trim());
    if (!apiKey || !deploymentUrl) return null;
    return { provider, apiKey, deploymentUrl, model: model || "Claude · JigJoy" };
  }

  const apiKey = env.OPENAI_API_KEY?.trim();
  if (provider !== "openai" || !apiKey) return null;
  return { provider, apiKey, model: model || "gpt-5.4-mini" };
}

const responseSchema = z.object({
  status: z.literal("completed"),
  output: z.array(z.object({
    type: z.string(),
    content: z.array(z.object({ type: z.string(), text: z.string().optional() })).optional(),
  })),
});

export function createAiRunner(settings: AiSettings, fetchResponse = fetch): InferenceRunner {
  if (settings.provider === "jigjoy") return createJigJoyRunner(settings, fetchResponse);
  const { endpointMapper } = new OpenAIResponses();
  return {
    async run(input) {
      try {
        const response = await fetchResponse("https://api.openai.com/v1/responses", {
          method: "POST",
          headers: { Authorization: `Bearer ${settings.apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({ ...endpointMapper.toRequest(input), max_output_tokens: 1600, store: false }),
          signal: AbortSignal.timeout(20_000),
        });
        if (response.ok) {
          const parsed = responseSchema.safeParse(await response.json());
          const text = parsed.success && parsed.data.output
            .filter(item => item.type === "message")
            .flatMap(item => item.content ?? [])
            .filter(part => part.type === "output_text")
            .map(part => part.text ?? "").join("");
          if (text) return modelText(text);
        }
      } catch {
        // Complete the Mozaik loop so a timeout or provider error has a review result.
      }
      return modelText('{"issue":"unavailable"}');
    },

    async *stream() {
      throw new Error("Evidera uses non-streaming reviews.");
    },
  };
}
