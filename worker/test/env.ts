import type { D1Migration } from "cloudflare:test";
import { env } from "cloudflare:workers";

/** The bindings the tests run with: wrangler.jsonc plus vitest.config.ts. */
export const testEnv = env as Env & {
  EMAIL: SendEmail;
  FILES: R2Bucket;
  DEV_TOKEN: string;
  MODEL: string;
  TEST_MIGRATIONS: D1Migration[];
};
