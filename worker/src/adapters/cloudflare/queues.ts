import type { Job, JobQueue } from "../../ports";

/** The sending side of the task queue on Cloudflare Queues. */
export function cloudflareJobQueue(queue: Queue<Job>): JobQueue {
  return {
    async send(job, options) {
      await queue.send(job, { delaySeconds: options?.delaySeconds });
    },
  };
}

/**
 * The receiving side. Each message is handled and acknowledged on its own, so
 * one failing job is retried without redoing the others in its batch.
 */
export async function consumeBatch(batch: MessageBatch<Job>, handle: (job: Job) => Promise<void>) {
  for (const message of batch.messages) {
    try {
      await handle(message.body);
      message.ack();
    } catch (error) {
      console.error("job failed, will be retried", message.body.kind, error);
      message.retry();
    }
  }
}
