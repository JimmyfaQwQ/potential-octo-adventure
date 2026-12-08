import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api } from "../api";
import { bringQuestion, questionImage, type Strip } from "../bring/crop";
import { canSendAgain, sendAgain, useSending } from "../bring/sending";
import { SiteNote } from "../components/SiteNote";
import { drafts, fromBoards } from "../copy/desk";
import { changedFromBoards, fromBoards as practiceCopy } from "../copy/practice";
import { usePageTitle } from "../page-title";
import { type CutQuestion, PaperCut } from "./PaperCut";
import "./PaperPage.css";

const copy = fromBoards.paper;

interface Paper {
  id: string;
  pageCount: number;
  createdAt: number;
  /** See worker/migrations/0004 to 0006 for what each means. */
  status: "arriving" | "arrived" | "reading" | "cut" | "none" | "unread" | "kept";
  name: string | null;
  pages: { number: number; width: number; height: number }[];
  /** What the model found, while the student is checking it. */
  questions: CutQuestion[];
  /** The paper's questions once it is kept, in its order. */
  kept: { id: string; position: number; number: string | null; words: string | null; marks: number | null }[];
}

/** How often the page asks how the reading is going. A paper takes 13 to 26 seconds to read. */
const ASK_EVERY_MS = 1500;

/**
 * Papers this tab is already turning into questions. It is kept outside the
 * component because React runs an effect twice in development, and a ref
 * would not stop the second run from bringing the same question again.
 */
const opening = new Set<string>();

/**
 * The pages a student brought in one go (docs/milestones.md, step two).
 *
 * While the pages go out, each appears under "Pages so far" as it arrives
 * (board: TestBackUpload). When some did not arrive, the card from the board
 * UploadFail lists every page and offers to send the missing ones again or
 * to carry on without them.
 *
 * Once the pages are settled the backend reads them, and this page waits:
 * - one question found: it is put on the desk and opened at once, as a
 *   single photo would be;
 * - none found: the card from the board CantRead;
 * - the reading did not finish: the site says so and offers another try.
 *
 * - several found: the cut screen (PaperCut), where the student checks the
 *   cuts and keeps the paper.
 *
 * A kept paper is the list of its questions in the paper's order (board:
 * WholePickThin, its list); each opens the question page.
 */
export function PaperPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const sending = useSending(id);
  const [paper, setPaper] = useState<Paper>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [openFailed, setOpenFailed] = useState(false);
  usePageTitle(paper?.name ?? drafts.paperPageTitle);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const response = await api.papers[":id"].$get({ param: { id } });
      if (!response.ok) throw new Error(`paper: ${response.status}`);
      setPaper(await response.json());
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
  }, [id]);

  // Once on arrival, and again each time a page lands or the sending stops.
  const landed = sending?.arrived.length ?? 0;
  const going = sending ? sending.current !== null : false;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `landed` and `going` are what say the paper has changed
  useEffect(() => {
    void load();
  }, [load, landed, going]);

  // While the pages are being read, ask again every so often.
  const reading = paper?.status === "arrived" || paper?.status === "reading";
  useEffect(() => {
    if (!reading) return;
    const timer = setInterval(() => void load(), ASK_EVERY_MS);
    return () => clearInterval(timer);
  }, [reading, load]);

  /**
   * Puts each of `questions` on the desk as a question of its own and lets
   * the paper go. With one question the student lands on it; with more, on
   * the desk.
   */
  const open = useCallback(
    async (paperId: string, questions: Strip[][]) => {
      if (opening.has(paperId)) return;
      opening.add(paperId);
      setBusy(true);
      setOpenFailed(false);
      try {
        const ids: string[] = [];
        for (const strips of questions) ids.push(await bringQuestion(await questionImage(paperId, strips)));
        // The questions hold their own pictures now; the pages are no longer needed.
        await api.papers[":id"].$delete({ param: { id: paperId } });
        navigate(ids.length === 1 ? `/questions/${ids[0]}` : "/desk", { replace: true });
      } catch {
        opening.delete(paperId);
        setOpenFailed(true);
        setBusy(false);
      }
    },
    [navigate],
  );

  // One question found: it opens straight away (docs/milestones.md, "只有一道题时直接打开").
  const only = paper?.status === "cut" && paper.questions.length === 1 ? paper.questions[0] : undefined;
  useEffect(() => {
    if (paper && only) void open(paper.id, [only.strips]);
  }, [paper, only, open]);

  async function post(path: "carry-on" | "read") {
    if (!id) return;
    setBusy(true);
    try {
      const response = await api.papers[":id"][path].$post({ param: { id } });
      if (response.ok) setPaper(await response.json());
      else await load();
    } catch {
      setLoadFailed(true);
    } finally {
      setBusy(false);
    }
  }

  async function takeAgain() {
    if (!id) return;
    setBusy(true);
    try {
      await api.papers[":id"].$delete({ param: { id } });
    } finally {
      navigate("/desk");
    }
  }

  /** As it is: every page, whole, is a question. */
  const wholePages = (pages: Paper["pages"]): Strip[][] =>
    pages.map((page) => [{ page: page.number, from: 0, to: 100 }]);

  const total = paper?.pageCount ?? sending?.total ?? 0;
  // What the backend listed, and what this tab has seen arrive since: the
  // list is a moment behind the sending, and a page must not be called
  // missing in between.
  const here = new Set([...(paper?.pages.map((page) => page.number) ?? []), ...(sending?.arrived ?? [])]);
  const missing = Array.from({ length: total }, (_, index) => index + 1).filter(
    (number) => !here.has(number),
  );
  // Some pages are missing and nothing is on its way: say so, as the board does.
  const stalled = paper?.status === "arriving" && !going && missing.length > 0;
  const cutting = paper?.status === "cut" && paper.questions.length > 1;

  return (
    <div className="paper">
      <header className="paper-header">
        <Link className="paper-back" to="/desk">
          {fromBoards.question.back}
        </Link>
      </header>
      <main className="paper-main">
        {loadFailed && (
          <SiteNote
            action={
              <button className="button-quiet" type="button" onClick={() => void load()}>
                {drafts.tryAgain}
              </button>
            }
          >
            {drafts.paperFailed}
          </SiteNote>
        )}

        {stalled && id && (
          <section className="paper-missing" aria-labelledby="missing-title">
            <h1 className="paper-missing-title" id="missing-title">
              {copy.missingTitle(missing.length, total)}
            </h1>
            <div>
              {Array.from({ length: total }, (_, index) => index + 1).map((number) => (
                <div className="paper-missing-row" key={number}>
                  <span>{copy.page(number)}</span>
                  <span className={here.has(number) ? "paper-arrived" : "paper-not-arrived"}>
                    {here.has(number) ? copy.arrived : copy.missing}
                  </span>
                </div>
              ))}
            </div>
            <div className="paper-missing-actions">
              {canSendAgain(id) && (
                <button className="button-primary" type="button" onClick={() => sendAgain(id)}>
                  {copy.sendAgain}
                </button>
              )}
              {here.size > 0 && (
                <button
                  className="link-quiet"
                  type="button"
                  disabled={busy}
                  onClick={() => void post("carry-on")}
                >
                  {copy.carryOn}
                </button>
              )}
            </div>
          </section>
        )}

        {/* Reading, and the moment after one question was found while it is put on the desk. */}
        {(reading || (only && !openFailed)) && (
          <p className="paper-reading" role="status">
            <span className="companion-dot paper-reading-dot" aria-hidden="true" />
            {drafts.readingPages}
          </p>
        )}

        {paper?.status === "unread" && (
          <SiteNote
            action={
              <button
                className="button-quiet"
                type="button"
                disabled={busy}
                onClick={() => void post("read")}
              >
                {practiceCopy.readFail.tryAgain}
              </button>
            }
          >
            {changedFromBoards.readFail}
          </SiteNote>
        )}

        {openFailed && paper && (
          <SiteNote
            action={
              <button
                className="button-quiet"
                type="button"
                disabled={busy}
                onClick={() => void open(paper.id, only ? [only.strips] : wholePages(paper.pages))}
              >
                {drafts.tryAgain}
              </button>
            }
          >
            {drafts.openFailed}
          </SiteNote>
        )}

        {paper?.status === "none" && (
          <section className="paper-cant-read" aria-label="Companion">
            <div className="paper-cant-read-line">
              <span className="companion-dot paper-cant-read-dot" aria-hidden="true" />
              <p>{paper.pages.length === 1 ? fromBoards.cantRead.notFound : drafts.cantReadPages}</p>
            </div>
            <p>{fromBoards.cantRead.asItIs}</p>
            <div className="paper-cant-read-actions">
              <button
                className="paper-cant-read-again"
                type="button"
                disabled={busy}
                onClick={() => void takeAgain()}
              >
                {fromBoards.cantRead.again}
              </button>
              <button
                className="paper-cant-read-open"
                type="button"
                disabled={busy}
                onClick={() => void open(paper.id, wholePages(paper.pages))}
              >
                {fromBoards.cantRead.open}
              </button>
            </div>
          </section>
        )}

        {paper && cutting && <PaperCut paper={paper} onKept={(kept) => setPaper(kept as Paper)} />}

        {paper?.status === "kept" && (
          <section className="paper-kept" aria-labelledby="paper-name-title">
            <h1 className="paper-kept-title" id="paper-name-title">
              {paper.name}
            </h1>
            <div className="paper-kept-list">
              {paper.kept.map((question) => (
                <Link className="paper-kept-row" to={`/questions/${question.id}`} key={question.id}>
                  <span className="paper-kept-number">{question.number}</span>
                  <span className="paper-kept-words">{question.words}…</span>
                  {question.marks !== null && (
                    <span className="paper-kept-marks">{fromBoards.cut.marks(question.marks)}</span>
                  )}
                </Link>
              ))}
            </div>
          </section>
        )}

        {paper && !cutting && paper.status !== "kept" && (
          <section className="paper-pages" aria-labelledby="pages-so-far">
            <h2 className="paper-pages-title" id="pages-so-far">
              {copy.pagesSoFar}
            </h2>
            {/* Said aloud as each page goes out; seen as one quiet line. */}
            <p className="paper-sending" role="status">
              {sending && sending.current !== null ? drafts.sending(sending.current, sending.total) : ""}
            </p>
            <div className="paper-sheets">
              {paper.pages.map((page) => (
                <figure className="paper-sheet" key={page.number}>
                  <img
                    src={`/api/papers/${paper.id}/pages/${page.number}/image`}
                    alt={drafts.pageAlt(page.number)}
                    width={page.width}
                    height={page.height}
                    loading="lazy"
                  />
                  <figcaption aria-hidden="true">{page.number}</figcaption>
                </figure>
              ))}
              {going && <div className="paper-sheet-coming" aria-hidden="true" />}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
