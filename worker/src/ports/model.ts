/**
 * Interface 6 of 6: the model.
 *
 * Every model call in the product goes through this one shape, so changing
 * models is a configuration change. Implementations only translate between
 * this shape and a provider's API. They do not count calls, record cost or
 * enforce the daily ceiling: that is the job of the single entry point in
 * `src/app/model-entry.ts`, which is the only code allowed to call a `Model`.
 */

export type ModelPart =
  | { type: "text"; text: string }
  | { type: "image"; mediaType: "image/png" | "image/jpeg" | "image/webp"; data: Uint8Array };

export interface ModelRequest {
  /** The companion's instructions. */
  system: string;
  /** What the student brought: the page image, the question, any text. */
  content: ModelPart[];
  maxOutputTokens: number;
}

export interface ModelUsage {
  inputTokens: number;
  outputTokens: number;
}

export type ModelEvent =
  /** A piece of the answer, in order. */
  | { type: "text"; text: string }
  /** Always the last event of a successful answer. */
  | { type: "finish"; usage: ModelUsage };

export interface Model {
  /** The model's name as it appears in configuration and in the accounts. */
  readonly id: string;

  /**
   * Streams one answer. Throws (from the iterator) if the provider fails or
   * the answer is cut off; aborting `signal` stops it.
   */
  stream(request: ModelRequest, signal?: AbortSignal): AsyncIterable<ModelEvent>;
}
