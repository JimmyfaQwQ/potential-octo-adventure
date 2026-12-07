/**
 * Every sentence and label on the page where a student works on a question.
 *
 * `fromBoards` is copied word for word from the boards (Practice, ToolsHint)
 * and must not be changed without asking.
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

/** Not drawn on any board; a first draft waiting for review. */
export const drafts = {
  /** The button beside selected ink. */
  deleteSelection: "Delete",
} as const;
