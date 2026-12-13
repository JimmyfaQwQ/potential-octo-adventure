import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { questionImage, type Strip } from "../bring/crop";
import { PRODUCT_NAME } from "../config";
import { drafts, fromBoards, fromOwner } from "../copy/desk";
import { dateOf } from "../when";

const copy = fromBoards.cut;

/**
 * The cut screen. Board: WholeSplit ("Whole paper 1: where it was cut").
 *
 * The pages are shown small with a dashed line where one question ends and
 * the next begins, beside the list of questions. Where the model was unsure
 * whether two blocks are one question or two, the student says which; that
 * is the only thing asked (docs/spec.md, "只问拿不准的那一处"). "Looks right"
 * cuts each question's picture out of the pages, sends them, and keeps the
 * paper under its name.
 *
 * This file holds the screen's state (`useCut`) and its three pieces. The
 * paper's page (PaperPage) places them: the head and the list in its right
 * column, the foot under them, and the cut lines on the pages in its left
 * column, which is why the state lives in a hook and not in one component.
 *
 * Left out, with step two: the navigation in the board's header, and the
 * four ways of using a paper that the board's button leads to
 * (docs/decisions.md, "推进").
 */

export interface CutQuestion {
  number: string;
  words: string;
  marks: number | null;
  strips: Strip[];
  /** The model could not tell whether this and the one before it are one question or two. */
  unsure: boolean;
}

/** A question as it stands on this screen, after the student's answers. */
export interface Standing extends CutQuestion {
  /** Its place in the model's list, to record an answer against and to tell rows apart. */
  source: number;
  /** True while the student has not yet said whether it is one with the question before it. */
  asked: boolean;
}

export interface Cut {
  /** The questions as they stand: two blocks the student called one are joined. */
  questions: Standing[];
  /** How many "one question, or two?" are still unanswered. */
  asking: number;
  answer: (source: number, said: "one" | "two") => void;
  name: string;
  setName: (name: string) => void;
  keep: () => Promise<void>;
  busy: boolean;
  /** While the paper is being kept: how many of its questions have been sent so far. */
  sent: number;
  /** The keeping has gone on long enough that the site says why (docs/decisions.md, "第二步的界面"). */
  slow: boolean;
  failed: boolean;
}

interface CutPaper {
  id: string;
  createdAt: number;
  questions: CutQuestion[];
}

/**
 * How many questions are sent at once when a paper is kept. One at a time, a
 * paper of 14 took 20 s on a slow connection (300 ms away, 1 Mbit/s up),
 * most of it waiting for one answer before starting the next.
 */
const SENT_AT_ONCE = 4;

/** How long keeping a paper may take before the site says why it is slow. */
const SLOW_AFTER_MS = 15_000;

/** How many rows of the list are shown before "and N more, no problems". */
const ROWS_SHOWN = 5;

/** "page 3" or "pages 3–5". */
function where(strips: readonly Strip[]): string {
  const pages = [...new Set(strips.map((strip) => strip.page))];
  const first = pages[0] as number;
  const last = pages.at(-1) as number;
  return pages.length === 1 ? copy.onePage(first) : copy.pages(first, last);
}

/**
 * The state of the cut screen for `paper`. It is safe to call before the
 * paper has loaded or while it has nothing to cut: the list is then empty.
 * `onKept` is called with the backend's description of the paper once it is kept.
 */
export function useCut(paper: CutPaper | undefined, onKept: (kept: unknown) => void): Cut {
  /** What the student said about each unsure question, by its place in the model's list. */
  const [answers, setAnswers] = useState<Record<number, "one" | "two">>({});
  /** Undefined until the student types one: the default is made from the paper's date. */
  const [typedName, setName] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(0);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!busy) {
      setSlow(false);
      return;
    }
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, [busy]);
  const [failed, setFailed] = useState(false);

  const found = paper?.questions;
  const questions = useMemo(() => {
    const joined: Standing[] = [];
    (found ?? []).forEach((question, index) => {
      const before = joined.at(-1);
      if (question.unsure && answers[index] === "one" && before) {
        before.strips = [...before.strips, ...question.strips];
        before.marks =
          before.marks === null && question.marks === null
            ? null
            : (before.marks ?? 0) + (question.marks ?? 0);
        return;
      }
      joined.push({
        ...question,
        strips: [...question.strips],
        source: index,
        asked: question.unsure && index > 0 && answers[index] === undefined,
      });
    });
    return joined;
  }, [found, answers]);

  const defaultName = paper ? copy.defaultName(dateOf(paper.createdAt)) : "";

  /** Cuts one question's picture out of the pages and sends it to its place in the paper. */
  async function send(paperId: string, question: Standing, place: number) {
    const form = new FormData();
    form.set("image", await questionImage(paperId, question.strips), "question.jpg");
    form.set("number", question.number);
    form.set("words", question.words);
    if (question.marks !== null) form.set("marks", String(question.marks));
    // The body is a form with a file, so this call does not go through the typed client.
    const response = await fetch(`/api/papers/${paperId}/questions/${place}`, { method: "PUT", body: form });
    if (!response.ok) throw new Error(`question ${place}: ${response.status}`);
    setSent((count) => count + 1);
  }

  async function keep() {
    if (!paper) return;
    setBusy(true);
    setSent(0);
    setFailed(false);
    try {
      // A few at a time: each worker takes the next question until none is left.
      let next = 0;
      const worker = async () => {
        while (next < questions.length) {
          const index = next++;
          try {
            await send(paper.id, questions[index] as Standing, index + 1);
          } catch (error) {
            // One failed: the others stop taking new questions.
            next = questions.length;
            throw error;
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(SENT_AT_ONCE, questions.length) }, worker));

      const kept = await api.papers[":id"].keep.$post({
        param: { id: paper.id },
        // A name wiped out goes back to the default: a paper always has one.
        json: { name: typedName?.trim() || defaultName, questions: questions.length },
      });
      if (!kept.ok) throw new Error(`keep: ${kept.status}`);
      onKept(await kept.json());
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }

  return {
    questions,
    asking: questions.filter((question) => question.asked).length,
    answer: (source, said) => setAnswers((current) => ({ ...current, [source]: said })),
    name: typedName ?? defaultName,
    setName,
    keep,
    busy,
    sent,
    slow,
    failed,
  };
}

/** Where the cut lines fall on one page: at the start of every question but the first. */
export function cutLinesOn(questions: readonly Standing[], page: number) {
  return questions.flatMap((question, index) => {
    const before = questions[index - 1];
    const start = question.strips[0];
    if (!before || !start || start.page !== page) return [];
    return [
      {
        key: question.source,
        /** Ruler marks from the top of the page, which are also percent of its height. */
        top: start.from,
        label: `${copy.between(before.number, question.number)}${question.asked ? " ?" : ""}`,
      },
    ];
  });
}

/** The companion's dot, what it found, and what it asks the student to check. */
export function CutHead({ cut, pages }: { cut: Cut; pages: number }) {
  return (
    <div className="cut-head">
      <span className="companion-dot cut-dot" aria-hidden="true" />
      <h1 className="cut-title">{copy.found(cut.questions.length, pages)}</h1>
      <p className="cut-text">
        {copy.check}
        {cut.asking === 1 && ` ${copy.unsureOne}`}
        {cut.asking > 1 && ` ${drafts.unsureSeveral(cut.asking)}`}
      </p>
    </div>
  );
}

/** The questions: the first few, and any further one that asks something. */
export function CutList({ cut }: { cut: Cut }) {
  const { questions } = cut;
  const shown = questions
    .map((question, index) => ({ question, index, next: questions[index + 1] }))
    .filter(({ index, next }) => index < ROWS_SHOWN || next?.asked);
  const more = questions.length - shown.length;

  return (
    <div className="cut-list">
      {shown.map(({ question, next }) => (
        <div className={next?.asked ? "cut-row cut-row-asking" : "cut-row"} key={question.source}>
          <span className="cut-row-number">{question.number}</span>
          <span className="cut-row-words">{question.words}…</span>
          <span className="cut-row-facts">
            {question.marks !== null && `${copy.marks(question.marks)} · `}
            {where(question.strips)}
          </span>
          {next?.asked && (
            <span className="cut-ask">
              {copy.ask(question.number, next.number)}{" "}
              <button type="button" onClick={() => cut.answer(next.source, "one")}>
                {copy.one}
              </button>
              <button type="button" onClick={() => cut.answer(next.source, "two")}>
                {copy.two}
              </button>
            </span>
          )}
        </div>
      ))}
      {more > 0 && <div className="cut-more">{copy.more(more)}</div>}
    </div>
  );
}

/** The paper's name and "Looks right". */
export function CutFoot({ cut }: { cut: Cut }) {
  // Once the button is pressed there is nothing left to name or to press, so
  // the foot gives its room to what is happening: how far the keeping has
  // got, and, when it has gone on for a while, the site saying why.
  if (cut.busy) {
    const total = cut.questions.length;
    return (
      <div className="cut-foot cut-foot-keeping">
        <p className="cut-keeping" role="status">
          {drafts.keeping(Math.min(cut.sent + 1, total), total)}
        </p>
        <div className="cut-bar" aria-hidden="true">
          <span style={{ width: `${(cut.sent / total) * 100}%` }} />
        </div>
        {/* The site's voice: its name over plain words (docs/design.md, "五种声音"), without a card of its own here. */}
        {cut.slow && (
          <p className="cut-note" role="status">
            <span className="cut-note-from">From {PRODUCT_NAME}</span>
            {fromOwner.keepingSlow}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="cut-foot">
      <div className="cut-name">
        <label htmlFor="paper-name">{copy.nameLabel}</label>
        <input
          id="paper-name"
          type="text"
          maxLength={80}
          value={cut.name}
          onChange={(event) => cut.setName(event.target.value)}
        />
      </div>
      {/* It waits for every "one or two?" to be answered (docs/open.md lists the board's slip here). */}
      <button
        className="button-primary"
        type="button"
        disabled={cut.asking > 0}
        onClick={() => void cut.keep()}
      >
        {copy.looksRight}
      </button>
    </div>
  );
}
