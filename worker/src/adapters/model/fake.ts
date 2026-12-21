import { EXPLORE_OPENING, PICTURE_LINE } from "../../app/explore";
import { EARLIER_OPENING, NUMBERS_LEFT_LINE, PHOTOGRAPHED } from "../../app/look";
import { ENTERED_MARK, LOOK_LIST_OPENING, SHOWED_LAST_MARK, SPOKEN_MARK } from "../../app/noticing";
import { MAX_LOOKS, REVIEW_OPENING } from "../../app/review";
import { TURN_OPENING } from "../../app/turn";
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
    "desk: the unit on the height",
  ],
  /** PracticeOffTrack: an approach that cannot get there. */
  off_track: [
    "good: Every line follows from the one before, and the units are written at each step.",
    "try: this route needs the distance along the slope, and the question doesn't give it. What does it tell you about the top and the bottom?",
    "note 2: the height. Is it the distance travelled?",
    "desk: whether this route has the distance it needs",
  ],
  /** PracticeComplete: nothing to change. */
  complete: [
    "complete: Nothing I'd change. The balance comes first, the units carry through, and the answer has a sensible number of figures.",
    "note 4: clear all the way down",
  ],
  /**
   * FeedbackFinish: only the numbers are left, and the student is asked for
   * the number. When the request says the student can go on, the fake model
   * says `FAKE_NEXT` in its place, and when its list has the one line it
   * knows, marked as one to speak of, `FAKE_FINISH_LATELY`.
   */
  numbers_left: ["finish: The thinking is right. Take this one all the way to a number."],
  /** ReadFail: the first sentence arrives, then the provider fails. */
  fail: ["good: You wrote the energy balance before touching the numbers."],
  /** For reading a question's parts: the model was unsure. A look answers as "direction". */
  unsure_parts: [
    "good: You wrote the energy balance before touching the numbers.",
    "note 3: balance first, numbers after",
    "try: check the unit on that 85.",
    "note 1: what unit is this?",
    "desk: the unit on the height",
  ],
  /** For cutting a paper: no question is found. A look answers as "direction". */
  no_questions: [
    "good: You wrote the energy balance before touching the numbers.",
    "note 3: balance first, numbers after",
    "try: check the unit on that 85.",
    "note 1: what unit is this?",
    "desk: the unit on the height",
  ],
} as const;

/** The openings of the questions on the WholeSplit board. */
const FAKE_WORDS = [
  "A ball is thrown horizontally from",
  "A gas is held in a cylinder by",
  "Two charges are placed 4.0 cm",
  "A block of mass 0.40 kg is released",
  "A student investigates how the",
];

/**
 * What the fake model says when it is shown the pages of a paper
 * (worker/src/app/cut.ts): one question on each page, and on the last of
 * three or more pages two, the second marked unsure, so that every state of
 * the cut screen can be reached without a real model. One page is one
 * question.
 */
function fakeCut(pages: number): string {
  const questions: object[] = [];
  const add = (page: number, from: number, to: number, unsure = false) =>
    questions.push({
      number: String(questions.length + 1),
      words: FAKE_WORDS[questions.length % FAKE_WORDS.length],
      marks: 6 + (questions.length % 4),
      strips: [{ page, from, to }],
      ...(unsure ? { unsure: true } : {}),
    });
  for (let page = 1; page <= pages; page++) {
    if (pages >= 3 && page === pages) {
      add(page, 10, 46);
      add(page, 49, 88, true);
    } else {
      add(page, 10, 88);
    }
  }
  return JSON.stringify({ questions });
}

/**
 * What the fake model says when it is asked for one question's marking
 * points (worker/src/app/scheme.ts): the lines on the MarkSchemeView board
 * for part (a), and three more for (b), to go with the two parts it reads
 * off every question.
 */
const FAKE_POINTS = JSON.stringify({
  parts: [
    {
      label: "(a)",
      marks: 3,
      points: [
        "change in Ep = 0.40 × 9.81 × 0.85",
        "Ek at bottom = ½ × 0.40 × 3.2²",
        "work done against friction = difference",
      ],
    },
    {
      label: "(b)",
      marks: 3,
      points: [
        "no work is done against friction on a smooth incline",
        "so all of the Ep lost becomes Ek",
        "greater Ek at the bottom means greater speed",
      ],
    },
  ],
});

/**
 * Where the scripts' notes go when the working is photographed: a note
 * beside printed line N becomes a note at this place on the first photo,
 * as the ruler marks down and across. The places are those of the three
 * lines on the PaperFeedback board, on a sheet that fills its photo.
 */
const FAKE_SPOTS: Record<string, string> = { "1": "1 18 62", "2": "1 30 40", "3": "1 44 24", "4": "1 58 30" };

/** A script as the fake model says it about photographed working. */
export function fakeAboutPhotos(lines: readonly string[]): string[] {
  return lines.map((line) =>
    line.replace(/^note (\d+):/, (_, number: string) => `note ${FAKE_SPOTS[number] ?? "1 50 50"}:`),
  );
}

/**
 * What the fake model says first about a new try, when the request holds the
 * try before it: the sentence on the PracticeRedoFeedback board, with the
 * day the request names.
 */
export function fakeComparison(when: string): string {
  const said = when.charAt(0).toUpperCase() + when.slice(1);
  return `last_time: ${said} the 85 went in as centimetres. This time you turned it into metres before anything else.`;
}

/** The one thing the fake model ever notices about a student: the line on the AboutYou board. */
export const FAKE_OBSERVATION = "Units tend to slip when the numbers go in.";

/**
 * What the fake model says about the student when its list has the one line
 * it knows, marked as one to speak of that showed the last time, and it
 * would change nothing on the page: the sentence on the PracticeRedoFeedback
 * board.
 */
export const FAKE_ABOUT_YOU = "about_you: Units used to go wrong for you. Not lately.";

/**
 * What the fake model ends a look's answer with when the request carries
 * its list (worker/src/app/noticing.ts). `list` is that part of the request
 * and `points` says whether the reply gave something to look at. Working it
 * gave something to look at in shows the one observation it knows, as a new
 * line or as one more question for the line already there. Working it would
 * change nothing in is that line's chance not to show, and when the line is
 * marked as one to speak of that showed the last time, the reply says so to
 * the student first. A try that already has its entry adds nothing, except
 * that "not shown" gives way to "seen".
 */
export function fakeForList(list: string, points: boolean): string[] {
  const found = new RegExp(`^(\\d+)\\. ${FAKE_OBSERVATION.replace(/\./g, "\\.")}(.*)$`, "m").exec(list);
  const number = found?.[1];
  const marks = found?.[2] ?? "";
  if (points) {
    if (!number) return [`new: ${FAKE_OBSERVATION}`, "here: the 85 went in as centimetres"];
    return marks.includes(ENTERED_MARK.seen) ? [] : [`seen ${number}: the 85 went in as centimetres`];
  }
  if (!number || marks.includes(ENTERED_MARK.seen) || marks.includes(ENTERED_MARK.gone)) return [];
  return [
    ...(marks.includes(SPOKEN_MARK) && marks.includes(SHOWED_LAST_MARK) ? [FAKE_ABOUT_YOU] : []),
    `gone ${number}: the height went in as metres`,
  ];
}

/** FeedbackNext: only the numbers are left, and the student can go on. */
export const FAKE_NEXT = "next: Method's all there. What's left is the calculator. On to (b)?";

/** FeedbackFinish, as the board has it: the reason is a line of the list. */
export const FAKE_FINISH_LATELY =
  "finish: The thinking is right. Lately the mistakes have come when the numbers go in, so take this one all the way to a number.";

/**
 * What the fake model tells the website about the numbers on the page, for
 * a request that carries its list: the page of "complete" ends on a right
 * number, and the page of "off_track" on a wrong one. The other pages have
 * no worked-out number.
 */
const FAKE_NUMBER: Partial<Record<keyof typeof FAKE_SCRIPTS, string>> = {
  complete: "number: right",
  off_track: "number: wrong",
};

/**
 * What the fake model writes about a whole paper (worker/src/app/review.ts),
 * read off the request: the questions whose replies have something to look
 * at are picked out, the first three of them, with the sentences on the
 * WholeReview board; the others get one line each.
 */
export function fakeReview(request: string): string {
  const blocks = request.split("\n\n").filter((block) => /^Q\d+/.test(block));
  const name = (block: string) => /^Q\d+/.exec(block)?.[0] ?? "";
  const flagged = (block: string) => block.includes("The student flagged it");
  const toLookAt = blocks.filter((block) => /^try/m.test(block));
  const picked = toLookAt.slice(0, MAX_LOOKS);
  const rest = blocks.filter((block) => !picked.includes(block));
  const said = (block: string) =>
    block.includes("wrote nothing")
      ? "left blank."
      : block.includes("did not get to read")
        ? "I didn't get to read this one."
        : /^try/m.test(block)
          ? "check the unit on the height."
          : /^finish:/m.test(block)
            ? "the method is all there; take it all the way to a number."
            : "nothing I'd change.";
  const lines = [toLookAt.length > 0 ? "mostly: the units when you put numbers in" : "all_good:"];
  for (const block of picked) {
    lines.push(
      `look ${name(block)}: Energy with friction | Check the unit on the height, then see what it does to the answer.`,
    );
  }
  // Questions that get the same words share a line; a flagged one has its own.
  const shared = new Map<string, string[]>();
  for (const block of rest) {
    if (flagged(block)) continue;
    shared.set(said(block), [...(shared.get(said(block)) ?? []), name(block)]);
  }
  for (const [words, names] of shared) lines.push(`rest ${names.join(" ")}: ${words}`);
  for (const block of rest.filter(flagged)) {
    const words = said(block);
    lines.push(
      `rest ${name(block)}: you flagged it while working. ${words.charAt(0).toUpperCase()}${words.slice(1)}`,
    );
  }
  return lines.join("\n");
}

/** The questions the fake model asks in an exploration, whatever the topic: the first is the one on the ExploreText board. */
const FAKE_ASKS: [string, string[]][] = [
  [
    "A metal spoon and a wooden spoon have lain in the same room all night. You pick up both. Which one is at the higher temperature?",
    ["the wooden one", "the metal one", "neither: they are the same"],
  ],
  [
    "You hold one end of each spoon in a cup of hot tea. Which handle warms your fingers first?",
    ["the metal one", "the wooden one", "both at the same moment"],
  ],
  [
    "One ice cube sits on a metal plate and another on a wooden board, both at room temperature. Which melts first?",
    ["the one on the metal plate", "the one on the wooden board", "both together"],
  ],
  [
    "You wrap an ice cube in a wool sock and leave a bare one beside it. What does the sock do?",
    ["it warms the ice, so it melts sooner", "it slows the heat getting in, so it melts later"],
  ],
];

/** The picture on the ExploreEnd board, and the one the fake model gives when it is told of a picture before. */
const FAKE_PICTURE = [
  `picture: You're clear that with no force, things move in a straight line. "Centripetal force" seems to sit in your picture as a separate force on the ball, alongside the tension. It's the tension itself doing that job. A lot of people hold it this way at first.`,
  `from: You picked "along the tangent" when the string snapped.`,
  `from: You wrote: "the centripetal force pulls it in and balances the tension."`,
  "from: You counted three forces on the ball.",
];
const FAKE_PICTURE_AGAIN = [
  "picture: The straight line with no force is still steady. Since last time the tension has become the thing that does the pulling in: you no longer count a separate force for it.",
  `from: You picked "the tension" when asked what pulls the ball inward.`,
  "from: You counted two forces on the ball.",
];

/**
 * What the fake model says in an exploration (worker/src/app/explore.ts):
 * the question the request asks for by its number, or the picture once
 * every question is answered.
 */
export function fakeExplore(request: string): string {
  if (request.endsWith(PICTURE_LINE)) {
    return (request.includes("The picture you gave them last time") ? FAKE_PICTURE_AGAIN : FAKE_PICTURE).join(
      "\n",
    );
  }
  const place = Number(/Write question (\d+) of/.exec(request)?.[1] ?? 1);
  const [question, options] = FAKE_ASKS[(place - 1) % FAKE_ASKS.length] ?? ["", []];
  return [`ask: ${question}`, ...options.map((option) => `option: ${option}`)].join("\n");
}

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

    async *stream(request, signal): AsyncGenerator<ModelEvent> {
      // A request that opens with "Page 1:" is the pages of a paper to cut,
      // or of a mark scheme, whose reply has the same shape; one that opens
      // with the turning question asks which way up they are; one that opens
      // by naming a question asks for its marking points.
      const first = request.content[0];
      const cutting = first?.type === "text" && first.text === "Page 1:";
      const turning = first?.type === "text" && first.text === TURN_OPENING;
      const points = first?.type === "text" && first.text.startsWith("Question ");
      // The companion's replies to the questions of a paper, to write about the whole of it.
      const review = first?.type === "text" && first.text.startsWith(REVIEW_OPENING) ? first.text : null;
      // An exploration of a topic: the next question, or the picture at its end.
      const exploring = first?.type === "text" && first.text.startsWith(EXPLORE_OPENING) ? first.text : null;
      const pages = request.content.filter((part) => part.type === "image").length;
      // One picture and nothing else is a question whose parts are to be read (worker/src/app/parts.ts).
      const parts = request.content.length === 1 && first?.type === "image";
      // A look at photographed working: its notes give places on the photos.
      const photographed = request.content.some(
        (part) => part.type === "text" && part.text.includes(PHOTOGRAPHED),
      );
      // A new try at a question, with the try before it: the reply opens by setting the two side by side.
      const earlier = request.content.flatMap((part) => {
        const at = part.type === "text" ? part.text.indexOf(EARLIER_OPENING) : -1;
        if (part.type !== "text" || at < 0) return [];
        return [part.text.slice(at + EARLIER_OPENING.length).split(".")[0] ?? ""];
      })[0];
      // A look for a student who asked to be remembered ends with the companion's list about them.
      const list = request.content.flatMap((part) =>
        part.type === "text" && part.text.startsWith(LOOK_LIST_OPENING) ? [part.text] : [],
      )[0];
      // What the request says to do with a page on which only the numbers are left.
      const goesOn = request.content.some(
        (part) => part.type === "text" && part.text === NUMBERS_LEFT_LINE.next,
      );
      const spokenOf = new RegExp(`${FAKE_OBSERVATION.replace(/\./g, "\\.")}.*${SPOKEN_MARK}`).test(
        list ?? "",
      );
      const numbersLeft = [goesOn ? FAKE_NEXT : spokenOf ? FAKE_FINISH_LATELY : FAKE_SCRIPTS.numbers_left[0]];
      const look = (lines: readonly string[]) =>
        [
          ...(earlier === undefined ? [] : [fakeComparison(earlier)]),
          ...(script === "numbers_left" ? numbersLeft : lines),
          // A page with only the numbers left says nothing about the one line the fake model knows.
          ...(list === undefined || script === "fail" || script === "numbers_left"
            ? []
            : fakeForList(
                list,
                lines.some((line) => line.startsWith("try")),
              )),
          ...(list !== undefined && FAKE_NUMBER[script] ? [FAKE_NUMBER[script]] : []),
        ].join("\n");
      const reply = review
        ? fakeReview(review)
        : exploring
          ? fakeExplore(exploring)
          : turning
            ? // Every page is the right way up and fills its image, as far as the fake model can tell.
              JSON.stringify({
                pages: Array.from({ length: pages }, () => ({
                  top: "up",
                  corners: [
                    [0, 0],
                    [100, 0],
                    [100, 100],
                    [0, 100],
                  ],
                })),
              })
            : parts
              ? // The question on the boards: two parts of three marks. "unsure_parts" has the student asked to check.
                JSON.stringify({
                  number: "4",
                  title: "Block on a rough incline",
                  parts: [
                    { label: "(a)", marks: 3, topic: "newtons-laws" },
                    { label: "(b)", marks: 3, topic: "work-energy-and-power" },
                  ],
                  ...(script === "unsure_parts" ? { unsure: true } : {}),
                })
              : points
                ? FAKE_POINTS
                : !cutting
                  ? look(photographed ? fakeAboutPhotos(FAKE_SCRIPTS[script]) : FAKE_SCRIPTS[script])
                  : script === "no_questions"
                    ? '{"questions":[]}'
                    : fakeCut(pages);
      const words = reply.split(/(?<=\s)/);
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
