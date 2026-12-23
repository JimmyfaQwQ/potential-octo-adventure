/**
 * Every sentence the desk and the question page show.
 *
 * `fromBoards` is copied word for word from the boards (PracticeHome,
 * UploadOpen, SettingsDelete, UploadFail, TestBackUpload, CantRead, WholeSplit,
 * WholePickThin) and must not be
 * changed without asking.
 *
 * `drafts` covers what the boards do not draw: deleting one question, an
 * upload that fails, and a desk or question that could not be loaded. They are first drafts waiting for review (PROGRESS.md,
 * questions E3 and E4). The delete sentences follow the wording of the
 * SettingsDelete board.
 */

export const fromBoards = {
  desk: {
    // The first two are not shown yet: see `stepTwo` below.
    title: "Bring whatever you have",
    text: "One question or a whole paper, your working, a mark scheme. Photos or PDFs, all in one go. I'll sort out which is which.",
    choose: "Choose files",
    onYourDesk: "On your desk",
    /** Board: PracticeHome. The questions that are done, and the skipped ones left for two weeks. */
    earlier: "Earlier",
    /** Board: DeskAgain. A skipped question's second line. */
    skippedOn: (day: string) => `Skipped on ${day}`,
    /** Board: PracticeHome. The same, where there is no room for the day: a row of a paper's list. */
    skipped: "Skipped",
    /** Board: PracticeHome. `what` is the companion's own first direction from its last look. */
    toLookAt: (what: string) => `To look at: ${what}`,
    /** Board: DeskAgain. A skipped question that was left for two weeks, in Earlier. */
    leftUnfinished: (ago: string) => `Left unfinished · ${ago}`,
    /** Board: DeskAgain. A question that is back on the desk a few days after its mark scheme was read. */
    freshTry: (day: string) => `Worth a fresh try. You read the mark scheme on ${day}.`,
    /** Board: DeskAgain. The same, where there is no room for the day: a row of a paper's list. */
    freshTryShort: "Worth a fresh try",
    /** Board: DeskAgain. In Earlier, beside a question that has been tried more than once. */
    tries: (tries: number, ago: string) => `${tries} tries · ${ago}`,
    /** Board: DeskPaper. A paper's second line; what the board says after it belongs to ways of using a paper that are not built. */
    paperDone: (done: number, questions: number) => `${done} of ${questions} done.`,
    /** Board: PracticeHome. The section of papers put away unseen, and what each says. */
    savedForMock: "Saved for a mock",
    hiddenUntilOpened: "Hidden until you open it",
  },
  question: {
    back: "‹ Your desk",
    photoLabel: "Your own photo of the question",
  },
  /** Boards: TestBackUpload (the heading over the pages) and UploadFail (the rest). */
  paper: {
    pagesSoFar: "Pages so far",
    missingTitle: (missing: number, total: number) => `${missing} of your ${total} pages didn't arrive`,
    page: (number: number) => `Page ${number}`,
    arrived: "arrived",
    missing: "didn't arrive",
    sendAgain: "Send them again",
    carryOn: "Carry on without them",
  },
  /**
   * Board: WholeSplit. The numbers are filled in; "page" and "mark" lose
   * their "s" for one, which the board, drawn with larger numbers, never had
   * to show.
   */
  cut: {
    found: (questions: number, pages: number) =>
      `I found ${questions} questions on ${pages} ${pages === 1 ? "page" : "pages"}`,
    check: "Check where I split the paper into questions.",
    unsureOne: "I'm unsure about one.",
    pageLabel: (number: number) => `page ${number}`,
    between: (before: string, after: string) => `${before} | ${after}`,
    marks: (marks: number) => `${marks} ${marks === 1 ? "mark" : "marks"}`,
    onePage: (page: number) => `page ${page}`,
    pages: (first: number, last: number) => `pages ${first}–${last}`,
    ask: (before: string, after: string) => `Are ${before} and ${after} one question, or two?`,
    one: "One",
    two: "Two",
    more: (count: number) => `and ${count} more, no problems`,
    nameLabel: "Name this paper",
    defaultName: (date: string) => `Paper from ${date}`,
    looksRight: "Looks right",
  },
  /** Board: CantRead. Said by the companion. */
  cantRead: {
    notFound: "I can't find a question on this page. It may be too dark, cut off, or on another sheet.",
    asItIs: "Opened as it is, I'll be less sure what was asked.",
    again: "Take it again",
    open: "Open it as it is",
  },
  keepIt: "Keep it",
  goneForGood: "It is gone straight away and can't be brought back.",
} as const;

/**
 * What the desk says in step two, when it takes one question or a whole
 * paper as photos or PDFs (docs/decisions.md, "第二步书桌的三句"). The boards'
 * title and text above also promise the student's working, a mark scheme and
 * sorting them apart, which are not built yet.
 *
 * TO REVERT: when those exist, make Desk.tsx read `fromBoards.desk` alone
 * and delete this block. PROGRESS.md lists every sentence changed this way
 * under "功能做出来后要改回画板原文的文案".
 */
export const stepTwo = {
  desk: {
    title: "Bring a question or a paper",
    text: "One question or a whole paper. Photos or PDFs, all in one go.",
  },
} as const;

/**
 * Sentences the project owner wrote. They are changed only by the owner.
 *
 * `keepingSlow` (2026-12-09) is said by the site when keeping a paper has
 * taken more than 15 seconds. Small things were put right in the owner's
 * wording and told to them: "as much students" became "as many students as
 * possible", "your devices" became "your device", a comma went in before
 * "which", and "looking forward to address" became "to addressing".
 */
export const fromOwner = {
  keepingSlow:
    "Sorry for the inconvenience. As we're trying to provide services to as many students as possible with limited computational resources, some of the computations are done on your device, which may take a while. We're looking forward to addressing this in the future.",
} as const;

export const drafts = {
  /** What a question is called while it has no name of its own: its reading failed, or it is from before questions were read. */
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
  /** One of several chosen files is neither a photo the browser can open nor a PDF it can read. */
  cannotOpen: "One of those files isn't a photo or a PDF this page can open. Try a JPEG, a PNG or a PDF.",
  /** More pages chosen at once than the limit (docs/open.md). */
  tooManyPages: (max: number) => `That is more than ${max} pages. Bring up to ${max} in one go.`,
  /** The day's pages are used up (docs/decisions.md: read apart from "Show my working"). */
  dayFull: "No more pages can be brought today. More tomorrow.",
  /** A paper could not be started for another reason. */
  pagesFailed: "The pages didn't arrive, and nothing was saved. Try again.",
  /** Before the pages go out, while they are drawn and turned the right way up. */
  preparingPages: "Getting your pages ready",
  /** What a screen reader hears while pages go out, and the line under the heading. */
  sending: (page: number, total: number) => `Sending page ${page} of ${total}`,
  /** While the pages are read. Said by the companion, like "Reading your working" on the question page. */
  readingPages: "Reading your pages",
  /** CantRead for several pages: the board's sentence speaks of one page. */
  cantReadPages: "I can't find a question on these pages. They may be too dark, cut off, or other sheets.",
  /** A question cut from the pages could not be put on the desk. */
  openFailed: "That could not be opened, and your pages are still here. Try again.",
  /** WholeSplit when the model is unsure about more than one cut: the board only draws one. */
  unsureSeveral: (count: number) => `I'm unsure about ${count}.`,
  /** After "Looks right", while the questions are sent one after another. Like "Sending page 3 of 17". */
  keeping: (question: number, total: number) => `Keeping question ${question} of ${total}`,
  /** "Looks right" did not go through. */
  keepFailed: "The paper could not be kept, and your pages are still here. Try again.",
  /** Over the pages once they are all in, where "Pages so far" was while they arrived. */
  pagesCount: (pages: number) => `${pages} ${pages === 1 ? "page" : "pages"}`,
  /** The paper page's name in the browser tab. */
  paperPageTitle: "Your pages",
  /** A page thumbnail's accessible name. */
  pageAlt: (number: number) => `Page ${number}`,
  /** The paper's page could not be loaded. */
  paperFailed: "These pages could not be opened. They are still saved. Check your connection and try again.",
  deleteFailed: "The question could not be deleted. It is still on your desk. Try again.",
  /** A skipped question's second line on the day it was skipped: the board's line names a day. */
  skippedToday: "Skipped today",
  /** In Earlier, beside a question that was done today: the boards show "Monday" and "Last week". */
  today: "Today",
  /** In a paper's list, beside a question that is done, as "Skipped" is beside a skipped one. */
  questionDone: "Done",
  /** A paper's second line while it was brought but not kept yet. */
  paperWaiting: (pages: number) => `${pages} ${pages === 1 ? "page" : "pages"}, not cut into questions yet`,
  /** Deleting a paper, after the sentences for deleting a question. */
  deletePaperLabel: (name: string) => `Delete ${name}`,
  deletePaperTitle: "Delete this paper?",
  deletePaperWhat: "Its questions and your working on them go too.",
  deletePaperConfirm: "Delete this paper",
  deletePaperFailed: "The paper could not be deleted. It is still on your desk. Try again.",
  /** The desk's list did not arrive (PROGRESS.md, interface review, item 2). */
  deskFailed:
    "Your desk could not be loaded. Your questions are still saved. Check your connection and try again.",
  /** A question page that could not be opened, for a reason other than the question being gone. */
  questionFailed:
    "This question could not be opened. It is still on your desk. Check your connection and try again.",
  /** The same words as the ReadFail board's button. */
  tryAgain: "Try again",
} as const;
