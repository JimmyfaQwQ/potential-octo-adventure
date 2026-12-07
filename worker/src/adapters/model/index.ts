import type { Model } from "../../ports";
import { fakeModel, isFakeScript } from "./fake";
import { openAiCompatibleModel, type Reasoning } from "./openai-compatible";

/**
 * Turns the `MODEL` setting into a model. This is the one place that knows
 * which providers exist; it runs both in the Worker and in the Node eval
 * scripts.
 *
 *   fake                          the fake model, "direction" script
 *   fake:complete                 the fake model with a named script
 *   workers-ai:@cf/<author>/<id>  a model hosted by Cloudflare Workers AI
 *   deepseek:deepseek-flash       DeepSeek's own API (development only: its
 *                                 terms allow using inputs to improve its
 *                                 services, so no student work goes there)
 *   openai:<model id>             OpenAI's own API, on the project owner's
 *                                 account, which has zero data retention and
 *                                 is opted out of training and sharing
 *
 * On Workers AI the id must start with "@cf/". The same model name without
 * that prefix is a different catalogue: it may be routed to other companies,
 * which handle data under their own terms.
 */

export interface ModelSecrets {
  CLOUDFLARE_ACCOUNT_ID?: string;
  /** A Cloudflare API token with Workers AI permission. */
  CLOUDFLARE_API_TOKEN?: string;
  DEEPSEEK_API_KEY?: string;
  /** A key for OpenAI's own API. */
  OPENAI_API_KEY?: string;
  /** "none", "low" (default), "medium" or "high". See DEFAULT_REASONING. */
  MODEL_REASONING?: string;
}

export interface SelectOptions {
  /** Development only: pause between the fake model's words. */
  fakeWordDelayMs?: number;
}

const REASONING: readonly string[] = ["none", "low", "medium", "high"];

/**
 * "low", from a first measurement on 2026-12-07 with DeepSeek V4.1 Flash on a
 * complete page of working: with thinking off it gave a direction anyway in
 * 3 runs of 3, and in 2 of them told the student to check a unit that was
 * already converted on the page. With "low" it answered "Nothing I'd change"
 * in 3 of 3. The price was about 0.8 s more before the first sentence and
 * about a third more cost. One synthetic page is thin evidence; the real
 * test set decides.
 */
export const DEFAULT_REASONING: Reasoning = "low";

function need(secrets: ModelSecrets, name: keyof ModelSecrets): string {
  const value = secrets[name];
  if (!value) throw new Error(`${name} is not set.`);
  return value;
}

export function selectModel(name: string, secrets: ModelSecrets, options: SelectOptions = {}): Model {
  const separator = name.indexOf(":");
  const provider = separator === -1 ? name : name.slice(0, separator);
  const rest = separator === -1 ? "" : name.slice(separator + 1);

  if (provider === "fake") {
    const script = rest || "direction";
    if (!isFakeScript(script)) throw new Error(`Unknown fake model script "${script}".`);
    return fakeModel({ script, wordDelayMs: options.fakeWordDelayMs });
  }

  const reasoning = (secrets.MODEL_REASONING || DEFAULT_REASONING) as Reasoning;
  if (!REASONING.includes(reasoning)) throw new Error(`Unknown MODEL_REASONING "${reasoning}".`);

  if (provider === "workers-ai") {
    if (!rest.startsWith("@cf/")) {
      throw new Error(
        'A Workers AI model id must start with "@cf/", for example "workers-ai:@cf/author/model".',
      );
    }
    const account = need(secrets, "CLOUDFLARE_ACCOUNT_ID");
    return openAiCompatibleModel({
      id: name,
      baseURL: `https://api.cloudflare.com/client/v4/accounts/${account}/ai/v1`,
      apiKey: need(secrets, "CLOUDFLARE_API_TOKEN"),
      model: rest,
      reasoning,
      requestUsage: true,
    });
  }

  if (provider === "deepseek") {
    if (!rest) throw new Error('MODEL "deepseek" needs a model id, for example "deepseek:deepseek-flash".');
    return openAiCompatibleModel({
      id: name,
      baseURL: "https://api.deepseek.com",
      apiKey: need(secrets, "DEEPSEEK_API_KEY"),
      model: rest,
      reasoning,
    });
  }

  if (provider === "openai") {
    if (!rest) throw new Error('MODEL "openai" needs a model id, for example "openai:<model id>".');
    return openAiCompatibleModel({
      id: name,
      baseURL: "https://api.openai.com/v1",
      apiKey: need(secrets, "OPENAI_API_KEY"),
      model: rest,
      reasoning,
      requestUsage: true,
      limitField: "max_completion_tokens",
    });
  }

  throw new Error(`Unknown model "${name}".`);
}
