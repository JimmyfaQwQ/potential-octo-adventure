/**
 * Interface 4 of 6: sending email.
 *
 * The site sends two kinds of mail, both transactional: the six-digit sign-in
 * code, and later the one notice a week before a student's content is
 * deleted. The sender address belongs to the implementation, not the caller.
 */

export interface EmailMessage {
  to: string;
  subject: string;
  /** Plain-text body. Always present, so every mail reads without HTML. */
  text: string;
  html?: string;
}

export interface Mailer {
  /** Resolves once the mail is accepted for delivery; rejects otherwise. */
  send(message: EmailMessage): Promise<void>;
}
