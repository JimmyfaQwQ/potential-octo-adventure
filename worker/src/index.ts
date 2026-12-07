// The instruction file is bundled into the Worker as text. It lives at the
// top of the repository because it is public and the eval scripts read it too.
import instructions from "../../companion/instructions.md?raw";
import { d1Database } from "./adapters/cloudflare/d1";
import { cloudflareMailer } from "./adapters/cloudflare/email";
import { cloudflareJobQueue, consumeBatch } from "./adapters/cloudflare/queues";
import { r2FileStore } from "./adapters/cloudflare/r2";
import { type ModelSecrets, selectModel } from "./adapters/model";
import { createApp } from "./app/index";
import { handleJob } from "./app/jobs";
import { type Config, type ConfigVars, loadConfig } from "./config";
import type { FileStore, Job, Mailer, Ports } from "./ports";

/**
 * The Cloudflare Workers entry.
 *
 * This is the one file that knows the code runs on Workers. It builds the
 * Cloudflare implementations of the interfaces from `env` and hands them to
 * the app.
 */

// Vars and secrets are declared here rather than taken from the generated
// `Env`, because `wrangler types` only sees the ones present on the machine
// that runs it.
export type WorkerEnv = Env & ConfigVars & ModelSecrets & { EMAIL?: SendEmail; FILES?: R2Bucket };

// A missing binding must not take the whole Worker down, only the feature
// that needs it. Staging has no sending domain and no R2 bucket yet.
const emailNotConfigured: Mailer = {
  async send() {
    throw new Error("Email is not configured in this environment (no EMAIL binding).");
  },
};

const filesNotConfigured: FileStore = {
  async put() {
    throw new Error("File storage is not configured in this environment (no FILES binding).");
  },
  async get() {
    throw new Error("File storage is not configured in this environment (no FILES binding).");
  },
  async delete() {
    throw new Error("File storage is not configured in this environment (no FILES binding).");
  },
};

/** The Cloudflare implementations of the interfaces. Tests use this too. */
export function buildPorts(env: WorkerEnv, config: Config): Ports {
  return {
    db: d1Database(env.DB),
    files: env.FILES ? r2FileStore(env.FILES) : filesNotConfigured,
    jobs: cloudflareJobQueue(env.JOBS as Queue<Job>),
    mail: env.EMAIL ? cloudflareMailer(env.EMAIL, config.mailFrom) : emailNotConfigured,
    model: selectModel(config.model, env, { fakeWordDelayMs: config.fakeWordDelayMs }),
  };
}

function build(env: WorkerEnv) {
  const config = loadConfig(env);
  const ports = buildPorts(env, config);
  // Cloudflare puts the visitor's address in this header on every request.
  const clientAddress = (request: Request) => request.headers.get("CF-Connecting-IP");
  return { ports, app: createApp({ ports, config, instructions, clientAddress }) };
}

// `env` is the same object for the life of an isolate, so the app and its
// routes are built once per isolate, not once per request.
const built = new WeakMap<WorkerEnv, ReturnType<typeof build>>();

function forEnv(env: WorkerEnv) {
  let entry = built.get(env);
  if (!entry) {
    entry = build(env);
    built.set(env, entry);
  }
  return entry;
}

export default {
  fetch: (request, env, ctx) => forEnv(env).app.fetch(request, env, ctx),

  queue: (batch, env) => {
    const { ports } = forEnv(env);
    return consumeBatch(batch as MessageBatch<Job>, (job) => handleJob(job, ports));
  },
} satisfies ExportedHandler<WorkerEnv>;
