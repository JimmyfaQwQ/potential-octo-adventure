/**
 * Every sentence about working a whole paper straight through and the page
 * that looks at it afterwards (docs/milestones.md, step nine).
 *
 * `fromBoards` is copied word for word from the boards (WholeKeep,
 * WholeStart, MockSaved, WholeScreen, WholeReview) and must not be changed without
 * asking.
 *
 * `changedFromBoards` holds sentences a board has that promise something
 * not built yet, said so that they hold for what is built; they go back to
 * the board's words with the feature.
 *
 * `drafts` covers what the boards do not draw. They are first drafts,
 * waiting for the owner to read them (PROGRESS.md).
 */

export const fromBoards = {
  /** Board: WholeKeep. */
  keep: {
    /** Over the title: the paper's name and how many questions it has. */
    paper: (name: string, questions: number) => `${name} · ${questions} questions`,
    title: "What would you like to do with it?",
    through: { title: "Straight through", text: "All of it in one go. I say nothing until you finish." },
    steps: {
      title: "A bit at a time",
      /** The sentence the board WholeStart has for this way, which is what it does today. */
      text: "One question, a word from me, then the next. Stop whenever you like.",
    },
    mock: { title: "Save for a mock", text: "A practice exam for later. I hide it until you open it." },
  },
  /** Board: MockSaved. */
  mock: {
    saved: "Saved for a mock",
    hidden: "Still hidden. Once you open it, you can't use it as an unseen paper.",
    open: "Open it and start",
    keep: "Keep it hidden",
  },
  /** Board: WholeScreen. */
  screen: {
    leave: "‹ Leave, keep my place",
    questions: "Questions",
    hasWorking: (number: string) => `Question ${number}, has working`,
    flagged: (number: string) => `Question ${number}, flagged to come back to`,
    flag: "Flag to come back",
    quiet: "Quiet until you're done",
    done: "I'm done",
  },
  /** Board: WholeReview. */
  review: {
    title: "The whole paper, in short",
    good: "You're good with this.",
    mostly: (what: string) => `You're mostly good to go. Just keep in mind ${what}.`,
    /** With a topic to explore the idea in. */
    closerHelp: (what: string) => `Maybe look closer into ${what}. Want me to help?`,
    helpYes: "Yes, help me",
    helpNotNow: "Not now",
    onlyThree: "If you only look at three",
    /** "The other six". */
    others: (count: number) => `The other ${numberWord(count)}`,
    enough: "That's enough for today",
  },
};

export const changedFromBoards = {
  /**
   * Board: WholeReview has "Maybe look closer into the direction of a field.
   * Want me to help?" with "Yes, help me", which leads to exploring the
   * idea. When the companion named no topic to explore it in, or the
   * student answered "Not now", the sentence stops before the offer.
   */
  closer: (what: string) => `Maybe look closer into ${what}.`,
};

export const drafts = {
  /** A question's name in the row of numbers when the paper printed none: its place. */
  place: (place: number) => String(place),
  /** A question in the row that has neither working nor a flag. */
  question: (number: string) => `Question ${number}`,
  /** Over the questions picked out, when there are fewer than three. */
  onlyTwo: "If you only look at two",
  onlyOne: "If you only look at one",
  /** The fold over the questions when none was picked out: "The other six" needs some that are not the others. */
  everyQuestion: "Question by question",
  /** While the companion looks at the questions one after another, like "Reading your working". */
  reading: (number: number, total: number) => `Reading question ${number} of ${total}`,
  /** While it writes about the whole paper from what it said. */
  writing: "Looking at the whole paper",
  /** The review could not be written. Said by the site. */
  failed:
    "The companion could not finish looking at your paper. Your working is saved, and nothing was counted.",
  /** Today's looks ran out before every question was read. Said by the site. */
  ceiling: "Today's looks ran out before every question was read. The rest can be read tomorrow.",
  /** "I'm done" on a paper with nothing written on it. Said by the site. */
  nothingWritten: "There is no working on this paper yet, so there is nothing to look at together.",
  /** The way back from that. */
  backToPaper: "Back to the paper",
  /** The review page's name in the browser tab. */
  reviewTitle: (name: string) => `${name}: the whole paper`,
};

const WORDS = [
  "none",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
];

/** A count as the boards write one: in words up to twelve. */
export function numberWord(count: number): string {
  return WORDS[count] ?? String(count);
}
