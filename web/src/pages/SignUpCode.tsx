import { type ClipboardEvent, type FormEvent, type KeyboardEvent, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router";
import { api } from "../api";
import { SiteNote } from "../components/SiteNote";
import { drafts, fromBoards } from "../copy/sign-in";
import { usePageTitle } from "../page-title";
import { useSession } from "../session";
import { requestCode } from "./SignUp";
import "./SignIn.css";

const copy = fromBoards.code;
const LENGTH = 6;

/**
 * Board: SignUpCode ("Arriving 3: the code"). Six boxes, one digit each.
 * Typing moves to the next box, Backspace moves back, and a pasted code
 * fills all six.
 */
export function SignUpCode() {
  const navigate = useNavigate();
  const { refresh } = useSession();
  const email = (useLocation().state as { email?: string } | null)?.email;
  usePageTitle(copy.title);

  const [digits, setDigits] = useState<string[]>(() => Array<string>(LENGTH).fill(""));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string>();
  const boxes = useRef<(HTMLInputElement | null)[]>([]);

  // Opened directly, without an email to check a code against.
  if (!email) return <Navigate to="/sign-in" replace />;

  const code = digits.join("");

  function fill(from: number, text: string) {
    const typed = text.replace(/\D/g, "").slice(0, LENGTH - from);
    if (typed === "") return;
    setNote(undefined);
    setDigits((current) =>
      current.map((digit, i) => (i >= from && i < from + typed.length ? (typed[i - from] ?? "") : digit)),
    );
    boxes.current[Math.min(from + typed.length, LENGTH - 1)]?.focus();
  }

  function onKeyDown(index: number, event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Backspace" && digits[index] === "" && index > 0) {
      setDigits((current) => current.map((digit, i) => (i === index - 1 ? "" : digit)));
      boxes.current[index - 1]?.focus();
    }
    if (event.key === "ArrowLeft") boxes.current[index - 1]?.focus();
    if (event.key === "ArrowRight") boxes.current[index + 1]?.focus();
  }

  function onPaste(index: number, event: ClipboardEvent<HTMLInputElement>) {
    event.preventDefault();
    fill(index, event.clipboardData.getData("text"));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (code.length !== LENGTH || !email) return;
    setBusy(true);
    setNote(undefined);
    try {
      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const response = await api.auth.verify.$post({ json: { email, code, timezone } });
      if (response.ok) {
        await refresh();
        navigate("/desk", { replace: true });
        return;
      }
      const body = (await response.json().catch(() => null)) as {
        error?: string;
        triesLeft?: number | null;
      } | null;
      setNote(
        body?.error === "wrong_code" && typeof body.triesLeft === "number"
          ? drafts.wrongCode(body.triesLeft)
          : drafts.codeExpired,
      );
      setDigits(Array<string>(LENGTH).fill(""));
      boxes.current[0]?.focus();
    } catch {
      setNote(drafts.offline);
    } finally {
      setBusy(false);
    }
  }

  async function sendAgain() {
    if (!email) return;
    setBusy(true);
    const result = await requestCode(email);
    setBusy(false);
    setNote(result.ok ? drafts.sentAgain : result.message);
  }

  return (
    <div className="sign-in">
      <form className="sign-in-card" onSubmit={submit}>
        <h1 className="sign-in-title">{copy.title}</h1>
        <p className="sign-in-text">{copy.onItsWay(email)}</p>
        {/* biome-ignore lint/a11y/useSemanticElements: the board names this group; a fieldset would add a visible frame */}
        <div
          className="code-boxes"
          role="group"
          aria-label={copy.groupLabel}
          aria-describedby={note ? "code-note" : undefined}
        >
          {digits.map((digit, index) => (
            <input
              // biome-ignore lint/suspicious/noArrayIndexKey: six fixed boxes that never reorder
              key={index}
              ref={(element) => {
                boxes.current[index] = element;
              }}
              className="code-box"
              aria-label={`Digit ${index + 1} of ${LENGTH}`}
              inputMode="numeric"
              autoComplete={index === 0 ? "one-time-code" : "off"}
              // biome-ignore lint/a11y/noAutofocus: the page has one job
              autoFocus={index === 0}
              maxLength={LENGTH}
              value={digit}
              onChange={(event) => {
                if (event.target.value === "")
                  setDigits((current) => current.map((d, i) => (i === index ? "" : d)));
                else fill(index, event.target.value.replace(digit, "") || event.target.value);
              }}
              onKeyDown={(event) => onKeyDown(index, event)}
              onPaste={(event) => onPaste(index, event)}
              onFocus={(event) => event.target.select()}
            />
          ))}
        </div>
        {note && <SiteNote id="code-note">{note}</SiteNote>}
        <button className="button-primary" type="submit" disabled={busy || code.length !== LENGTH}>
          {copy.continue}
        </button>
        <div className="sign-in-links">
          <button className="link-quiet" type="button" onClick={sendAgain} disabled={busy}>
            {copy.again}
          </button>
          <Link className="link-quiet" to="/sign-in" state={{ email }}>
            {copy.differentEmail}
          </Link>
        </div>
      </form>
    </div>
  );
}
