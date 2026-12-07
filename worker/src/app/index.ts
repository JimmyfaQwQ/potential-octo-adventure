import { Hono } from "hono";
import type { Config } from "../config";
import type { Ports } from "../ports";
import { createAuthRoutes } from "./auth";
import { createDevRoutes } from "./dev";
import { createModelEntry } from "./model-entry";
import { createQuestionRoutes } from "./questions";

/**
 * The backend application: routes and business logic.
 *
 * Nothing under `src/app/` imports Cloudflare types or touches `env`. The app
 * is given the six interfaces from `src/ports/` and reaches a database, a
 * file store, a queue, email, a realtime room or a model only through them.
 * Moving off Cloudflare then means a new entry file and a new set of
 * adapters, with this directory unchanged.
 */

export interface AppDeps {
  ports: Ports;
  config: Config;
  /**
   * The companion's instruction file (companion/instructions.md), whole. It
   * is handed in because reading a file is something each platform does its
   * own way.
   */
  instructions: string;
  /** The clock. Tests replace it to move between days. */
  now?: () => Date;
  /**
   * The network address a request came from, or null when the platform does
   * not say. Each platform has its own way to know this.
   */
  clientAddress?: (request: Request) => string | null;
}

export function createApp({
  ports,
  config,
  instructions,
  now = () => new Date(),
  clientAddress = () => null,
}: AppDeps) {
  const entry = createModelEntry({ db: ports.db, model: ports.model, config, now });

  const app = new Hono().basePath("/api");

  if (config.devToken) {
    app.route("/dev", createDevRoutes({ db: ports.db, entry, token: config.devToken, now }));
  }

  return app
    .get("/health", (c) => c.json({ ok: true as const }))
    .route("/auth", createAuthRoutes({ db: ports.db, mail: ports.mail, config, now, clientAddress }))
    .route(
      "/questions",
      createQuestionRoutes({
        db: ports.db,
        files: ports.files,
        jobs: ports.jobs,
        entry,
        instructions,
        config,
        now,
      }),
    )
    .notFound((c) => c.json({ error: "not_found" as const }, 404));
}

/** The route types. The frontend imports this to get a typed client. */
export type AppType = ReturnType<typeof createApp>;
