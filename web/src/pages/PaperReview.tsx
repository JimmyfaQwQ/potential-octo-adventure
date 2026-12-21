import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import type { Review } from "worker/src/app/review";
import { api } from "../api";
import { SiteNote } from "../components/SiteNote";
import { TopBar } from "../components/TopBar";
import { drafts as deskDrafts } from "../copy/desk";
import { drafts as learnDrafts } from "../copy/learn";
import { changedFromBoards, drafts, fromBoards } from "../copy/paper";
import { startExploring } from "../learn";
import { usePageTitle } from "../page-title";
import { lookAtSaved } from "./saved-look";
import "./WholePaper.css";

const copy = fromBoards.review;

interface Kept {
  id: string;
  position: number;
  number: string | null;
  written: boolean;
  looked: boolean;
  try: number;
}

interface Paper {
  id: string;
  name: string | null;
  status: string;
  doneAt: number | null;
  kept: Kept[];
  review: Review | null;
  /** The student answered "Not now" to the offer to explore an idea. */
  helpPutAway: boolean;
}

/** How far the companion has got with a paper it is looking at. */
type Progress =
  /** Looking at the questions one after another: the `at`-th of `total`. */
  | { is: "reading"; at: number; total: number }
  /** Writing about the whole paper from what it said. */
  | { is: "writing" };

type Outcome =
  | { is: "reviewed"; paper: Paper; ceiling: boolean }
  /** The student is not done with the paper, or it is not there: nothing to show here. */
  | { is: "away" }
  | { is: "nothing" }
  | { is: "failed" };

interface Run {
  outcome: Promise<Outcome>;
  progress: Progress | null;
  watchers: Set<(progress: Progress) => void>;
}

/**
 * The papers this tab is getting a review for. Kept outside the component:
 * a look at every question takes a minute or two and costs a look each, so
 * the page being drawn twice (React does that in development) or opened
 * again must find the work under way and not start it once more.
 */
const runs = new Map<string, Run>();

/**
 * Gets a paper's review: fetches the paper; has the companion look at each
 * question that has working it has not replied to (./saved-look.ts), one
 * after another, so that each look has the companion's list as the look
 * before it left it; then asks for the review, which the backend writes
 * from the replies and keeps (worker/src/app/papers.ts).
 */
function reviewOf(id: string): Run {
  const running = runs.get(id);
  if (running) return running;
  const run: Run = {
    outcome: Promise.resolve({ is: "failed" } as Outcome),
    progress: null,
    watchers: new Set(),
  };
  const say = (progress: Progress) => {
    run.progress = progress;
    for (const watcher of run.watchers) watcher(progress);
  };
  run.outcome = (async (): Promise<Outcome> => {
    const asked = await api.papers[":id"].$get({ param: { id } });
    if (asked.status === 404) return { is: "away" };
    if (!asked.ok) return { is: "failed" };
    const paper = (await asked.json()) as Paper;
    if (paper.status !== "kept" || paper.doneAt === null) return { is: "away" };
    if (paper.review) return { is: "reviewed", paper, ceiling: false };

    const toRead = paper.kept.filter((question) => question.written && !question.looked);
    let ceiling = false;
    for (const [index, question] of toRead.entries()) {
      say({ is: "reading", at: index + 1, total: toRead.length });
      const looked = await lookAtSaved(question.id, question.try, new AbortController().signal);
      if (looked === "ceiling") {
        ceiling = true;
        break;
      }
    }
    say({ is: "writing" });
    const written = await api.papers[":id"].review.$post({ param: { id } });
    if (written.status === 409) return { is: "nothing" };
    if (!written.ok) return { is: "failed" };
    return { is: "reviewed", paper: (await written.json()) as Paper, ceiling };
  })()
    .catch((): Outcome => ({ is: "failed" }))
    .finally(() => {
      // Asked for again, it starts from what is kept by then.
      runs.delete(id);
    });
  runs.set(id, run);
  return run;
}

/**
 * Board: WholeReview. The page a student lands on after "I'm done" on a
 * paper worked straight through (docs/milestones.md, step nine).
 *
 * First the companion reads: the page says which question it is on, the way
 * the paper's own page says that pages are being read. Then the review: one
 * sentence about the whole paper, the questions most worth going back to,
 * each a link to the question with the companion's reply open on it, and
 * one line on each of the others, folded away.
 *
 * When an idea is what went wrong and the companion named the topic it
 * belongs to, its sentence ends with "Want me to help?": "Yes, help me"
 * starts an exploration of that topic, "Not now" puts the offer away for
 * this review (docs/milestones.md, step eleven).
 *
 * Left out because their features are not built: "See the mark scheme next
 * to my working" (the page that lays the two side by side shows one
 * question whose try has ended) and "Count my own marks".
 */
export function PaperReview() {
  const { id = "" } = useParams();
  const [progress, setProgress] = useState<Progress | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  /** Goes up on "Try again". */
  const [attempt, setAttempt] = useState(0);
  const paper = outcome?.is === "reviewed" ? outcome.paper : null;
  const navigate = useNavigate();
  /** "Not now" has been pressed on this page. */
  const [putAway, setPutAway] = useState(false);
  /** "Yes, help me" has been pressed and the companion is writing the first question. */
  const [helping, setHelping] = useState(false);
  /** Said by the site when the exploration could not start. */
  const [helpNote, setHelpNote] = useState<string>();
  usePageTitle(paper?.name ? drafts.reviewTitle(paper.name) : undefined);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` is how "Try again" asks once more
  useEffect(() => {
    let current = true;
    const run = reviewOf(id);
    setOutcome(null);
    setProgress(run.progress);
    const watch = (now: Progress) => current && setProgress(now);
    run.watchers.add(watch);
    void run.outcome.then((result) => current && setOutcome(result));
    return () => {
      current = false;
      run.watchers.delete(watch);
    };
  }, [id, attempt]);

  if (outcome?.is === "away") return <Navigate to={`/papers/${id}`} replace />;

  const review = paper?.review ?? null;
  /** The topic the companion offers to explore, while the offer stands. */
  const helpTopic =
    review?.whole.kind === "closer" && !paper?.helpPutAway && !putAway ? (review.whole.topic ?? null) : null;

  async function help() {
    if (!helpTopic || helping) return;
    setHelping(true);
    setHelpNote(undefined);
    const begun = await startExploring(helpTopic);
    if (begun.is === "started") {
      navigate(`/learn/explore/${begun.exploration.id}`, { state: begun.exploration });
      return;
    }
    setHelping(false);
    setHelpNote(begun.is === "enough" ? learnDrafts.enoughToday : learnDrafts.startFailed);
  }

  function notNow() {
    setPutAway(true);
    // If the backend did not hear, the offer is simply made again next time.
    api.papers[":id"].review["not-now"].$post({ param: { id } }).catch(() => undefined);
  }
  const question = (place: number) => paper?.kept.find((each) => each.position === place);
  const numberOf = (place: number) => question(place)?.number || drafts.place(place);

  return (
    <div className="review-page">
      <TopBar current="practice" />
      <main className="review-main">
        {outcome === null && (
          <p className="review-reading" role="status">
            <span className="companion-dot review-reading-dot" aria-hidden="true" />
            {progress?.is === "reading" ? drafts.reading(progress.at, progress.total) : drafts.writing}
          </p>
        )}

        {outcome?.is === "failed" && (
          <SiteNote
            action={
              <button className="button-quiet" type="button" onClick={() => setAttempt((value) => value + 1)}>
                {deskDrafts.tryAgain}
              </button>
            }
          >
            {drafts.failed}
          </SiteNote>
        )}

        {outcome?.is === "nothing" && (
          <SiteNote
            action={
              <Link className="button-quiet" to={`/papers/${id}`}>
                {drafts.backToPaper}
              </Link>
            }
          >
            {drafts.nothingWritten}
          </SiteNote>
        )}

        {outcome?.is === "reviewed" && outcome.ceiling && <SiteNote>{drafts.ceiling}</SiteNote>}

        {review && (
          <>
            <section className="review-whole" aria-labelledby="review-title">
              <div className="review-whole-head">
                <span className="companion-dot review-whole-dot" aria-hidden="true" />
                <h1 className="review-whole-title" id="review-title">
                  {copy.title}
                </h1>
              </div>
              {helpTopic && review.whole.kind === "closer" ? (
                <div className="review-help">
                  <p className="review-whole-said">{copy.closerHelp(review.whole.text)}</p>
                  <button
                    className="review-help-yes"
                    type="button"
                    aria-busy={helping}
                    disabled={helping}
                    onClick={() => void help()}
                  >
                    {copy.helpYes}
                  </button>
                  <button className="review-help-no" type="button" disabled={helping} onClick={notNow}>
                    {copy.helpNotNow}
                  </button>
                </div>
              ) : (
                <p className="review-whole-said">
                  {review.whole.kind === "good"
                    ? copy.good
                    : review.whole.kind === "mostly"
                      ? copy.mostly(review.whole.text)
                      : changedFromBoards.closer(review.whole.text)}
                </p>
              )}
              {helpNote && <SiteNote>{helpNote}</SiteNote>}
            </section>

            {review.look.length > 0 && (
              <section className="review-look" aria-labelledby="review-look-title">
                <h2 className="review-look-title" id="review-look-title">
                  {review.look.length >= 3
                    ? copy.onlyThree
                    : review.look.length === 2
                      ? drafts.onlyTwo
                      : drafts.onlyOne}
                </h2>
                {review.look.map((each) => {
                  const to = question(each.place);
                  return (
                    <Link
                      className="review-look-row"
                      to={to ? `/questions/${to.id}?said` : `/papers/${id}`}
                      key={each.place}
                    >
                      <span className="review-look-number">{numberOf(each.place)}</span>
                      <span className="review-look-said">{each.text}</span>
                      <span className="review-look-kind">{each.kind}</span>
                    </Link>
                  );
                })}
              </section>
            )}

            {review.rest.length > 0 && (
              <details className="review-rest">
                <summary>
                  {review.look.length > 0
                    ? copy.others(review.rest.reduce((count, each) => count + each.places.length, 0))
                    : drafts.everyQuestion}
                </summary>
                <ul>
                  {review.rest.map((each) => (
                    <li key={each.places.join()}>
                      {each.places.map(numberOf).join(", ")}: {each.text}
                    </li>
                  ))}
                </ul>
              </details>
            )}

            <div className="review-actions">
              <Link className="review-enough" to="/desk">
                {copy.enough}
              </Link>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
