import type { Model, ModelEvent } from "../../ports";

/**
 * The model that never touches the network. It streams a fixed answer word by
 * word, so the whole product can be built and tested without a key, a cost or
 * a provider being up.
 *
 * The scripts are the answers drawn on the boards, written in the format
 * from companion/instructions.md, for a page with four numbered lines.
 */

export const FAKE_SCRIPTS = {
  /** PracticeFeedback: a slip inside a sound method. */
  direction: [
    "good: You wrote the energy balance before touching the numbers.",
    "note 3: balance first, numbers after",
    "try: check the unit on that 85.",
    "note 1: what unit is this?",
  ],
  /** PracticeOffTrack: an approach that cannot get there. */
  off_track: [
    "good: Every line follows from the one before, and the units are written at each step.",
    "try: this route needs the distance along the slope, and the question doesn't give it. What does it tell you about the top and the bottom?",
    "note 2: the height. Is it the distance travelled?",
  ],
  /** PracticeComplete: nothing to change. */
  complete: [
    "complete: Nothing I'd change. The balance comes first, the units carry through, and the answer has a sensible number of figures.",
    "note 4: clear all the way down",
  ],
  /** ReadFail: the first sentence arrives, then the provider fails. */
  fail: ["good: You wrote the energy balance before touching the numbers."],
} as const;

export type FakeScript = keyof typeof FAKE_SCRIPTS;

export function isFakeScript(name: string): name is FakeScript {
  return Object.hasOwn(FAKE_SCRIPTS, name);
}

export interface FakeModelOptions {
  script?: FakeScript;
  /** Pause between words, to look like a model in development. 0 in tests. */
  wordDelayMs?: number;
}

export function fakeModel({ script = "direction", wordDelayMs = 0 }: FakeModelOptions = {}): Model {
  return {
    id: script === "direction" ? "fake" : `fake:${script}`,

    async *stream(_request, signal): AsyncGenerator<ModelEvent> {
      const words = FAKE_SCRIPTS[script].join("\n").split(/(?<=\s)/);
      for (const word of words) {
        signal?.throwIfAborted();
        if (wordDelayMs > 0) await new Promise((resolve) => setTimeout(resolve, wordDelayMs));
        yield { type: "text", text: word };
      }
      if (script === "fail") throw new Error("The fake model was asked to fail.");
      yield { type: "finish", usage: { inputTokens: 1200, outputTokens: words.length } };
    },
  };
}
