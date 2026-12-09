/**
 * The six interfaces from docs/decisions.md. They are the only way the
 * backend reaches anything outside itself. Code under `src/app/` imports from
 * here and from nowhere platform-specific.
 */
import type { Database } from "./database";
import type { Mailer } from "./email";
import type { FileStore } from "./files";
import type { Model } from "./model";
import type { JobQueue } from "./queue";

export type * from "./database";
export type * from "./email";
export type * from "./files";
export type * from "./model";
export type * from "./queue";
export type * from "./rooms";

/** What the platform entry file hands to the app. */
export interface Ports {
  db: Database;
  files: FileStore;
  jobs: JobQueue;
  mail: Mailer;
  /** The model that speaks to the student. */
  model: Model;
  /** The model for plain reading, such as cutting a paper. See `readingModel` in src/config.ts. */
  readingModel: Model;
  // `rooms: Rooms` joins when phone pairing is built. See ./rooms.ts.
}
