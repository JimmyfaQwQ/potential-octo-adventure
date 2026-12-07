/**
 * Every sentence the sign-in pages show, in one place.
 *
 * `fromBoards` is copied word for word from the mockup boards (Landing,
 * SignUp, SignUpCode) and must not be changed without asking.
 *
 * `drafts` covers situations the boards do not draw: a wrong code, a code
 * that no longer works, mail that could not be sent. These sentences are
 * first drafts written for T4 and are waiting for review (PROGRESS.md,
 * question E1). They are in the site's voice: they say what happened and
 * what to do next, and they do not say "I".
 */

export const fromBoards = {
  landing: {
    returning: "I've been here before",
    headline: "Bring a physics question. I'll keep you company while you work on it.",
    lead: "Show me your working whenever you like, finished or not. I don't give marks.",
    start: "Start",
    steps: [
      { when: "First", title: "Bring it", text: "A photo or a PDF of whatever you are working on." },
      { when: "Then", title: "Work on it", text: "On your own paper, or on the page here." },
      { when: "Whenever", title: "Show me", text: "One thing that worked, one thing to try." },
    ],
    footer: "Free for students, paid for by donations.",
    openSource: "Open source",
  },
  email: {
    title: "What's your email?",
    label: "Email",
    hint: "You'll get a six-digit code.",
    send: "Send the code",
    promise:
      "No person sees what you bring. An AI model reads it to answer you. It isn't used for training, and you can delete all of it.",
    consent:
      "By continuing you confirm that you are 16 or over, or have a parent's or guardian's OK, and you agree to the terms.",
    whatHappens: "What happens to what you bring",
  },
  code: {
    title: "Check your inbox",
    onItsWay: (email: string) => `A code is on its way to ${email}.`,
    groupLabel: "Six-digit code",
    continue: "Continue",
    again: "Send it again",
    differentEmail: "Use a different email",
  },
  signOut: "Sign out",
} as const;

/**
 * What the front page's first two steps say while the first milestone takes
 * photos only and has no "on paper" mode. The boards' sentences are kept in
 * `fromBoards.landing.steps`.
 *
 * TO REVERT: when PDFs can be brought, drop the first entry; when working on
 * paper is built, drop the second. PROGRESS.md lists every sentence changed
 * this way under "以后要改回画板原文的文案".
 */
export const firstMilestoneSteps: Record<string, string> = {
  "Bring it": "Take a photo of the question you are working on.",
  "Work on it": "Write your working on the page here.",
};

export const drafts = {
  invalidEmail: "That doesn't look like an email address.",
  mailFailed: "The code could not be sent. Try again in a minute.",
  tooSoon: (seconds: number) =>
    `A code was sent a moment ago. Another one can be sent in ${seconds} ${seconds === 1 ? "second" : "seconds"}.`,
  tooMany: "Too many codes have been sent. Try again in an hour.",
  /** Only ever shown on the test site. */
  notOnList: "This is a test site. It only sends codes to the addresses on its list.",
  wrongCode: (triesLeft: number) =>
    `That code doesn't match. ${triesLeft} ${triesLeft === 1 ? "try" : "tries"} left.`,
  codeExpired: "That code no longer works. Send a new one.",
  sentAgain: "A new code is on its way.",
  offline: "The request didn't get through. Check your connection and try again.",
} as const;
