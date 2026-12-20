import { createApp } from "../src/app/index";
import { handleJob } from "../src/app/jobs";
import { createModelEntry } from "../src/app/model-entry";
import { loadConfig } from "../src/config";
import { buildPorts } from "../src/index";
import type { EmailMessage, Job } from "../src/ports";
import { testEnv } from "./env";

/**
 * The app as the tests use it: real local storage (D1 and R2), a mailbox the
 * test can read, a clock it can move, and background jobs that run at once
 * so a test can check their effect.
 */
export function setupApp(vars: Parameters<typeof loadConfig>[0] = {}) {
  const config = loadConfig(vars);
  const ports = buildPorts(testEnv, config);
  const mailbox: EmailMessage[] = [];
  const jobs: Job[] = [];
  let failMail = false;
  let time = new Date("2026-12-07T12:00:00Z").getTime();
  let holdJobs = false;
  const now = () => new Date(time);
  const jobDeps = {
    db: ports.db,
    files: ports.files,
    // Replaced below by the queue the tests can hold, once it exists.
    jobs: ports.jobs,
    entry: createModelEntry({
      db: ports.db,
      model: ports.model,
      readingModel: ports.readingModel,
      config,
      now,
    }),
    cutting: "The cutting instructions, as the tests know them.",
    parts: "The instructions for reading parts, as the tests know them.",
    schemeCutting: "The instructions for finding questions in a mark scheme, as the tests know them.",
    schemePoints: "The instructions for reading marking points, as the tests know them.",
    config,
    now,
  };

  // A job that queues another (reading a mark scheme) goes through the same queue as the routes.
  const queue = {
    async send(job: Job) {
      jobs.push(job);
      if (!holdJobs) await handleJob(job, jobDeps);
    },
  };
  jobDeps.jobs = queue;

  const app = createApp({
    config,
    instructions: "The instruction file, as the tests know it.",
    listInstructions: "The instructions for the list, as the tests know them.",
    turning: "The turning instructions, as the tests know them.",
    reviewInstructions: "The instructions for a review, as the tests know them.",
    exploreInstructions: "The instructions for exploring, as the tests know them.",
    now,
    clientAddress: (request) => request.headers.get("x-test-address"),
    ports: {
      ...ports,
      mail: {
        async send(message) {
          if (failMail) throw new Error("mail is down");
          mailbox.push(message);
        },
      },
      jobs: queue,
    },
  });

  const request = (path: string, init: RequestInit = {}) =>
    app.request(`https://example.test/api${path}`, init);

  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    request(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    });

  /** The code in the latest mail. */
  const code = () => /Your code is (\d{6})\./.exec(mailbox.at(-1)?.text ?? "")?.[1] ?? "";

  return {
    mailbox,
    jobs,
    request,
    post,
    code,
    get: (path: string, cookie?: string) => request(path, { headers: cookie ? { Cookie: cookie } : {} }),
    advance: (ms: number) => {
      time += ms;
    },
    /** From now on jobs are only recorded, as if the queue had not delivered them yet. */
    holdJobs: () => {
      holdJobs = true;
    },
    /** Runs a job now, as the queue would. */
    runJob: (job: Job) => handleJob(job, jobDeps),
    breakMail: () => {
      failMail = true;
    },
    /** Signs a student in through the real routes and returns their cookie. */
    async signIn(email: string): Promise<string> {
      await post("/auth/code", { email });
      return cookieOf(await post("/auth/verify", { email, code: code() }));
    },
  };
}

/** The "name=value" part of a Set-Cookie header. */
export const cookieOf = (response: Response) =>
  (response.headers.get("Set-Cookie") ?? "").split(";")[0] ?? "";

/** Empties every table and the file bucket, since storage is shared by the tests in a file. */
export async function emptyDatabase() {
  await testEnv.DB.batch(
    [
      "topic_pages",
      "exploration_turns",
      "explorations",
      "calculations",
      "observation_evidence",
      "observations",
      "looks",
      "working_pages",
      "question_tries",
      "question_schemes",
      "scheme_pages",
      "schemes",
      "paper_pages",
      "papers",
      "page_days",
      "questions",
      "model_calls",
      "login_codes",
      "login_sends",
      "sessions",
      "users",
    ].map((table) => testEnv.DB.prepare(`DELETE FROM ${table}`)),
  );
  const { objects } = await testEnv.FILES.list();
  if (objects.length > 0) await testEnv.FILES.delete(objects.map((object) => object.key));
}
