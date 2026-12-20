import { Hono } from "hono";
import type { Config } from "../config";
import type { Ports } from "../ports";
import { createAuthRoutes } from "./auth";
import { createLearnRoutes } from "./learn";
import { createModelEntry } from "./model-entry";
import { createPaperRoutes } from "./papers";
import { createQuestionRoutes } from "./questions";
import { createSchemeRoutes } from "./schemes";
import { createWorkingRoutes } from "./working";
import { createYouRoutes } from "./you";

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
  /** companion/list.md, whole: it follows the instruction file for a student who asked to be remembered. */
  listInstructions: string;
  /** companion/turning.md, whole: how the model says which way up a page is. */
  turning: string;
  /** companion/review.md, whole: how the companion writes about a whole paper. */
  reviewInstructions: string;
  /** companion/explore.md, whole: how the companion asks about a topic and writes the picture. */
  exploreInstructions: string;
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
  listInstructions,
  turning,
  reviewInstructions,
  exploreInstructions,
  now = () => new Date(),
  clientAddress = () => null,
}: AppDeps) {
  const entry = createModelEntry({
    db: ports.db,
    model: ports.model,
    readingModel: ports.readingModel,
    config,
    now,
  });

  return (
    new Hono()
      .basePath("/api")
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
          listInstructions,
          config,
          now,
        }),
      )
      // Working on paper: the routes under a question that bring photos of the working.
      .route(
        "/questions",
        createWorkingRoutes({ db: ports.db, files: ports.files, entry, turning, config, now }),
      )
      .route(
        "/papers",
        createPaperRoutes({
          db: ports.db,
          files: ports.files,
          jobs: ports.jobs,
          entry,
          turning,
          reviewInstructions,
          config,
          now,
        }),
      )
      .route(
        "/schemes",
        createSchemeRoutes({
          db: ports.db,
          files: ports.files,
          jobs: ports.jobs,
          entry,
          turning,
          config,
          now,
        }),
      )
      // What the companion knows about the student, and whether it remembers.
      .route("/you", createYouRoutes({ db: ports.db, config, now }))
      // Learn: the syllabus, exploring a topic, and the topic's page.
      .route(
        "/learn",
        createLearnRoutes({ db: ports.db, files: ports.files, entry, exploreInstructions, config, now }),
      )
      .notFound((c) => c.json({ error: "not_found" as const }, 404))
  );
}

/** The route types. The frontend imports this to get a typed client. */
export type AppType = ReturnType<typeof createApp>;
