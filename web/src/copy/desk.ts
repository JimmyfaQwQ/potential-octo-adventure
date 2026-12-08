/**
 * Every sentence the desk and the question page show.
 *
 * `fromBoards` is copied word for word from the boards (PracticeHome,
 * UploadOpen, SettingsDelete) and must not be changed without asking.
 *
 * `drafts` covers what the boards do not draw: deleting one question, an
 * upload that fails, and a desk or question that could not be loaded. They are first drafts waiting for review (PROGRESS.md,
 * questions E3 and E4). The delete sentences follow the wording of the
 * SettingsDelete board.
 */

export const fromBoards = {
  desk: {
    // The first three are not shown yet: see `firstMilestone` below.
    title: "Bring whatever you have",
    text: "One question or a whole paper, your working, a mark scheme. Photos or PDFs, all in one go. I'll sort out which is which.",
    choose: "Choose files",
    onYourDesk: "On your desk",
  },
  question: {
    back: "‹ Your desk",
    photoLabel: "Your own photo of the question",
  },
  keepIt: "Keep it",
  goneForGood: "It is gone straight away and can't be brought back.",
} as const;

/**
 * What the desk says instead while the first milestone takes one photo of one
 * question. The boards' sentences above promise a whole paper, working, a
 * mark scheme and PDFs, none of which is built yet.
 *
 * TO REVERT: when those uploads exist, make Desk.tsx read `fromBoards.desk`
 * again and delete this block. PROGRESS.md lists every sentence changed this
 * way under "以后要改回画板原文的文案".
 */
export const firstMilestone = {
  desk: {
    title: "Bring a question",
    text: "Take a photo of the question you are working on and bring it here.",
    choose: "Choose a photo",
  },
} as const;

export const drafts = {
  /** The accessible name of a desk row, which shows only a photo and a date. */
  rowLabel: (date: string) => `Question from ${date}`,
  /**
   * The accessible name of a row's Delete. Every row's button reads "Delete",
   * so on its own a screen reader could not tell which question it removes.
   */
  deleteLabel: (date: string) => `Delete question from ${date}`,
  /** The desk's name in the browser tab: the words of the back link "‹ Your desk". */
  pageTitle: "Your desk",
  delete: "Delete",
  deleteTitle: "Delete this question?",
  deleteWhat: "Its photo and your working on it go too.",
  deleteConfirm: "Delete this question",
  notAnImage: "That file isn't a photo this page can open. Try a JPEG or a PNG.",
  tooLarge: "That photo is too large to send. Try a smaller one.",
  uploadFailed: "The photo didn't arrive, and nothing was saved. Try again.",
  deleteFailed: "The question could not be deleted. It is still on your desk. Try again.",
  /** The desk's list did not arrive (PROGRESS.md, interface review, item 2). */
  deskFailed:
    "Your desk could not be loaded. Your questions are still saved. Check your connection and try again.",
  /** A question page that could not be opened, for a reason other than the question being gone. */
  questionFailed:
    "This question could not be opened. It is still on your desk. Check your connection and try again.",
  /** The same words as the ReadFail board's button. */
  tryAgain: "Try again",
} as const;
