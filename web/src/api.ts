/**
 * The typed client for the backend. Route types come straight from the
 * Worker's code, so a changed route shows up here as a type error.
 */
import { hc } from "hono/client";
import type { AppType } from "worker/src/app/index";

export const api = hc<AppType>("/").api;
