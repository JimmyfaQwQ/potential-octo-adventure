/**
 * Every sentence and label about what the companion knows of a student: the
 * question it asks before it keeps anything, the page "What I know about
 * you", the Settings page, and the names in the bar at the top of the site.
 *
 * `fromBoards` is copied word for word from the boards (ProfileAsk, AboutYou,
 * Settings, HomeNoMemory, HomeLearning) and must not be changed without
 * asking.
 */

export const fromBoards = {
  /** The bar at the top of every page that is not a question (boards: AboutYou, Settings, Learn). */
  nav: {
    label: "Main",
    practice: "Practice",
    learn: "Learn",
    you: "You",
  },

  /** Board: ProfileAsk. Asked once, when the student leaves a question the companion has replied to. */
  ask: {
    label: "Companion",
    question:
      "Before you leave this question: is it OK if I remember how you work? It helps me give you better feedback next time.",
    thingsLike:
      "Things like: which ideas you reach for first, what kind of explanation lands, where a picture is still forming. You can read all of it, tell me when something is wrong, and delete it.",
    yes: "Yes, remember",
    no: "No, start fresh each time",
    eitherWay: "Either way I still read your working. Without this I start from zero each time.",
  },

  /** Board: AboutYou. */
  about: {
    title: "What I know about you",
    sub: "All of it, where it came from, and how to change it.",
    settings: "Settings",
    noticed: "Things I've noticed",
    noticedSub: "Each comes from your own work. Tell me when one is off.",
    why: "Why?",
    notRight: "Not right",
    from: (questions: number) => `from ${questions} questions`,
    /** Board: HomeLearning, "early · from 2 questions". Under a line seen in fewer questions than make a habit. */
    early: (questions: number) => `early · from ${questions} ${questions === 1 ? "question" : "questions"}`,
    /** "from 2 questions in October · fading unless I see it again" */
    fading: (questions: number, month: string) =>
      `from ${questions} questions in ${month} · fading unless I see it again`,
    deleteAll: "Delete everything you know about me",
    /** Board: HomeLearning. Said here while there is nothing to list yet. */
    gettingToKnow: "I'm still getting to know you.",
    /** Board: HomeNoMemory, the card "What I know about you". */
    off: "Nothing, because you turned this off. Your questions and working are still saved on your desk.",
    turnOn: "Turn it on in Settings",
  },

  /** Board: Settings. */
  settings: {
    back: "‹ About you",
    title: "Settings",
    companion: "The companion",
    remembers: "The companion remembers how you work",
    remembersSub: "Turning it off deletes what it knows about you.",
    checksIn: "Check in when I pause",
    checksInSub: 'The companion asks "How\'s it going?" at most once a question.',
    you: "You",
  },
};

/**
 * Sentences no board gives. They were written for states the boards do not
 * draw, and wait for the project owner to read them (PROGRESS.md).
 */
export const drafts = {
  /** The companion, to a student it has not asked yet. */
  notAsked: "Nothing yet. I'll ask before I keep anything.",
  /** Before the words for a try where a line had its chance and did not show. */
  notThisTime: "Not this time:",
  /** A question whose name has not been read, in the list under "Why?". */
  untitled: "A question you brought",
  /** The day of a try that was today. */
  today: "today",
  /** Said by the site when the page could not be opened, or a change did not arrive. */
  failed: "This page could not be opened. Try again.",
  notSaved: "That did not go through. Try again.",
  /** The part of the page for what has been seen in one question only. */
  earlyTitle: "Seen once so far",
  earlySub: "Too early to call these a habit.",
  /** "Delete everything you know about me", asked in place before it happens. */
  /**
   * How the student's calculations have come out lately, which the companion
   * keeps count of (docs/decisions.md, 2026-12-20). No board draws it.
   */
  numbers: {
    title: "Your calculations",
    sub: "When the method is all there and only the number is left, this decides whether I ask you to finish it.",
    none: "I haven't seen you take a calculation to a number yet.",
    lastWrong: "The last calculation I saw you take to a number didn't come out right.",
    right: (times: number) =>
      times === 1
        ? "The last calculation I saw you take to a number came out right."
        : `The last ${times} calculations I saw you take to a number came out right.`,
    /** What is still to come before the companion stops asking. */
    toGo: (needed: number) =>
      `Once ${needed} in a row come out right, I'll stop asking you to finish when only the number is left.`,
    /** Enough have come out right. */
    enough: "So when only the number is left, I let you go on.",
  },
  deleteTitle: "Delete everything the companion knows about you?",
  deleteWhat: "Every line on this page goes.",
  deleteConfirm: "Delete everything",
};
