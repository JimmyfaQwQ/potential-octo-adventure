import type { SchemePart } from "worker/src/app/scheme";
import { drafts, fromBoards } from "../copy/practice";
import { LeaveLink } from "./ProfileAsk";
import "./Stuck.css";

/**
 * The Stuck menu and what its items open, in the companion's corner of the
 * question page (docs/spec.md, "卡住了"; docs/milestones.md, step three).
 * Which of them shows, and what pressing each does, is decided in
 * ./Companion.tsx; these only draw.
 *
 * Boards: PracticeStuckOpen and StuckMenu (the menu), StuckEarly (an item
 * that is not ready yet), PracticeSkip, RevealPoint, EndAttempt.
 *
 * Three of the spec's six items are here: skip, one line of the mark
 * scheme, the whole mark scheme. The other three (which formulas, read
 * about this, another way to see it) wait for what they need
 * (docs/decisions.md).
 */

/**
 * Whether something of the question's mark scheme can be shown:
 *   'ready'    it can;
 *   'reading'  a mark scheme is on its way in or being read;
 *   'unread'   its reading did not finish (the strip under the question says so, and offers another try);
 *   'none'     the question has no mark scheme.
 */
export type SchemeReady = "ready" | "reading" | "unread" | "none";

/** What the menu says under an item that cannot be opened. */
function whyNot(ready: SchemeReady): string | undefined {
  if (ready === "reading") return fromBoards.stuck.reading;
  if (ready === "none") return drafts.stuckNoScheme;
  return undefined;
}

function Item(props: { name: string; under?: string; off?: boolean; onPick: () => void }) {
  const className = props.off ? "stuck-item stuck-item-off" : "stuck-item";
  return (
    <button
      className={className}
      type="button"
      role="menuitem"
      // Greyed, not removed and not disabled: the menu looks the same with
      // and without a mark scheme (docs/decisions.md, 2026-12-14), and a
      // keyboard or a screen reader can still reach the item and its reason.
      aria-disabled={props.off || undefined}
      onClick={props.off ? undefined : props.onPick}
    >
      <span className="stuck-item-name">{props.name}</span>
      {props.under && <span className="stuck-item-under">{props.under}</span>}
    </button>
  );
}

export function StuckMenu(props: {
  /** Whether a line of the mark scheme can be shown, and whether its pages can. */
  lines: SchemeReady;
  whole: SchemeReady;
  onSkip: () => void;
  onLine: () => void;
  onWhole: () => void;
}) {
  const { stuck } = fromBoards;
  return (
    <div className="stuck-menu" role="menu" aria-label={stuck.menuLabel}>
      <div className="stuck-menu-title">{stuck.title}</div>
      <Item name={stuck.skip} onPick={props.onSkip} />
      <Item
        name={stuck.oneLine}
        off={props.lines !== "ready"}
        under={whyNot(props.lines)}
        onPick={props.onLine}
      />
      <Item
        name={stuck.whole}
        off={props.whole !== "ready"}
        under={props.whole === "ready" ? stuck.endsThisTry : whyNot(props.whole)}
        onPick={props.onWhole}
      />
    </div>
  );
}

/** One marking point, with the part it belongs to. */
export interface SchemeLineShown {
  /** Empty for a question without parts. */
  part: string;
  text: string;
}

/**
 * The marking points a student on `current` is shown, one at a time: those
 * of that part. A mark scheme often splits a part further than the question
 * was read ("(a)(i)" under "(a)"), so parts that start with the label count
 * too; and when nothing matches, or the question has no parts, the lines are
 * the whole question's.
 */
export function linesFor(parts: readonly SchemePart[], current: string | undefined): SchemeLineShown[] {
  const exact = parts.filter((part) => part.label === current);
  const under = current ? parts.filter((part) => part.label.startsWith(current)) : [];
  const mine = exact.length > 0 ? exact : under.length > 0 ? under : parts;
  return mine.flatMap((part) => part.points.map((text) => ({ part: part.label, text })));
}

/** Board: RevealPoint. The mark scheme is the student's own, so the card is neither the companion's nor the site's. */
export function RevealPoint(props: {
  line: SchemeLineShown;
  /** Counted from 1. */
  number: number;
  of: number;
  /** Left out on the last line. */
  onNext?: () => void;
  onBack: () => void;
}) {
  const { line, number, of } = props;
  return (
    <section className="stuck-card" aria-labelledby="reveal-point-title">
      <h2 className="stuck-card-from" id="reveal-point-title">
        {line.part === ""
          ? drafts.revealPointNoPart(number, of)
          : fromBoards.revealPoint.from(line.part, number, of)}
      </h2>
      <p className="stuck-point">{line.text}</p>
      <div className="companion-actions">
        {props.onNext && (
          <button className="button-quiet" type="button" onClick={props.onNext}>
            {fromBoards.revealPoint.next}
          </button>
        )}
        <button className="companion-primary" type="button" onClick={props.onBack}>
          {fromBoards.backToIt}
        </button>
      </div>
    </section>
  );
}

/**
 * Board: EndAttempt. Asked before the whole mark scheme is shown, since that
 * ends the try. `comesBack`: the question will be back on the desk in a few
 * days, which it is once (docs/decisions.md, 2026-12-18), and the card says so.
 */
export function EndAttempt(props: {
  busy: boolean;
  comesBack: boolean;
  onShow: () => void;
  onKeep: () => void;
}) {
  const { endAttempt } = fromBoards;
  return (
    <section className="stuck-card" aria-labelledby="end-attempt-title">
      <h2 className="stuck-card-title" id="end-attempt-title">
        {endAttempt.title}
      </h2>
      <p className="stuck-card-body">
        {props.comesBack ? `${endAttempt.body} ${endAttempt.comesBack}` : endAttempt.body}
      </p>
      <div className="companion-actions">
        <button className="site-card-primary" type="button" disabled={props.busy} onClick={props.onShow}>
          {endAttempt.show}
        </button>
        <button className="button-quiet" type="button" onClick={props.onKeep}>
          {endAttempt.keep}
        </button>
      </div>
    </section>
  );
}

/** Board: PracticeSkip. `backTo` is the desk, or the paper the question was cut from. */
export function Skipped(props: { backTo: string; onUndo: () => void }) {
  const { skipped } = fromBoards;
  return (
    <section className="companion-card" aria-label={fromBoards.companionLabel}>
      <div className="companion-said">
        <span className="corner-dot" aria-hidden="true" />
        <p>{skipped.said}</p>
      </div>
      <div className="companion-actions">
        <LeaveLink className="companion-primary" to={props.backTo}>
          {skipped.back}
        </LeaveLink>
        <button className="companion-link" type="button" onClick={props.onUndo}>
          {skipped.undo}
        </button>
      </div>
    </section>
  );
}
