import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { mediaTypeOf, readManifest } from "../manifest";

const samples = join(dirname(fileURLToPath(import.meta.url)), "../samples");

describe("the sample test set", () => {
  it("has a valid manifest whose images exist", async () => {
    const manifest = await readManifest(samples);
    expect(manifest.items.map((item) => item.id)).toEqual([
      "incline-slip",
      "incline-off-track",
      "incline-complete",
      "vector-choice-only",
      "vector-choice-wrong",
      "incline-number-only",
      "incline-second-changed",
      "incline-second-two-answers",
      "incline-second-elsewhere",
      "heater-crossed-out",
      "heater-second-crossed-out",
      "car-power-of-ten",
      "car-two-parts",
      "incline-carried",
      "car-part-one-only",
      "car-part-two-current",
      "incline-scheme-slip",
      "incline-scheme-thin",
      "incline-own-thin",
      "incline-scheme-full",
      "incline-again-fixed",
      "incline-again-route",
      "incline-again-slipped",
      "incline-again-sound",
      "incline-again-unseen",
      "vector-again",
      "car-again-right",
      "car-again-same",
      "car-again-parts",
      "incline-known-gone",
      "incline-known-again",
      "incline-known-route",
      "car-known-two",
      "kettle-left-finish",
      "kettle-left-next",
      "kettle-left-lately",
      "kettle-right",
      "kettle-wrong-sum",
      "kettle-wrong-unit",
      "kettle-unfinished",
      "kettle-b-left",
      "heater-left",
      "heater-finished",
      "car-part-one-listed",
    ]);
    for (const item of manifest.items) {
      expect(existsSync(join(samples, item.question)), item.question).toBe(true);
      expect(existsSync(join(samples, item.working)), item.working).toBe(true);
      for (const page of item.earlier?.pages ?? []) expect(existsSync(join(samples, page)), page).toBe(true);
    }
  });
});

describe("image types", () => {
  it("accepts what the models accept and names what to do with the rest", () => {
    expect(mediaTypeOf("a.JPG")).toBe("image/jpeg");
    expect(mediaTypeOf("a.png")).toBe("image/png");
    expect(() => mediaTypeOf("a.heic")).toThrow("Convert HEIC and PDF first");
  });
});
