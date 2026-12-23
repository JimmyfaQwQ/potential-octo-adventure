/**
 * Every sentence and label on the page where a student works on a question.
 *
 * `fromBoards` is copied word for word from the boards (Practice, ToolsHint,
 * UploadOpen, PenSpotted) and must not be changed without asking.
 */

export const fromBoards = {
  paperLabel: "Scratch paper",
  toolbarLabel: "Pen tools",
  tools: {
    pen: { name: "Pen", hint: "for writing and drawing" },
    eraser: { name: "Eraser", hint: "" },
    // Not shown yet: see `firstMilestone` below.
    select: { name: "Select", hint: "to move something or ask about it" },
    undo: { name: "Undo", hint: "" },
  },
  hintLabel: "What the tools do",
  hintOk: "OK",
  /** Board: UploadOpen. On the paper while nothing is on it yet. */
  emptyPaper: "Write here. Typing works too.",
  /** Board: PenSpotted. Shown once, at the first stroke made with a pen. */
  penSpotted: {
    title: "That was a pen",
    body: "Pen on. Write or sketch anywhere; you can still type.",
    ok: "Got it",
    typeOnly: "Type only",
  },

  // The companion's corner, at the bottom right of the paper.
  /** Board: Practice. The button that shows the page to the companion. */
  showWorking: "Show my working",
  /** Board: PracticeReading. */
  reading: "Reading your working",
  cancel: "Cancel",
  /** Board: PracticeReading2. Read out for the three dots under the first sentence. */
  moreIsComing: "More is coming",
  companionLabel: "Companion",
  /** Board: PracticeFeedback. */
  feedbackLabel: "Companion feedback",
  /** The words the page puts before the companion's one direction. */
  oneThingToTry: "One thing to try:",
  backToIt: "Back to it",
  /** Boards: PracticeFeedback, PaperFeedback, MarkSchemeView. Starts an exploration of the topic the part is on. */
  exploreConcept: "Explore this concept",
  /** Board: PracticeComplete. */
  thatsItForNow: "That's it for now",
  /** Boards: PracticeComplete and FeedbackNext, "On to (b)". */
  onTo: (label: string) => `On to ${label}`,
  /**
   * Boards: FeedbackNext and FeedbackFinish. The buttons under what the
   * companion says when the method is whole and only the numbers are left.
   */
  numbersLeft: {
    finishAnyway: "I'll finish it anyway",
    finishIt: "I'll finish it",
    notThisTime: "Not this time",
  },
  /** Board: PracticePartB. On the paper under a part's label, until something is written for it. */
  writePartHere: (label: string) => `Write your answer to ${label} here`,
  /** Board: NoScheme. */
  noMarkScheme:
    "There is no mark scheme with this one, so this is my own reading of what the question wants.",
  /** Board: SamePage. The companion's words from last time follow, in quotation marks. */
  samePage: "Nothing on the page has changed since I last looked, so what I said still stands:",
  /** Board: PracticeNotes. */
  noteTag: "note",
  noteTagLabel: "Companion note on this line. Open it.",
  clearNotes: "Clear the notes",
  /** Board: TapEmpty. "A bit stuck" opens the Stuck menu. */
  emptyPage: {
    question: "Not sure where to start?",
    aBitStuck: "A bit stuck",
    justThinking: "Just thinking",
  },
  /** Board: PracticeCheckin. On paper the third answer is the one in the note beside the board Paper. */
  checkIn: {
    question: "How's it going?",
    fine: "Fine",
    aBitStuck: "A bit stuck",
    haveALook: "Have a look",
    snap: "Snap what I have",
  },
  /**
   * Boards: PracticeStuckOpen (the button beside "Show my working" and the
   * menu it opens), StuckMenu ("Ends this try.") and StuckEarly ("Reading…",
   * under an item that is not ready yet). The menu's other three items wait
   * for what they need (docs/decisions.md).
   */
  stuck: {
    title: "Stuck?",
    /** What a screen reader calls the menu, as the board names it. */
    menuLabel: "Stuck",
    skip: "Skip for now",
    oneLine: "Show one line of the mark scheme",
    whole: "See the full mark scheme",
    endsThisTry: "Ends this try.",
    reading: "Reading…",
  },
  /** Board: PracticeSkip. Said by the companion just after "Skip for now". */
  skipped: { said: "Skipped. It's on your desk.", back: "Back to the desk", undo: "Undo" },
  /** Board: PracticeReturn. On the paper of a skipped question when it is opened again: "Left here on Tuesday." */
  leftHere: (day: string) => `Left here on ${day}.`,
  /**
   * Boards: EarlierOpen, PracticeRedo, PracticeRedoPeek, PracticeRedoFeedback
   * and PracticeReturn: a try that is put away, and another on a clean page.
   * The boards name the earlier try by the day it ended, "Tuesday's try";
   * `name` is that, or what `drafts` has for a day the boards do not show.
   */
  again: {
    named: (day: string) => `${day}'s try`,
    cantBeChanged: (name: string) => `${name}. It can't be changed.`,
    tryAgain: "Try it again on a clean page",
    hidden: (name: string) => `${name} is hidden`,
    show: "Show",
    hide: "Hide",
    /** Board: PracticeReturn, beside "Left here on Tuesday." */
    cleanPageInstead: "Start on a clean page instead",
    /** Board: PracticeRedoFeedback. */
    seeBoth: "See both tries",
    /** Board: PracticeRedoFeedback. After what the companion says about the student, the way to all of it. */
    whatIKnow: "What I know about you",
  },
  /** Board: RevealPoint. One marking point of the student's own mark scheme. */
  revealPoint: {
    from: (part: string, line: number, lines: number) =>
      `From your mark scheme · part ${part}, ${line} of ${lines}`,
    next: "Show the next line",
  },
  /**
   * Board: EndAttempt. Its second sentence, `comesBack`, is said when the
   * question will come back: the first time its mark scheme is read
   * (docs/decisions.md, 2026-12-18).
   */
  endAttempt: {
    title: "See the whole mark scheme?",
    body: "That ends this try.",
    comesBack: "The question comes back blank in a few days.",
    show: "Show it",
    keep: "Keep trying",
  },
  /** Board: PracticeComplete. */
  compare: "Compare with the mark scheme",
  /** Board: MarkSchemeView. `comesBack` is said by the companion while the question is still to come back. */
  markSchemeView: {
    working: "Your working",
    schemeLabel: "Your mark scheme",
    scheme: "Your mark scheme, as you uploaded it",
    comesBack: "This one comes back blank in a few days.",
  },
  /** Board: CeilingNear. Said by the site. */
  ceilingNear: "The companion can look a few more times today. More tomorrow.",
  /** Board: CeilingHit. Said by the site. */
  ceilingHit: {
    title: "The companion is done for today",
    body: "Back tomorrow morning. There is a daily limit so the donations last for everyone.",
    unchanged: "Your working is unchanged.",
  },
  /** Board: UploadConfirm. Said by the companion when it was unsure of the parts it read. */
  parts: {
    unsure: "I wasn't sure I read this right.",
    /** "(a) · 3 marks". The board never shows one mark, or a part with none printed. */
    part: (label: string, marks: number | null) =>
      marks === null ? label : `${label} · ${marks} ${marks === 1 ? "mark" : "marks"}`,
    /** A part's marks the way a paper prints them beside the part. */
    printed: (marks: number) => `[${marks}]`,
    /** The marks alone, beside the label of the part the student is on. */
    marks: (marks: number) => `${marks} ${marks === 1 ? "mark" : "marks"}`,
    change: "Change",
    add: "Add a part",
    /** Not shown: see `changedFromBoards`. */
    thatsRightStart: "That's right, start",
  },
  /** Board: Practice. The strip under the question that lists what is attached to it. */
  brought: {
    title: "What you brought",
    question: "the question",
    markScheme: (pages: number) => `mark scheme, ${pages} ${pages === 1 ? "page" : "pages"}`,
  },
  /** Board: NoScheme. The button that brings a mark scheme. */
  addMarkScheme: "Add the mark scheme",
  /** Board: UploadConfirm. Said by the companion, under the parts it was unsure of. */
  gotMarkScheme: {
    title: "Got the mark scheme?",
    text: "With it I can point at exact lines of the mark scheme. Without it I go by the physics.",
    add: "Add it",
  },
  /**
   * Boards: Paper, PaperPair, PaperReading and PaperFeedback: working on
   * paper, with a phone as the camera. `write`, `uploadInstead`, `retake`
   * and `addPage` are not shown as they are here while no phone can be
   * paired: see `fourthStep`.
   */
  onPaper: {
    paper: "On paper",
    screen: "On screen",
    write:
      "Write on your paper. When you want me to look, photograph it with your phone. Unfinished is fine.",
    uploadInstead: "Upload a photo from this laptop instead",
    retake: "Retake on your phone",
    addPage: "Add a page on your phone",
    /** Board: PaperReading. */
    reading: "Reading your page",
  },
  /** Board: ReadFail. Its first sentence is replaced: see `changedFromBoards`. */
  readFail: {
    original: "I couldn't finish reading that.",
    unchanged: "Your working is unchanged.",
    tryAgain: "Try again",
    notNow: "Not now",
  },
} as const;

/**
 * Sentences that differ from the boards on purpose.
 *
 * ReadFail: the board has the companion say "I couldn't finish reading
 * that." docs/spec.md ("谁在说话") and docs/decisions.md have faults said by the
 * site, without "I", and the spec comes before the boards. So the site says
 * it (2026-12-08; PROGRESS.md, question G3).
 */
export const changedFromBoards = {
  readFail: "The companion couldn't finish reading that.",
  /**
   * UploadConfirm: the board's button is "That's right, start", on a page
   * that comes before the question opens. The question is open by the time
   * its parts have been read, so the check sits on the question page and
   * there is nothing left to start (docs/decisions.md, 2026-12-10).
   */
  thatsRight: "That's right",
} as const;

/**
 * What the page says instead while the first milestone has no "ask about
 * it": selecting only moves or deletes.
 *
 * TO REVERT: when a selection can be asked about, delete this block and use
 * `fromBoards.tools.select.hint`. PROGRESS.md lists every sentence changed
 * this way under "以后要改回画板原文的文案".
 */
export const firstMilestone = {
  selectHint: "to move something",
} as const;

/**
 * What the page says about working on paper while a phone cannot be paired
 * as the camera. Step four brings the photos in from the question's own
 * page; the phone was set aside (docs/milestones.md, PROGRESS.md). The
 * boards' sentences all speak of the phone, so each is cut down to what can
 * be done now (docs/decisions.md, "文案").
 *
 * TO REVERT: when a phone can be paired, delete this block and use
 * `fromBoards.onPaper`. PROGRESS.md lists every sentence changed this way.
 */
export const fourthStep = {
  write: "Write on your paper. When you want me to look, upload a photo of it. Unfinished is fine.",
  upload: "Upload a photo",
  retake: "Retake",
  addPage: "Add a page",
} as const;

/** Not drawn on any board; a first draft waiting for review. */
export const drafts = {
  /** What a screen reader calls the switch between working on paper and on screen. Never shown. */
  workingOnLabel: "Where you are working",
  /** What a screen reader calls the photographed working, and each photo of it. Never shown. */
  photosLabel: "Your working on paper",
  photoAlt: (page: number) => `Page ${page} of your working`,
  /** More photos than one question's working can hold (a number in the config). Said by the site. */
  workingFull: (limit: number) => `A question's working can be up to ${limit} pages.`,
  /** The button beside selected ink. */
  deleteSelection: "Delete",
  /** What a screen reader calls the box a line is typed into. Never shown. */
  typingLabel: "A line of your working",
  /**
   * What the site says when the companion saw that someone may be in danger
   * and gave no feedback (companion/instructions.md, the `safety:` tag). The
   * project owner settled these words and this address on 2026-12-09
   * (docs/decisions.md).
   */
  safety:
    "The companion has not given feedback on this page. If you are in danger, or thinking about hurting yourself, please tell an adult you trust or contact a helpline near you now. You can find one for your country at findahelpline.com.",
  /** What a screen reader calls the parts under the question's picture. Never shown. */
  partsLabel: "Parts of this question",
  /** What a screen reader calls the two steps beside the current part. Never shown. */
  previousPart: "Previous part",
  nextPart: "Next part",
  /** UploadConfirm does not draw what "Change" opens: two fields and two ways out. */
  partField: "Part",
  marksField: "Marks",
  partDone: "Done",
  partRemove: "Remove",
  /** A part just added, before it has a label. */
  partUnnamed: "New part",
  /** "That's right" did not go through. Said by the site. */
  partsFailed: "The parts could not be saved. Try again.",
  /**
   * In the frame on the feedback card that says there is no mark scheme,
   * beside "Add the mark scheme": the student's other answer. It puts the
   * frame away, and for a question cut from a paper the paper's other
   * questions leave it out too. The owner asked for a way to say so on 2026-12-11 ("I actually
   * don't have marking scheme for this entire paper", "不再显示的按钮"); these
   * words are a draft of that.
   */
  noScheme: "I don't have one",
  /** While a mark scheme is read. Said by the companion, like "Reading your pages" on a paper's page. */
  readingScheme: "Reading your mark scheme",
  /** The question's marking was not on the pages brought as its mark scheme. Said by the companion, after CantRead. */
  schemeNotFound: "I can't find this question in those pages.",
  /** The same on a paper's page, when none of its questions was found. */
  schemeNotFoundPaper: "I can't find this paper's questions in those pages.",
  /**
   * Under a greyed item of the Stuck menu when the question has no mark
   * scheme. The owner chose greyed over left out on 2026-12-14; the boards
   * grey an item only while it is being read, so they have no words for
   * this. These are the first clause of `fromBoards.noMarkScheme`.
   */
  stuckNoScheme: "There is no mark scheme with this one.",
  /** RevealPoint for a question without parts: the board's heading without "part (a)". */
  revealPointNoPart: (line: number, lines: number) => `From your mark scheme · ${line} of ${lines}`,
  /** PracticeReturn when the question is opened again on the day it was skipped. */
  leftHereToday: "Left here today.",
  /**
   * What an earlier try is called when the boards' "Tuesday's try" does not
   * fit: it ended today, or more than six days ago, where a weekday would no
   * longer say which day.
   */
  tryToday: "Today's try",
  tryOn: (date: string) => `Your try on ${date}`,
  /** A try that was put away with nothing written in it. */
  tryEmpty: "Nothing was written on this try.",
  /** A try that was put away could not be fetched. Said by the site. */
  tryFailed: "That try could not be opened. Try again.",
  /** A skip, or the mark scheme, could not be reached. Said by the site. */
  stuckFailed: "That did not go through. Try again.",
  /**
   * On the short card, which shows each thing to look at on one line so the
   * notes on the paper are not covered: opens the card to its full length.
   */
  readItAll: "Read it all",
} as const;
