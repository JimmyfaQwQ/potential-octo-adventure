import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { formatVersion, initSync } from "../../core/pkg/ink_core.js";

// The browser fetches the .wasm file; here the same build output is loaded
// from disk. evals/ relies on this to rasterise pages in Node, so this test
// also guards the "one build, browser and Node" assumption.
describe("the ink core, loaded in Node", () => {
  it("instantiates from bytes and answers a call", () => {
    const bytes = readFileSync(new URL("../../core/pkg/ink_core_bg.wasm", import.meta.url));
    initSync({ module: bytes });
    expect(formatVersion()).toBe(1);
  });
});
