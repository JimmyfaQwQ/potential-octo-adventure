/**
 * Loads the ink core (Rust compiled to WebAssembly) and re-exports it.
 *
 * This is the only file that imports from core/pkg, so the rest of the
 * frontend does not depend on where the build output lives. Run
 * `npm run build:core` to produce core/pkg.
 */
import init, * as core from "../../core/pkg/ink_core.js";

export type InkCore = typeof core;

let loading: Promise<InkCore> | undefined;

/** Fetches and instantiates the wasm module once; later calls reuse it. */
export function loadInk(): Promise<InkCore> {
  loading ??= init().then(() => core);
  return loading;
}
