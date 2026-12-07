import type { Mailer } from "../../ports";

/**
 * The email interface on Cloudflare Email Service (the `send_email` binding).
 *
 * `from` must be an address on a domain that has been onboarded for sending
 * in the Cloudflare dashboard. In local development the binding does not
 * send: wrangler prints the message to the console instead.
 */
export function cloudflareMailer(binding: SendEmail, from: string): Mailer {
  return {
    async send({ to, subject, text, html }) {
      await binding.send({ to, from, subject, text, html });
    },
  };
}
