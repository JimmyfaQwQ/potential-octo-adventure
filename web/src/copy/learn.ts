/**
 * Every sentence and label of Learn: the notebook page, the syllabus,
 * exploring a topic, the picture at the end, and a topic's page.
 *
 * `fromBoards` is copied word for word from the boards (Learn, Syllabus,
 * ExploreText, ExploreEnd, Topic) and must not be changed without asking.
 */

/** The boards write how many questions there were as a word ("That's all four"). */
const COUNT_WORDS: Record<number, string> = { 3: "three", 4: "four", 5: "five" };

export const fromBoards = {
  /** Board: Learn. */
  learn: {
    title: "What do you want to look at?",
    /** Under a suggested topic: "From a question you brought on Monday". */
    fromQuestion: (day: string) => `From a question you brought on ${day}`,
    orPick: "Or pick from the whole syllabus",
    pages: "Your pages",
  },

  /** Board: Syllabus. */
  syllabus: {
    back: "Back",
    title: "Pick what you want to look at",
    hasPage: "you have a page",
    find: "Find a topic",
    higher: "Higher",
    /** "Which part of forces and momentum?" */
    whichPart: (topic: string) => `Which part of ${topic.charAt(0).toLowerCase()}${topic.slice(1)}?`,
    anywhere: "Not sure, start anywhere",
  },

  /** Board: ExploreText. */
  explore: {
    leave: "Leave for now",
    /** Read out for the row of bars. */
    questionOf: (place: number, total: number) => `Question ${place} of ${total}`,
    of: (place: number, total: number) => `${place} of ${total}`,
    /** "A · the wooden one" */
    option: (letter: string, words: string) => `${letter} · ${words}`,
    sentence: "Add a sentence if you like",
    why: "Why?",
    next: "Next",
  },

  /** Board: ExploreEnd. */
  end: {
    close: "Close",
    /** Read out for the row of bars. */
    allAnswered: (total: number) => `All ${total} questions answered`,
    thatsAll: (total: number) => `That's all ${COUNT_WORDS[total] ?? total}`,
    title: "Here's how you picture it right now",
    basedOn: "What this is based on",
    looksRight: "Looks right",
    notHow: "That's not how I think about it",
    saved: (topic: string) => `Saved to your ${topic} page.`,
  },

  /** Board: Topic. */
  topic: {
    back: "‹ Your pages",
    again: "Explore again",
    paperLabel: "Your page",
    /** "How you picture it right now · 7 December" */
    picture: (day: string) => `How you picture it right now · ${day}`,
    notHow: "That's not how I think about it",
    questions: "Questions you've brought on this",
    earlier: "Earlier pictures",
    /** "12 November: the ball "wants to fly outward", and something has to hold it back." */
    earlierLine: (day: string, words: string) => `${day}: ${words}`,
  },
};

/**
 * Sentences no board gives. They were written for states the boards do not
 * draw, or for a first step that does less than the boards, and wait for
 * the project owner to read them (PROGRESS.md).
 */
export const drafts = {
  /**
   * The Learn board has suggested topics first and then "Or pick from the
   * whole syllabus". A student with no suggested topic has nothing for the
   * "Or" to follow (docs/decisions.md: a sentence says what works today).
   */
  pickFrom: "Pick from the whole syllabus",
  /** A page's day when it is from today. */
  today: "Today",
  /** Under a suggested topic whose question was brought today: the board only draws "on Monday". */
  fromQuestionToday: "From a question you brought today",
  /** A question on a topic's page whose name has not been read. */
  untitled: "A question you brought",
  /** Read out while the companion writes the first question, the next one, or the picture. */
  thinking: "Thinking of a question",
  picturing: "Putting the picture together",
  /** The companion, after "That's not how I think about it" (docs/decisions.md, 2026-12-20). */
  takenDown: "Okay, I've taken that off your page.",
  /** What a screen reader calls the companion's card on a topic's page. */
  companionLabel: "Companion",
  /** Said by the site. */
  openFailed: "This page could not be opened. Try again.",
  startFailed: "The companion could not start just now. Nothing was counted. Try again.",
  goOnFailed: "The companion could not finish that. Your answer is saved. Try again.",
  notSaved: "That did not go through. Try again.",
  enoughToday: "That's all the exploring for today. More tomorrow.",
  tryAgain: "Try again",
};
