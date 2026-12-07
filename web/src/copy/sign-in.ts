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
    headline: "I'm an AI that sits in the corner of your page while you do physics.",
    lead: "Show me your working when you want a second pair of eyes. I'll tell you what's right and what I'd look at again.",
    start: "Start",
    /**
     * The still of the question page beside the sentence. The question, the
     * three lines and the note are the example on the boards Practice and
     * PracticeFeedback (the question without its parts and marks). The two
     * sentences in the card are what the companion said about that page in
     * the evals, word for word, so the front page shows the voice it has.
     */
    still: {
      question:
        "A block of mass 0.40 kg is released from rest at the top of a rough incline of height 85 cm. It reaches the bottom at 3.2 m s⁻¹. Calculate the work done against friction.",
      lines: ["Ep = mgh = 0.40 × 9.81 × 85", "Ek = ½ mv² = ½ × 0.40 × 3.2²", "W = Ep − Ek"],
      /** Beside the first line. */
      note: "← what unit is this?",
      said: "Your energy balance works because the difference between Ep and Ek is the work done against friction.",
      toTry: "check the unit on that 85; the height in mgh needs to be in metres.",
    },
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
