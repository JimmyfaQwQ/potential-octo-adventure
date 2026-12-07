import { createExecutionContext, createMessageBatch, getQueueResult } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { d1Database } from "../src/adapters/cloudflare/d1";
import { cloudflareMailer } from "../src/adapters/cloudflare/email";
import { r2FileStore } from "../src/adapters/cloudflare/r2";
import { selectModel } from "../src/adapters/model/index";
import { openAiCompatibleModel } from "../src/adapters/model/openai-compatible";
import worker from "../src/index";
import type { Job, ModelEvent } from "../src/ports";
import { testEnv } from "./env";

describe("the database on D1", () => {
  const db = d1Database(testEnv.DB);

  it("returns rows and the number of changes", async () => {
    const inserted = await db.query(
      `INSERT INTO users (id, email, created_at) VALUES (?, ?, ?) RETURNING id, timezone`,
      ["u1", "u1@example.test", 1],
    );
    expect(inserted).toEqual({ rows: [{ id: "u1", timezone: "UTC" }], changes: 1 });
  });

  it("applies a batch entirely or not at all", async () => {
    const add = (id: string, email: string) => ({
      sql: `INSERT INTO users (id, email, created_at) VALUES (?, ?, 0)`,
      params: [id, email],
    });
    // The third statement breaks the UNIQUE constraint on email.
    await expect(
      db.batch([add("a", "a@example.test"), add("b", "b@example.test"), add("c", "a@example.test")]),
    ).rejects.toThrow();

    const { rows } = await db.query<{ n: number }>(
      `SELECT COUNT(*) AS n FROM users WHERE id IN ('a', 'b', 'c')`,
    );
    expect(rows[0]?.n).toBe(0);
    expect(await db.batch([])).toEqual([]);
  });
});

describe("file storage on R2", () => {
  const files = r2FileStore(testEnv.FILES);
  const bytes = new TextEncoder().encode("a photo, pretend");

  it("stores bytes and a stream, reads them back, and deletes", async () => {
    await files.put("q/1/bytes", bytes, { contentType: "image/jpeg", size: bytes.length });
    await files.put("q/1/stream", new Blob([bytes]).stream(), {
      contentType: "image/png",
      size: bytes.length,
    });

    const fromStream = await files.get("q/1/stream");
    expect(fromStream).toMatchObject({ contentType: "image/png", size: bytes.length });
    expect(await new Response(fromStream?.body).text()).toBe("a photo, pretend");
    expect((await files.get("q/1/bytes"))?.contentType).toBe("image/jpeg");

    await files.delete(["q/1/bytes", "q/1/stream", "q/1/never-existed"]);
    expect(await files.get("q/1/bytes")).toBeNull();
    expect(await files.get("q/1/stream")).toBeNull();
  });
});

describe("the task queue", () => {
  it("delivers a delete_files job to the handler, which deletes the files", async () => {
    await testEnv.FILES.put("q/2/photo", "x");
    const job: Job = { kind: "delete_files", keys: ["q/2/photo"] };

    const batch = createMessageBatch<Job>("poa-local-jobs", [
      { id: "m1", timestamp: new Date(), body: job, attempts: 1 },
    ]);
    const ctx = createExecutionContext();
    await worker.queue(batch, testEnv);
    const result = await getQueueResult(batch, ctx);

    expect(result.explicitAcks).toEqual(["m1"]);
    expect(await testEnv.FILES.get("q/2/photo")).toBeNull();
  });
});

describe("email on the send_email binding", () => {
  it("accepts a message (locally it is printed, not sent)", async () => {
    const mail = cloudflareMailer(testEnv.EMAIL, "hello@example.org");
    await expect(
      mail.send({ to: "ada@example.com", subject: "Your code", text: "417 902" }),
    ).resolves.toBeUndefined();
  });
});

describe("the OpenAI-compatible adapter", () => {
  const provider = {
    id: "deepseek:deepseek-flash",
    baseURL: "https://api.deepseek.com",
    apiKey: "test",
    reasoning: "none",
  } as const;

  const sse = (chunks: object[]) =>
    new Response(`${chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("")}data: [DONE]\n\n`, {
      headers: { "Content-Type": "text/event-stream" },
    });

  const chunk = (delta: object, finish: string | null = null, usage?: object) => ({
    id: "c1",
    object: "chat.completion.chunk",
    created: 0,
    model: "deepseek-flash",
    choices: [{ index: 0, delta, finish_reason: finish }],
    ...(usage ? { usage } : {}),
  });

  async function collect(events: AsyncIterable<ModelEvent>) {
    const all: ModelEvent[] = [];
    for await (const event of events) all.push(event);
    return all;
  }

  it("sends the image as a data URL and streams the answer and the usage", async () => {
    let sent:
      | { model: string; reasoning_effort: string; messages: { role: string; content: unknown }[] }
      | undefined;
    const model = openAiCompatibleModel({
      ...provider,
      model: "deepseek-flash",
      fetch: async (_url, init) => {
        sent = JSON.parse(String(init?.body));
        return sse([
          chunk({ role: "assistant", reasoning_content: "thinking, not shown" }),
          chunk({ content: "You wrote " }),
          chunk({ content: "the balance first." }, "stop", {
            prompt_tokens: 900,
            completion_tokens: 12,
            total_tokens: 912,
          }),
        ]);
      },
    });

    const events = await collect(
      model.stream({
        system: "instructions",
        content: [
          { type: "image", mediaType: "image/png", data: new Uint8Array([1, 2, 3]) },
          { type: "text", text: "the question" },
        ],
        maxOutputTokens: 300,
      }),
    );

    expect(events).toEqual([
      { type: "text", text: "You wrote " },
      { type: "text", text: "the balance first." },
      { type: "finish", usage: { inputTokens: 900, outputTokens: 12 } },
    ]);
    expect(model.id).toBe("deepseek:deepseek-flash");
    expect(sent).toMatchObject({ model: "deepseek-flash", reasoning_effort: "none" });
    expect(sent?.messages[0]).toEqual({ role: "system", content: "instructions" });
    expect(sent?.messages[1]?.content).toEqual([
      { type: "image_url", image_url: { url: "data:image/png;base64,AQID" } },
      { type: "text", text: "the question" },
    ]);
  });

  it("names the answer's length limit the way the provider wants it", async () => {
    const bodies: Record<string, unknown>[] = [];
    const answer = async (_url: unknown, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      return sse([
        chunk({ content: "ok" }, "stop", { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 }),
      ]);
    };
    const request = { system: "s", content: [{ type: "text" as const, text: "q" }], maxOutputTokens: 300 };

    await collect(openAiCompatibleModel({ ...provider, model: "m", fetch: answer }).stream(request));
    await collect(
      openAiCompatibleModel({
        ...provider,
        model: "m",
        fetch: answer,
        limitField: "max_completion_tokens",
        requestUsage: true,
      }).stream(request),
    );

    expect(bodies[0]).toMatchObject({ max_tokens: 300 });
    expect(bodies[0]).not.toHaveProperty("max_completion_tokens");
    // OpenAI's own newer models refuse "max_tokens", and send usage only when asked.
    expect(bodies[1]).toMatchObject({ max_completion_tokens: 300, stream_options: { include_usage: true } });
    expect(bodies[1]).not.toHaveProperty("max_tokens");
  });

  it("fails when the answer is cut off", async () => {
    const model = openAiCompatibleModel({
      ...provider,
      model: "deepseek-flash",
      fetch: async () =>
        sse([chunk({ content: "You wrote" }, "length", { prompt_tokens: 1, completion_tokens: 1 })]),
    });
    await expect(
      collect(model.stream({ system: "s", content: [{ type: "text", text: "t" }], maxOutputTokens: 1 })),
    ).rejects.toThrow("stopped early");
  });
});

describe("choosing a model from the MODEL setting", () => {
  it("understands the fake model and its scripts", () => {
    expect(selectModel("fake", {}).id).toBe("fake");
    expect(selectModel("fake:complete", {}).id).toBe("fake:complete");
    expect(() => selectModel("fake:nonsense", {})).toThrow("Unknown fake model script");
  });

  it("needs a key and a model id for DeepSeek", () => {
    expect(() => selectModel("deepseek:deepseek-flash", {})).toThrow("DEEPSEEK_API_KEY");
    expect(() => selectModel("deepseek", { DEEPSEEK_API_KEY: "k" })).toThrow("needs a model id");
    expect(selectModel("deepseek:deepseek-flash", { DEEPSEEK_API_KEY: "k" }).id).toBe(
      "deepseek:deepseek-flash",
    );
  });

  it("needs an account, a token and an @cf/ id for Workers AI", () => {
    const name = "workers-ai:@cf/deepseek-ai/deepseek-v4.1-flash-1017";
    const secrets = { CLOUDFLARE_ACCOUNT_ID: "a", CLOUDFLARE_API_TOKEN: "t" };
    expect(selectModel(name, secrets).id).toBe(name);
    expect(() => selectModel(name, { CLOUDFLARE_ACCOUNT_ID: "a" })).toThrow("CLOUDFLARE_API_TOKEN");
    expect(() => selectModel(name, { CLOUDFLARE_API_TOKEN: "t" })).toThrow("CLOUDFLARE_ACCOUNT_ID");
    // Without the prefix the name belongs to the third-party catalogue.
    expect(() => selectModel("workers-ai:deepseek-ai/deepseek-v4.1-flash-1017", secrets)).toThrow('"@cf/"');
    expect(() => selectModel(name, { ...secrets, MODEL_REASONING: "lots" })).toThrow("MODEL_REASONING");
  });

  it("needs a key and a model id for OpenAI", () => {
    expect(() => selectModel("openai:some-model", {})).toThrow("OPENAI_API_KEY");
    expect(() => selectModel("openai", { OPENAI_API_KEY: "k" })).toThrow("needs a model id");
    expect(selectModel("openai:some-model", { OPENAI_API_KEY: "k" }).id).toBe("openai:some-model");
  });

  it("rejects a name it does not know", () => {
    expect(() => selectModel("gpt", {})).toThrow('Unknown model "gpt"');
  });
});
