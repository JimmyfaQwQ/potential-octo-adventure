import { beforeEach, describe, expect, it } from "vitest";
import { testEnv } from "./env";
import { cookieOf, emptyDatabase, setupApp } from "./helpers";

const MINUTE = 60 * 1000;

beforeEach(emptyDatabase);

const setup = setupApp;

describe("signing in with an emailed code", () => {
  it("sends a code, accepts it, and keeps the student signed in", async () => {
    const t = setup();

    const sent = await t.post("/auth/code", { email: "  Ada@Example.com " });
    expect(sent.status).toBe(200);
    expect(t.mailbox).toHaveLength(1);
    expect(t.mailbox[0]?.to).toBe("ada@example.com");
    expect(t.mailbox[0]?.subject).toBe(`${t.code()} is your [Name] code`);
    expect(t.code()).toMatch(/^\d{6}$/);

    const verified = await t.post("/auth/verify", {
      email: "ada@example.com",
      code: t.code(),
      timezone: "Europe/Dublin",
    });
    expect(verified.status).toBe(200);
    const setCookie = verified.headers.get("Set-Cookie") ?? "";
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("Secure");
    expect(setCookie).toContain("SameSite=Lax");

    const me = await t.get("/auth/me", cookieOf(verified));
    expect(me.status).toBe(200);
    expect(await me.json()).toEqual({ email: "ada@example.com" });

    const user = await testEnv.DB.prepare(`SELECT timezone FROM users WHERE email = ?`)
      .bind("ada@example.com")
      .first();
    expect(user).toEqual({ timezone: "Europe/Dublin" });
  });

  it("uses one account for a returning student and updates their time zone", async () => {
    const t = setup();
    for (const timezone of ["Europe/Dublin", "Asia/Tokyo"]) {
      await t.post("/auth/code", { email: "ada@example.com" });
      await t.post("/auth/verify", { email: "ada@example.com", code: t.code(), timezone });
      t.advance(2 * MINUTE);
    }
    const { results } = await testEnv.DB.prepare(`SELECT timezone FROM users`).all();
    expect(results).toEqual([{ timezone: "Asia/Tokyo" }]);
  });

  it("knows nobody without a session, and after signing out", async () => {
    const t = setup();
    expect(await (await t.get("/auth/me")).json()).toEqual({ email: null });
    expect(await (await t.get("/auth/me", "session=made-up")).json()).toEqual({ email: null });

    await t.post("/auth/code", { email: "ada@example.com" });
    const cookie = cookieOf(await t.post("/auth/verify", { email: "ada@example.com", code: t.code() }));
    expect(await (await t.get("/auth/me", cookie)).json()).toEqual({ email: "ada@example.com" });

    await t.post("/auth/signout", {}, { Cookie: cookie });
    expect(await (await t.get("/auth/me", cookie)).json()).toEqual({ email: null });
  });

  it("ends a session after thirty days", async () => {
    const t = setup();
    await t.post("/auth/code", { email: "ada@example.com" });
    const cookie = cookieOf(await t.post("/auth/verify", { email: "ada@example.com", code: t.code() }));

    t.advance(29 * 24 * 60 * MINUTE);
    expect(await (await t.get("/auth/me", cookie)).json()).toEqual({ email: "ada@example.com" });
    t.advance(2 * 24 * 60 * MINUTE);
    expect(await (await t.get("/auth/me", cookie)).json()).toEqual({ email: null });
  });
});

describe("codes that should not work", () => {
  it("counts wrong guesses down, then kills the code", async () => {
    const t = setup();
    await t.post("/auth/code", { email: "ada@example.com" });
    const right = t.code();
    const wrong = right === "000000" ? "111111" : "000000";

    for (const triesLeft of [4, 3, 2, 1]) {
      const response = await t.post("/auth/verify", { email: "ada@example.com", code: wrong });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "wrong_code", triesLeft });
    }
    const last = await t.post("/auth/verify", { email: "ada@example.com", code: wrong });
    expect(await last.json()).toEqual({ error: "code_expired" });

    // Even the right code is dead now.
    const tooLate = await t.post("/auth/verify", { email: "ada@example.com", code: right });
    expect(await tooLate.json()).toEqual({ error: "code_expired" });
  });

  it("stops working after ten minutes, after use, and when a newer code is sent", async () => {
    const t = setup();

    await t.post("/auth/code", { email: "ada@example.com" });
    t.advance(11 * MINUTE);
    expect(await (await t.post("/auth/verify", { email: "ada@example.com", code: t.code() })).json()).toEqual(
      { error: "code_expired" },
    );

    await t.post("/auth/code", { email: "ada@example.com" });
    const first = t.code();
    expect((await t.post("/auth/verify", { email: "ada@example.com", code: first })).status).toBe(200);
    expect((await t.post("/auth/verify", { email: "ada@example.com", code: first })).status).toBe(400);

    t.advance(2 * MINUTE);
    await t.post("/auth/code", { email: "ada@example.com" });
    const older = t.code();
    t.advance(2 * MINUTE);
    await t.post("/auth/code", { email: "ada@example.com" });
    if (t.code() !== older) {
      expect((await t.post("/auth/verify", { email: "ada@example.com", code: older })).status).toBe(400);
    }
    expect((await t.post("/auth/verify", { email: "ada@example.com", code: t.code() })).status).toBe(200);
  });

  it("does not accept a code for another address, or a malformed one", async () => {
    const t = setup();
    await t.post("/auth/code", { email: "ada@example.com" });
    expect((await t.post("/auth/verify", { email: "eve@example.com", code: t.code() })).status).toBe(400);
    expect((await t.post("/auth/verify", { email: "ada@example.com", code: "12345" })).status).toBe(400);
  });
});

describe("limits on sending", () => {
  it("sends only to listed addresses when there is a list, as on staging", async () => {
    const t = setup({ SIGN_IN_ALLOWED_EMAILS: "Ada@Example.com, bo@example.com" });

    const stranger = await t.post("/auth/code", { email: "eve@example.com" });
    expect(stranger.status).toBe(403);
    expect(await stranger.json()).toEqual({ error: "not_on_list" });
    expect(t.mailbox).toHaveLength(0);

    expect((await t.post("/auth/code", { email: "ada@example.com" })).status).toBe(200);
    expect(t.mailbox).toHaveLength(1);

    // A list that is set but empty lets nobody in.
    const closed = setup({ SIGN_IN_ALLOWED_EMAILS: "" });
    expect((await closed.post("/auth/code", { email: "ada@example.com" })).status).toBe(403);
  });

  it("rejects something that is not an email address", async () => {
    const t = setup();
    const response = await t.post("/auth/code", { email: "not an email" });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid_email" });
    expect(t.mailbox).toHaveLength(0);
  });

  it("makes 'Send it again' wait a minute", async () => {
    const t = setup();
    await t.post("/auth/code", { email: "ada@example.com" });
    t.advance(20 * 1000);

    const again = await t.post("/auth/code", { email: "ada@example.com" });
    expect(again.status).toBe(429);
    expect(await again.json()).toEqual({ error: "too_soon", retryAfterSeconds: 40 });

    t.advance(41 * 1000);
    expect((await t.post("/auth/code", { email: "ada@example.com" })).status).toBe(200);
    expect(t.mailbox).toHaveLength(2);
  });

  it("sends one address at most five codes an hour", async () => {
    const t = setup();
    for (let i = 0; i < 5; i++) {
      expect((await t.post("/auth/code", { email: "ada@example.com" })).status).toBe(200);
      t.advance(2 * MINUTE);
    }
    const sixth = await t.post("/auth/code", { email: "ada@example.com" });
    expect(await sixth.json()).toEqual({ error: "too_many" });

    t.advance(60 * MINUTE);
    expect((await t.post("/auth/code", { email: "ada@example.com" })).status).toBe(200);
  });

  it("lets one network address ask for at most twenty codes an hour", async () => {
    const t = setup();
    const from = { "x-test-address": "203.0.113.7" };
    for (let i = 0; i < 20; i++) {
      expect((await t.post("/auth/code", { email: `student${i}@example.com` }, from)).status).toBe(200);
    }
    const next = await t.post("/auth/code", { email: "one-more@example.com" }, from);
    expect(await next.json()).toEqual({ error: "too_many" });
    // Someone else is not affected.
    const other = await t.post(
      "/auth/code",
      { email: "one-more@example.com" },
      { "x-test-address": "198.51.100.9" },
    );
    expect(other.status).toBe(200);
  });

  it("says so when the mail cannot be sent, and leaves no usable code behind", async () => {
    const t = setup();
    t.breakMail();
    const response = await t.post("/auth/code", { email: "ada@example.com" });
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "mail_failed" });
    expect(await testEnv.DB.prepare(`SELECT COUNT(*) AS n FROM login_codes`).first()).toEqual({ n: 0 });
  });
});
