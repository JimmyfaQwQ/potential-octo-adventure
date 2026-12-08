import type { Job } from "../ports";
import { type ReadPaperDeps, readPaper } from "./read-paper";

/**
 * Runs one background job. The queue delivers a job at least once and
 * retries it when this throws, so every case here must be safe to run twice.
 */
export async function handleJob(job: Job, deps: ReadPaperDeps): Promise<void> {
  switch (job.kind) {
    case "delete_files":
      // Deleting a file that is already gone is not an error.
      await deps.files.delete(job.keys);
      return;
    case "read_paper":
      await readPaper(job.paperId, deps);
      return;
  }
}
