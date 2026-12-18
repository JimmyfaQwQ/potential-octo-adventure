import {
  type ComponentProps,
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useNavigate } from "react-router";
import { api } from "../api";
import { fromBoards } from "../copy/you";
import "./ProfileAsk.css";

/**
 * Board: ProfileAsk. Before the companion keeps anything about how a student
 * works, it asks, once: when the student leaves a question it has replied to
 * (docs/spec.md, "新用户": "学生离开第一道题时，伴侣问一次是否记住他的做法；同意后才
 * 建立 profile").
 *
 * A page a student can leave a question from wraps itself in `LeaveAsking`.
 * Its ways out (the link to the desk, "That's it for now", "Back to the
 * desk") go through `useLeave` or `LeaveLink`, so that the question can be
 * asked first. The student's answer is kept and they go where they were
 * going. A student who closes the page instead is asked the next time they
 * leave a question.
 */

/** Goes to `to`, after the companion's question when it is due. */
type Leave = (to: string) => void;

const Context = createContext<Leave | null>(null);

/**
 * The student has answered, in this browser's memory of the page. Once they
 * have, leaving a question asks the backend nothing.
 */
let answered = false;

export function LeaveAsking({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  /** Where the student was going when the question came up. */
  const [waiting, setWaiting] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const leave = useCallback<Leave>(
    (to) => {
      if (answered) return navigate(to);
      void (async () => {
        try {
          const response = await api.you.$get();
          if (response.ok) {
            const you = await response.json();
            if (you.ask) return setWaiting(to);
            answered = you.remembers !== null;
          }
        } catch {
          // The question keeps for another day; the student is on their way.
        }
        navigate(to);
      })();
    },
    [navigate],
  );

  async function answer(remembers: boolean) {
    if (waiting === null || sending) return;
    setSending(true);
    try {
      const response = await api.you.remembers.$put({ json: { remembers } });
      // An answer that did not arrive is asked for again the next time.
      if (response.ok) answered = true;
    } catch {
      // As above.
    }
    navigate(waiting);
  }

  // The first answer takes the focus, so the keyboard is in the card.
  const yes = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (waiting !== null) yes.current?.focus();
  }, [waiting]);

  const copy = fromBoards.ask;
  return (
    <Context value={leave}>
      {children}
      {waiting !== null && (
        <div className="profile-ask-over">
          <section className="profile-ask" role="dialog" aria-modal="true" aria-label={copy.label}>
            <div className="profile-ask-said">
              <span className="profile-ask-dot" aria-hidden="true" />
              <p>{copy.question}</p>
            </div>
            <p className="profile-ask-things">{copy.thingsLike}</p>
            <div className="profile-ask-answers">
              <button
                ref={yes}
                className="profile-ask-yes"
                type="button"
                disabled={sending}
                onClick={() => void answer(true)}
              >
                {copy.yes}
              </button>
              <button
                className="profile-ask-no"
                type="button"
                disabled={sending}
                onClick={() => void answer(false)}
              >
                {copy.no}
              </button>
            </div>
            <p className="profile-ask-either">{copy.eitherWay}</p>
          </section>
        </div>
      )}
    </Context>
  );
}

/** Leaves for another page, by way of the companion's question when it is due. */
export function useLeave(): Leave {
  const leave = useContext(Context);
  const navigate = useNavigate();
  return useMemo(() => leave ?? ((to: string) => void navigate(to)), [leave, navigate]);
}

/** A link out of a question. It is a link in every way; only an ordinary click is taken over. */
export function LeaveLink({ to, onClick, ...rest }: ComponentProps<typeof Link> & { to: string }) {
  const leave = useLeave();
  return (
    <Link
      to={to}
      {...rest}
      onClick={(event) => {
        onClick?.(event);
        // Opening in a new tab or window leaves the question open here.
        if (event.defaultPrevented || event.button !== 0) return;
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        leave(to);
      }}
    />
  );
}
