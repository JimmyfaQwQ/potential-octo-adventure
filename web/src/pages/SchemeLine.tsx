import type { BringScheme } from "../bring/scheme";
import { SiteNote } from "../components/SiteNote";
import { changedFromBoards, drafts, fromBoards } from "../copy/practice";
import "./SchemeLine.css";

/**
 * How a question's or a paper's mark scheme stands, and the way to bring
 * one (../bring/scheme.tsx), on the question's page and on a kept paper's.
 * `SchemeLine` is a run of small pieces for a row:
 *
 * - none yet: "Add the mark scheme" (board: NoScheme, the button's words);
 * - on its way: one quiet line, as for a paper's pages;
 * - being read: the companion's dot and one line;
 * - with the question: "mark scheme, 2 pages" (board: Practice).
 *
 * `SchemeSaid` is what there is to tell the student, each a line or a note
 * of its own under that row:
 *
 * - not found on the pages: the companion says so, and the button is back;
 * - the reading did not finish: the site says so and offers another try;
 * - the pages did not arrive, or were too many: the site says so.
 */
export function SchemeLine({ bring }: { bring: BringScheme }) {
  const { phase, busy } = bring;
  return (
    <>
      {phase.is === "read" && (
        <span className="brought-chip">{fromBoards.brought.markScheme(phase.pages)}</span>
      )}
      {phase.is === "sending" && (
        <span className="scheme-status" role="status">
          {phase.line}
        </span>
      )}
      {phase.is === "reading" && (
        <span className="scheme-status scheme-reading" role="status">
          <span className="companion-dot scheme-dot" aria-hidden="true" />
          {drafts.readingScheme}
        </span>
      )}
      {(phase.is === "absent" || phase.is === "none") && (
        <button className="button-quiet scheme-add" type="button" disabled={busy} onClick={bring.add}>
          {fromBoards.addMarkScheme}
        </button>
      )}
    </>
  );
}

export function SchemeSaid({ bring, notFound }: { bring: BringScheme; notFound: string }) {
  const { phase, busy } = bring;
  return (
    <>
      {phase.is === "none" && (
        <p className="scheme-said">
          <span className="companion-dot scheme-dot" aria-hidden="true" />
          {notFound}
        </p>
      )}
      {phase.is === "unread" && (
        <div className="scheme-note">
          <SiteNote
            action={
              <button className="button-quiet" type="button" disabled={busy} onClick={bring.retry}>
                {fromBoards.readFail.tryAgain}
              </button>
            }
          >
            {changedFromBoards.readFail}
          </SiteNote>
        </div>
      )}
      {bring.note && (
        <div className="scheme-note">
          <SiteNote>{bring.note}</SiteNote>
        </div>
      )}
    </>
  );
}

/**
 * A few words about the mark scheme with two ways to answer them, in a
 * dashed frame inside a card of the companion's (board: UploadConfirm, "Got
 * the mark scheme?"). The first answer brings one; the second puts the frame
 * away. It is used where the companion asks for the mark scheme: on the card
 * that checks the question's parts, and on the feedback card when the
 * companion had no mark scheme to read the working against (board: NoScheme).
 */
export function SchemeAsk(props: {
  title?: string;
  text: string;
  add: string;
  /** Left out while a mark scheme cannot be brought, for instance while one is being sent. */
  onAdd?: () => void;
  later: string;
  onLater: () => void;
}) {
  return (
    <div className="scheme-ask">
      <div className="scheme-ask-words">
        {props.title && <div className="scheme-ask-title">{props.title}</div>}
        <p>{props.text}</p>
      </div>
      <div className="scheme-ask-actions">
        {props.onAdd && (
          <button className="button-quiet" type="button" onClick={props.onAdd}>
            {props.add}
          </button>
        )}
        <button className="scheme-ask-later" type="button" onClick={props.onLater}>
          {props.later}
        </button>
      </div>
    </div>
  );
}
