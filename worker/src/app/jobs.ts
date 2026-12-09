import type { Job } from "../ports";
import { type ReadPaperDeps, readPaper } from "./read-paper";
import { type ReadQuestionDeps, readQuestion } from "./read-question";

/** What a background job is given. */
export type JobDeps = ReadPaperDeps & ReadQuestionDeps;

/**
 * Runs one background job. The queue delivers a job at least once and
 * retries it when this throws, so every case here must be safe to run twice.
 */
export async function handleJob(job: Job, deps: JobDeps): Promise<void> {
  switch (job.kind) {
    case "delete_files":
      // Deleting a file that is already gone is not an error.
      await deps.files.delete(job.keys);
      return;
    case "read_paper":
      await readPaper(job.paperId, deps);
      return;
    case "read_question":
      await readQuestion(job.questionId, deps);
      return;
  }
}
