import { useMemo, useState } from "react";
import { api } from "../api";
import { questionImage, type Strip } from "../bring/crop";
import { SiteNote } from "../components/SiteNote";
import { drafts, fromBoards } from "../copy/desk";
import { dateOf } from "./Desk";

const copy = fromBoards.cut;

export interface CutQuestion {
  number: string;
  words: string;
  marks: number | null;
  strips: Strip[];
  /** The model could not tell whether this and the one before it are one question or two. */
  unsure: boolean;
}

interface Props {
  paper: {
    id: string;
    createdAt: number;
    pages: { number: number; width: number; height: number }[];
    questions: CutQuestion[];
  };
  /** Called with the backend's description of the paper once it is kept. */
  onKept: (kept: unknown) => void;
}

/** A question as it stands on this screen, after the student's answers. */
interface Standing extends CutQuestion {
  /** Its place in the model's list, to record an answer against and to tell rows apart. */
  source: number;
  /** True while the student has not yet said whether it is one with the question before it. */
  asked: boolean;
}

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
 * Board: WholeSplit ("Whole paper 1: where it was cut").
 *
 * The pages are shown small with a dashed line where one question ends and
 * the next begins, beside the list of questions. Where the model was unsure
 * whether two blocks are one question or two, the student says which; that
 * is the only thing asked (docs/spec.md, "只问拿不准的那一处"). "Looks right"
 * cuts each question's picture out of the pages, sends them, and keeps the
 * paper under its name.
 *
 * Left out, with step two: the navigation in the board's header, and the
 * four ways of using a paper that the board's button leads to
 * (docs/decisions.md, "推进").
 */
export function PaperCut({ paper, onKept }: Props) {
  /** What the student said about each unsure question, by its place in the model's list. */
  const [answers, setAnswers] = useState<Record<number, "one" | "two">>({});
  const [name, setName] = useState(() => copy.defaultName(dateOf(paper.createdAt)));
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  // The questions as they stand: two blocks the student called one are joined.
  const questions = useMemo(() => {
    const joined: Standing[] = [];
    paper.questions.forEach((question, index) => {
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
  }, [paper.questions, answers]);

  const asking = questions.filter((question) => question.asked).length;

  async function keep() {
    setBusy(true);
    setFailed(false);
    try {
      for (const [index, question] of questions.entries()) {
        const form = new FormData();
        form.set("image", await questionImage(paper.id, question.strips), "question.jpg");
        form.set("number", question.number);
        form.set("words", question.words);
        if (question.marks !== null) form.set("marks", String(question.marks));
        // The body is a form with a file, so this call does not go through the typed client.
        const sent = await fetch(`/api/papers/${paper.id}/questions/${index + 1}`, {
          method: "PUT",
          body: form,
        });
        if (!sent.ok) throw new Error(`question ${index + 1}: ${sent.status}`);
      }
      const kept = await api.papers[":id"].keep.$post({
        param: { id: paper.id },
        // A name wiped out goes back to the default: a paper always has one.
        json: {
          name: name.trim() || copy.defaultName(dateOf(paper.createdAt)),
          questions: questions.length,
        },
      });
      if (!kept.ok) throw new Error(`keep: ${kept.status}`);
      onKept(await kept.json());
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }

  // The rows to show: the first few, and any further one that asks something.
  const shown = questions
    .map((question, index) => ({ question, index, next: questions[index + 1] }))
    .filter(({ index, next }) => index < ROWS_SHOWN || next?.asked);
  const more = questions.length - shown.length;

  return (
    <>
      <div className="cut-head">
        <span className="companion-dot cut-dot" aria-hidden="true" />
        <h1 className="cut-title">{copy.found(questions.length, paper.pages.length)}</h1>
        <p className="cut-text">
          {copy.check}
          {asking === 1 && ` ${copy.unsureOne}`}
          {asking > 1 && ` ${drafts.unsureSeveral(asking)}`}
        </p>
      </div>

      <div className="cut-body">
        <div className="cut-pages">
          {paper.pages.map((page) => (
            <figure className="cut-page" key={page.number}>
              <div className="cut-sheet">
                <img
                  src={`/api/papers/${paper.id}/pages/${page.number}/image`}
                  alt={drafts.pageAlt(page.number)}
                  width={page.width}
                  height={page.height}
                  loading="lazy"
                />
                {questions.map((question, index) => {
                  const before = questions[index - 1];
                  const start = question.strips[0];
                  if (!before || !start || start.page !== page.number) return null;
                  return (
                    <span className="cut-line" style={{ top: `${start.from}%` }} key={question.source}>
                      <span className="cut-line-label">
                        {copy.between(before.number, question.number)}
                        {question.asked && " ?"}
                      </span>
                    </span>
                  );
                })}
              </div>
              <figcaption>{copy.pageLabel(page.number)}</figcaption>
            </figure>
          ))}
        </div>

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
                  <button
                    type="button"
                    onClick={() => setAnswers((current) => ({ ...current, [next.source]: "one" }))}
                  >
                    {copy.one}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAnswers((current) => ({ ...current, [next.source]: "two" }))}
                  >
                    {copy.two}
                  </button>
                </span>
              )}
            </div>
          ))}
          {more > 0 && <div className="cut-more">{copy.more(more)}</div>}
        </div>
      </div>

      {failed && <SiteNote>{drafts.keepFailed}</SiteNote>}

      <div className="cut-foot">
        <div className="cut-name">
          <label htmlFor="paper-name">{copy.nameLabel}</label>
          <input
            id="paper-name"
            type="text"
            maxLength={80}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        {/* It waits for every "one or two?" to be answered (docs/open.md lists the board's slip here). */}
        <button
          className="button-primary"
          type="button"
          disabled={busy || asking > 0}
          aria-busy={busy}
          onClick={() => void keep()}
        >
          {copy.looksRight}
        </button>
      </div>
    </>
  );
}
