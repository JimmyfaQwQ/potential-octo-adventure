import OpenAI from "openai";
import type { Model, ModelEvent, ModelPart } from "../../ports";

/**
 * Any provider that speaks the OpenAI chat completions protocol. Workers AI,
 * DeepSeek's own API and the fallback hosts (DeepInfra, Fireworks) all do, so
 * one implementation covers them and changing provider is a change of
 * address, key and model id. It runs unchanged in the Worker and in Node.
 *
 * Notes from the providers' docs (2026-12-07):
 * - An image is a content part `{type: "image_url", image_url: {url}}` whose
 *   url may be a base64 data URL.
 * - DeepSeek V4.1 Flash thinks by default, at high effort. Thinking tokens
 *   are billed as output and delay the first sentence, so the caller always
 *   says how much. `reasoning_effort: "none"` switches it off.
 * - DeepSeek's API always puts `usage` on the last chunk of a stream.
 *   Workers AI sends it only when asked, with `stream_options`.
 */

export type Reasoning = "none" | "low" | "medium" | "high";

export interface OpenAiCompatibleOptions {
  /** The name used in configuration and in the accounts. */
  id: string;
  baseURL: string;
  apiKey: string;
  /** The provider's own model id. */
  model: string;
  reasoning: Reasoning;
  /** Ask for a final usage chunk. Needed by Workers AI and by OpenAI. */
  requestUsage?: boolean;
  /**
   * The name of the field that limits the length of the answer. OpenAI's own
   * newer models take "max_completion_tokens" and refuse "max_tokens"; the
   * other providers take "max_tokens", which is the default.
   */
  limitField?: "max_tokens" | "max_completion_tokens";
  /** For tests: stands in for the network. */
  fetch?: typeof fetch;
}

function toBase64(bytes: Uint8Array): string {
  // btoa takes a binary string; build it in slices to stay under the argument
  // limit of String.fromCharCode.
  let binary = "";
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  }
  return btoa(binary);
}

function toContentPart(part: ModelPart): OpenAI.Chat.Completions.ChatCompletionContentPart {
  if (part.type === "text") return { type: "text", text: part.text };
  return {
    type: "image_url",
    image_url: { url: `data:${part.mediaType};base64,${toBase64(part.data)}` },
  };
}

export function openAiCompatibleModel(options: OpenAiCompatibleOptions): Model {
  const { id, baseURL, apiKey, model, reasoning, requestUsage = false, limitField = "max_tokens" } = options;
  const client = new OpenAI({ apiKey, baseURL, fetch: options.fetch, maxRetries: 1 });

  return {
    id,

    async *stream(request, signal): AsyncGenerator<ModelEvent> {
      const stream = await client.chat.completions.create(
        {
          model,
          stream: true,
          ...(requestUsage ? { stream_options: { include_usage: true } } : {}),
          [limitField]: request.maxOutputTokens,
          reasoning_effort: reasoning,
          messages: [
            { role: "system", content: request.system },
            { role: "user", content: request.content.map(toContentPart) },
          ],
        },
        { signal },
      );

      let finishReason: string | null = null;
      let usage: { inputTokens: number; outputTokens: number } | undefined;

      for await (const chunk of stream) {
        const choice = chunk.choices[0];
        // `delta.reasoning_content` (the model's thinking) is deliberately
        // not forwarded: only the answer reaches the student.
        if (choice?.delta?.content) yield { type: "text", text: choice.delta.content };
        if (choice?.finish_reason) finishReason = choice.finish_reason;
        if (chunk.usage) {
          usage = { inputTokens: chunk.usage.prompt_tokens, outputTokens: chunk.usage.completion_tokens };
        }
      }

      if (finishReason !== "stop") {
        throw new Error(`${id} stopped early (finish_reason: ${finishReason ?? "none"}).`);
      }
      if (!usage) throw new Error(`${id} sent no usage with its answer.`);
      yield { type: "finish", usage };
    },
  };
}
