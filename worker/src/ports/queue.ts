/**
 * Interface 3 of 6: the task queue.
 *
 * For work that must finish even if the request that started it is long gone,
 * and that should be retried when it fails. The app sends jobs through
 * `JobQueue`; the platform delivers each job to `handleJob` in
 * `src/app/jobs.ts`, at least once, so handlers must be safe to run twice.
 */

/**
 * Every kind of background job.
 *
 * `delete_files`: remove files from storage after their database rows are
 * gone. It is a job, not part of the request, so that a failed delete is
 * retried: a student who deletes a question must not be left with its photo
 * sitting in storage because one call failed.
 *
 * `read_paper`: show the pages of a paper to the model and keep what it
 * says about where the questions are. It is a job so that the reading
 * finishes even if the student closes the page while it runs.
 *
 * `read_question`: read a question's name, parts and marks off its picture.
 *
 * `read_scheme`: show the pages of a mark scheme to the model and keep
 * where it says each question's marking is. `read_scheme_points`: copy out
 * the marking points of one question found in it.
 *
 * `notice`: go through the tries of one student that are over and have not
 * been gone through, and keep what the companion noticed in them
 * (app/notice.ts). It is sent when a try ends, and again, delayed, after
 * every look, for the try a student walks away from.
 */
export type Job =
  | { kind: "delete_files"; keys: string[] }
  | { kind: "read_paper"; paperId: string }
  | { kind: "read_question"; questionId: string }
  | { kind: "read_scheme"; schemeId: string }
  | { kind: "read_scheme_points"; schemeId: string; questionId: string }
  | { kind: "notice"; userId: string };

export interface JobQueue {
  send(job: Job, options?: { delaySeconds?: number }): Promise<void>;
}
