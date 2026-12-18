import { zValidator } from "@hono/zod-validator";
import { Hono, type MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { z } from "zod";
import type { Config } from "../config";
import type { Database, Mailer } from "../ports";

/**
 * Signing in. New and returning students use the same two steps: an email
 * address, then the six-digit code sent to it (docs/spec.md, "新用户"). There
 * are no passwords and no third-party sign-in (docs/decisions.md, "合规").
 *
 * A code works once, for a short time, and for a few tries. A session is a
 * random token in an HttpOnly cookie.
 */

const SESSION_COOKIE = "session";
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** The signed-in student, as later routes see them. */
export interface SessionUser {
  userId: string;
  email: string;
  /** IANA zone name from the browser. Decides when their day starts. */
  timezone: string;
  /** Whether they asked the companion to remember how they work; null while they have not been asked. */
  remembers: boolean | null;
}

export type SessionEnv = { Variables: { user: SessionUser } };

export interface AuthDeps {
  db: Database;
  mail: Mailer;
  config: Config;
  now: () => Date;
  /** The network address a request came from, for the per-address limit. */
  clientAddress: (request: Request) => string | null;
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Six digits, each code equally likely. */
function newCode(): string {
  const limit = 4_000_000_000; // the largest multiple of 1,000,000 below 2^32
  const buffer = new Uint32Array(1);
  do crypto.getRandomValues(buffer);
  while ((buffer[0] as number) >= limit);
  return String((buffer[0] as number) % 1_000_000).padStart(6, "0");
}

function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

/** The zone name if the runtime knows it, otherwise UTC. */
function knownTimezone(name: string | undefined): string {
  if (!name) return "UTC";
  try {
    new Intl.DateTimeFormat("en", { timeZone: name });
    return name;
  } catch {
    return "UTC";
  }
}

const email = z.string().trim().toLowerCase().pipe(z.email().max(254));

const codeRequest = z.object({ email });
const verifyRequest = z.object({
  email,
  code: z.string().regex(/^\d{6}$/),
  timezone: z.string().max(64).optional(),
});

/** The student a session cookie belongs to, or null when there is no live session. */
export async function readSession(
  deps: Pick<AuthDeps, "db" | "now">,
  token: string | undefined,
): Promise<SessionUser | null> {
  if (!token) return null;
  const { rows } = await deps.db.query<{
    id: string;
    email: string;
    timezone: string;
    remembers: number | null;
  }>(
    `SELECT users.id, users.email, users.timezone, users.remembers
     FROM sessions JOIN users ON users.id = sessions.user_id
     WHERE sessions.token_hash = ? AND sessions.expires_at > ?`,
    [await sha256(token), deps.now().getTime()],
  );
  const user = rows[0];
  return user
    ? {
        userId: user.id,
        email: user.email,
        timezone: user.timezone,
        remembers: user.remembers === null ? null : user.remembers === 1,
      }
    : null;
}

/** For routes that need a student. Answers 401 when there is no live session. */
export function requireSession(deps: Pick<AuthDeps, "db" | "now">): MiddlewareHandler<SessionEnv> {
  return async (c, next) => {
    const user = await readSession(deps, getCookie(c, SESSION_COOKIE));
    if (!user) return c.json({ error: "signed_out" as const }, 401);
    c.set("user", user);
    await next();
  };
}

export function createAuthRoutes(deps: AuthDeps) {
  const { db, mail, config, now, clientAddress } = deps;
  const limits = config.signIn;

  return (
    new Hono()
      // Step one: send a code.
      .post(
        "/code",
        zValidator("json", codeRequest, (result, c) => {
          if (!result.success) return c.json({ error: "invalid_email" as const }, 400);
        }),
        async (c) => {
          const { email } = c.req.valid("json");
          if (limits.allowedEmails && !limits.allowedEmails.includes(email)) {
            return c.json({ error: "not_on_list" as const }, 403);
          }
          const time = now().getTime();
          const address = clientAddress(c.req.raw);
          const emailKey = `email:${email}`;
          const addressKey = address ? `from:${address}` : null;

          // Old rows are only needed for the hourly counts.
          await db.query(`DELETE FROM login_sends WHERE sent_at < ?`, [time - DAY]);

          const recent = await db.query<{ key: string; sends: number; latest: number }>(
            `SELECT key, COUNT(*) AS sends, MAX(sent_at) AS latest FROM login_sends
             WHERE key IN (?, ?) AND sent_at > ? GROUP BY key`,
            [emailKey, addressKey ?? emailKey, time - HOUR],
          );
          const forEmail = recent.rows.find((row) => row.key === emailKey);
          const forAddress = addressKey ? recent.rows.find((row) => row.key === addressKey) : undefined;

          const waitMs = (forEmail?.latest ?? 0) + limits.resendAfterSeconds * 1000 - time;
          if (waitMs > 0) {
            return c.json({ error: "too_soon" as const, retryAfterSeconds: Math.ceil(waitMs / 1000) }, 429);
          }
          if (
            (forEmail?.sends ?? 0) >= limits.codesPerEmailPerHour ||
            (forAddress?.sends ?? 0) >= limits.codesPerAddressPerHour
          ) {
            return c.json({ error: "too_many" as const }, 429);
          }

          const code = newCode();
          await db.batch([
            {
              sql: `INSERT INTO login_codes (email, code_hash, expires_at, tries_left) VALUES (?, ?, ?, ?)
                    ON CONFLICT (email) DO UPDATE SET
                      code_hash = excluded.code_hash,
                      expires_at = excluded.expires_at,
                      tries_left = excluded.tries_left`,
              params: [
                email,
                await sha256(`${email}:${code}`),
                time + limits.codeMinutes * 60 * 1000,
                limits.triesPerCode,
              ],
            },
            { sql: `INSERT INTO login_sends (key, sent_at) VALUES (?, ?)`, params: [emailKey, time] },
            ...(addressKey
              ? [{ sql: `INSERT INTO login_sends (key, sent_at) VALUES (?, ?)`, params: [addressKey, time] }]
              : []),
          ]);

          try {
            await mail.send({
              to: email,
              subject: `${code} is your ${config.productName} code`,
              text:
                `Your code is ${code}.\n\n` +
                `It works for ${limits.codeMinutes} minutes. ` +
                `If you didn't ask for it, you can ignore this email.\n\n` +
                `From ${config.productName}\n`,
            });
          } catch (error) {
            console.error("sign-in mail failed", error);
            // The code never reached anyone, so it must not stay usable.
            await db.query(`DELETE FROM login_codes WHERE email = ?`, [email]);
            return c.json({ error: "mail_failed" as const }, 502);
          }

          return c.json({ ok: true as const, resendAfterSeconds: limits.resendAfterSeconds });
        },
      )

      // Step two: trade the code for a session.
      .post(
        "/verify",
        zValidator("json", verifyRequest, (result, c) => {
          if (!result.success) return c.json({ error: "wrong_code" as const, triesLeft: null }, 400);
        }),
        async (c) => {
          const { email, code, timezone } = c.req.valid("json");
          const time = now().getTime();

          // Every guess uses up a try before it is checked, so guesses made at
          // the same moment cannot share one.
          const guess = await db.query<{ code_hash: string; tries_left: number }>(
            `UPDATE login_codes SET tries_left = tries_left - 1
             WHERE email = ? AND tries_left > 0 AND expires_at > ?
             RETURNING code_hash, tries_left`,
            [email, time],
          );
          const row = guess.rows[0];
          if (!row) return c.json({ error: "code_expired" as const }, 400);

          if (row.code_hash !== (await sha256(`${email}:${code}`))) {
            if (row.tries_left === 0) return c.json({ error: "code_expired" as const }, 400);
            return c.json({ error: "wrong_code" as const, triesLeft: row.tries_left }, 400);
          }

          const token = newToken();
          const sessionMs = limits.sessionDays * DAY;
          const results = await db.batch([
            { sql: `DELETE FROM login_codes WHERE email = ?`, params: [email] },
            {
              // The same step signs a new student up and a returning one in.
              sql: `INSERT INTO users (id, email, timezone, created_at) VALUES (?, ?, ?, ?)
                    ON CONFLICT (email) DO UPDATE SET timezone = excluded.timezone
                    RETURNING id`,
              params: [crypto.randomUUID(), email, knownTimezone(timezone), time],
            },
            {
              sql: `INSERT INTO sessions (token_hash, user_id, created_at, expires_at)
                    SELECT ?, id, ?, ? FROM users WHERE email = ?`,
              params: [await sha256(token), time, time + sessionMs, email],
            },
          ]);
          if (!results[1]?.rows[0]) throw new Error("Signing in created no user row.");

          setCookie(c, SESSION_COOKIE, token, {
            httpOnly: true,
            // Local development runs on plain http://localhost.
            secure: new URL(c.req.url).protocol === "https:",
            sameSite: "Lax",
            path: "/",
            maxAge: Math.floor(sessionMs / 1000),
          });
          return c.json({ ok: true as const, email });
        },
      )

      // Who is signed in. Signed out is an ordinary answer here, not an error:
      // every visitor's browser asks this once when the page loads.
      .get("/me", async (c) => {
        const user = await readSession(deps, getCookie(c, SESSION_COOKIE));
        return c.json({ email: user?.email ?? null });
      })

      .post("/signout", async (c) => {
        const token = getCookie(c, SESSION_COOKIE);
        if (token) await db.query(`DELETE FROM sessions WHERE token_hash = ?`, [await sha256(token)]);
        deleteCookie(c, SESSION_COOKIE, { path: "/" });
        return c.json({ ok: true as const });
      })
  );
}
