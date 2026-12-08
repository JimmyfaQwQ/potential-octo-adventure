import { type FormEvent, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { api } from "../api";
import { SiteNote } from "../components/SiteNote";
import { drafts, fromBoards } from "../copy/sign-in";
import { usePageTitle } from "../page-title";
import "./SignIn.css";

const copy = fromBoards.email;

/** What the backend's answer to "send a code" means, as a sentence or as success. */
export async function requestCode(email: string): Promise<{ ok: true } | { ok: false; message: string }> {
  let response: Awaited<ReturnType<typeof api.auth.code.$post>>;
  try {
    response = await api.auth.code.$post({ json: { email } });
  } catch {
    return { ok: false, message: drafts.offline };
  }
  if (response.ok) return { ok: true };

  const body = (await response.json().catch(() => null)) as {
    error?: string;
    retryAfterSeconds?: number;
  } | null;
  switch (body?.error) {
    case "invalid_email":
      return { ok: false, message: drafts.invalidEmail };
    case "too_soon":
      return { ok: false, message: drafts.tooSoon(body.retryAfterSeconds ?? 60) };
    case "too_many":
      return { ok: false, message: drafts.tooMany };
    case "not_on_list":
      return { ok: false, message: drafts.notOnList };
    default:
      return { ok: false, message: drafts.mailFailed };
  }
}

/**
 * Board: SignUp ("Arriving 2: your email"). New and returning students both
 * start here.
 *
 * Two differences from the board, both because the pages do not exist yet:
 * "terms" is plain text, not a link, and the link "What happens to what you
 * bring" is left out. Both pages are needed before launch.
 */
export function SignUp() {
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState<string>((location.state as { email?: string } | null)?.email ?? "");
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string>();
  const field = useRef<HTMLInputElement>(null);
  usePageTitle(copy.title);

  // Back to the field with the problem, which then reads the message out:
  // the button that was pressed was disabled while sending and lost the focus.
  useEffect(() => {
    if (problem) field.current?.focus();
  }, [problem]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSending(true);
    setProblem(undefined);
    const result = await requestCode(email);
    setSending(false);
    if (result.ok) navigate("/sign-in/code", { state: { email: email.trim().toLowerCase() } });
    else setProblem(result.message);
  }

  return (
    <div className="sign-in">
      <form className="sign-in-card" onSubmit={submit} noValidate>
        <h1 className="sign-in-title">{copy.title}</h1>
        <div>
          <label className="sign-in-label" htmlFor="email">
            {copy.label}
          </label>
          <input
            id="email"
            ref={field}
            className="sign-in-input"
            aria-invalid={problem ? true : undefined}
            aria-describedby={problem ? "email-problem" : undefined}
            type="email"
            name="email"
            autoComplete="email"
            // biome-ignore lint/a11y/noAutofocus: the page has one field and one job
            autoFocus
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
          <p className="sign-in-hint">{copy.hint}</p>
        </div>
        {problem && <SiteNote id="email-problem">{problem}</SiteNote>}
        <button className="button-primary" type="submit" disabled={sending || email.trim() === ""}>
          {copy.send}
        </button>
        <p className="sign-in-promise">{copy.promise}</p>
        <p className="sign-in-consent">{copy.consent}</p>
      </form>
    </div>
  );
}
