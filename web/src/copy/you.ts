/**
 * Every sentence and label about what the companion knows of a student: the
 * question it asks before it keeps anything, the page "What I know about
 * you", and the one switch on the Settings page.
 *
 * `fromBoards` is copied word for word from the boards (ProfileAsk, AboutYou,
 * Settings, HomeNoMemory) and must not be changed without asking.
 */

export const fromBoards = {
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
};
