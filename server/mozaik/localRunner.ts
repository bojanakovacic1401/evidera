import { ModelMessageItem, UserMessageItem } from "@mozaik-ai/core";
import type { InferenceRunner } from "@mozaik-ai/core";
import { setImmediate } from "node:timers/promises";
import { localAnswer } from "./agents.ts";

export function modelText(text: string) {
  return { items: [ModelMessageItem.rehydrate({ text })], tokenUsage: undefined, rowResponse: null };
}

export const localRunner: InferenceRunner = {
  async run({ context }) {
    await setImmediate();
    const message = context.getItems().findLast(item => item instanceof UserMessageItem);
    if (!(message instanceof UserMessageItem)) return modelText("{}");
    return modelText(JSON.stringify(localAnswer(JSON.parse(message.content.text))));
  },

  async *stream() {
    throw new Error("Evidera uses non-streaming reviews.");
  },
};
