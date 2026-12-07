import type { Job, Ports } from "../ports";

/**
 * Runs one background job. The queue delivers a job at least once and
 * retries it when this throws, so every case here must be safe to run twice.
 */
export async function handleJob(job: Job, ports: Pick<Ports, "files">): Promise<void> {
  switch (job.kind) {
    case "delete_files":
      // Deleting a file that is already gone is not an error.
      await ports.files.delete(job.keys);
      return;
  }
}
