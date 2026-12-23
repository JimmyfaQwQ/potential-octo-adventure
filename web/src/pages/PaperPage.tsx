import { useCallback, useEffect, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import { api } from "../api";
import { bringQuestion, questionImage, type Strip } from "../bring/crop";
import { type SchemeView, useBringScheme } from "../bring/scheme";
import { canSendAgain, sendAgain, useSending } from "../bring/sending";
import { SiteNote } from "../components/SiteNote";
import { drafts, fromBoards } from "../copy/desk";
import { fromBoards as wholeCopy } from "../copy/paper";
import { changedFromBoards, fromBoards as practiceCopy, drafts as practiceDrafts } from "../copy/practice";
import { usePageTitle } from "../page-title";
import { CutFoot, CutHead, CutList, type CutQuestion, cutLinesOn, useCut } from "./PaperCut";
import { SchemeLine, SchemeSaid } from "./SchemeLine";
import "./PaperPage.css";
import "./WholePaper.css";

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
  kept: {
    id: string;
    position: number;
    number: string | null;
    words: string | null;
    marks: number | null;
    /** Where the question stands, for its row. */
    state: "done" | "skipped" | null;
    /** From when until when it is worth a fresh try, after its mark scheme was read. */
    back: { from: number; until: number } | null;
  }[];
  /** How the mark scheme brought for a kept paper stands, or null when none was. */
  scheme: SchemeView | null;
  /** What the student chose to do with the kept paper, or null while they have not said (board: WholeKeep). */
  way: "through" | "steps" | "mock" | null;
  /** Being worked straight through: the place of the question that was open last. */
  sitting: { place: number } | null;
  /** When the student said they were done with a paper worked straight through. */
  doneAt: number | null;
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
 * From the first page arriving to "Looks right" the screen has two columns
 * that keep their place, and the page itself does not scroll
 * (docs/decisions.md, "第二步的界面"). On the left are the pages, small,
 * scrolling inside their column; a page appears there as it arrives (board:
 * TestBackUpload). On the right is what is happening to them:
 *
 * - some did not arrive: the card from the board UploadFail, which lists
 *   every page and offers to send the missing ones again or to carry on;
 * - they are being read: the companion's dot and one line;
 * - one question found: it is put on the desk and opened at once, as a
 *   single photo would be;
 * - none found: the card from the board CantRead;
 * - the reading did not finish: the site says so and offers another try;
 * - several found: the cut screen (PaperCut), whose list scrolls inside the
 *   column, over the paper's name and "Looks right" at the bottom.
 *
 * A kept paper is something else: the list of its questions in the paper's
 * order (board: WholePickThin, its list), an ordinary page that scrolls.
 * Beside its name is where its mark scheme is brought from, and where the
 * student sees how that stands (./SchemeLine.tsx); no board draws this.
 *
 * Before the list, a kept paper asks once what to do with it (board:
 * WholeKeep). A bit at a time is the list. Straight through, the paper is
 * its questions one after another with the companion quiet
 * (./QuestionPage.tsx): this page then leads to the question that was open
 * last, and once the student is done, its list has the way to the
 * companion's review of the whole paper (./PaperReview.tsx). Saved for a
 * mock, the paper is one card that asks before it opens (board: MockSaved);
 * opening it is starting it straight through.
 */
export function PaperPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const sending = useSending(id);
  const [paper, setPaper] = useState<Paper>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [openFailed, setOpenFailed] = useState(false);
  const cut = useCut(paper?.status === "cut" ? paper : undefined, (kept) => setPaper(kept as Paper));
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

  const bring = useBringScheme({ paperId: id ?? "" }, paper?.scheme, load);

  // Once on arrival, and again each time a page lands or the sending stops.
  const landed = sending?.arrived.length ?? 0;
  // Under way: pages are being got ready, or one is going out.
  const going = sending ? sending.preparing || sending.current !== null : false;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `landed` and `going` are what say the paper has changed
  useEffect(() => {
    void load();
  }, [load, landed, going]);

  // While pages arrive, the newest is scrolled into view in the pages' column.
  const sheets = useRef<HTMLDivElement>(null);
  const shown = paper?.pages.length ?? 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `shown` is what says a page was added
  useEffect(() => {
    const column = sheets.current;
    if (!column) return;
    // Once they are all in, the column goes back to the first page.
    column.scrollTo(going ? { top: column.scrollHeight, left: column.scrollWidth } : { top: 0, left: 0 });
  }, [shown, going]);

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

  const back = (
    <header className="paper-header">
      <Link className="paper-back" to="/desk">
        {fromBoards.question.back}
      </Link>
    </header>
  );

  /** What to do with the kept paper (board: WholeKeep). */
  async function choose(way: "through" | "steps" | "mock") {
    if (!id) return;
    setBusy(true);
    try {
      const response = await api.papers[":id"].way.$post({ param: { id }, json: { way } });
      if (response.ok) setPaper((await response.json()) as Paper);
      else await load();
    } catch {
      setLoadFailed(true);
    } finally {
      setBusy(false);
    }
  }

  // Worked straight through and not done: back to the question that was open last.
  if (paper?.status === "kept" && paper.sitting) {
    const place = paper.sitting.place;
    const at = paper.kept.find((question) => question.position === place) ?? paper.kept[0];
    if (at) return <Navigate to={`/questions/${at.id}`} replace />;
  }

  if (paper?.status === "kept" && paper.way === null) {
    const { keep } = wholeCopy;
    return (
      <div className="paper-page">
        {back}
        <main className="paper-main whole-keep-main">
          <section className="whole-keep" aria-labelledby="whole-keep-title">
            <div>
              <div className="whole-keep-paper">{keep.paper(paper.name ?? "", paper.kept.length)}</div>
              <span className="companion-dot whole-keep-dot" aria-hidden="true" />
              <h1 className="whole-keep-title" id="whole-keep-title">
                {keep.title}
              </h1>
            </div>
            {(["through", "steps", "mock"] as const).map((way) => (
              <button
                className="whole-keep-way"
                type="button"
                disabled={busy}
                onClick={() => void choose(way)}
                key={way}
              >
                <span className="whole-keep-way-title">{keep[way].title}</span>
                <span className="whole-keep-way-text">{keep[way].text}</span>
              </button>
            ))}
          </section>
        </main>
      </div>
    );
  }

  if (paper?.status === "kept" && paper.way === "mock") {
    const { mock } = wholeCopy;
    return (
      <div className="paper-page">
        {back}
        <main className="paper-main mock-saved-main">
          <section className="mock-saved" aria-labelledby="mock-saved-title">
            <div>
              <div className="whole-keep-paper">{mock.saved}</div>
              <h1 className="mock-saved-title" id="mock-saved-title">
                {paper.name}
              </h1>
            </div>
            <p className="mock-saved-text">{mock.hidden}</p>
            <div className="mock-saved-actions">
              <button
                className="mock-saved-open"
                type="button"
                disabled={busy}
                onClick={() => void choose("through")}
              >
                {mock.open}
              </button>
              <Link className="mock-saved-keep" to="/desk">
                {mock.keep}
              </Link>
            </div>
          </section>
        </main>
      </div>
    );
  }

  if (paper?.status === "kept") {
    return (
      <div className="paper-page">
        {back}
        <main className="paper-main">
          <section className="paper-kept" aria-labelledby="paper-name-title">
            <div className="paper-kept-head">
              <h1 className="paper-kept-title" id="paper-name-title">
                {paper.name}
              </h1>
              <div className="paper-kept-scheme">
                <SchemeLine bring={bring} />
                {bring.picker}
              </div>
              <SchemeSaid bring={bring} notFound={practiceDrafts.schemeNotFoundPaper} />
            </div>
            {/* The companion's page about the whole paper, once the student has worked it straight through. */}
            {paper.doneAt !== null && (
              <Link className="paper-review-link" to={`/papers/${paper.id}/review`}>
                <span className="companion-dot paper-review-dot" aria-hidden="true" />
                {wholeCopy.review.title}
              </Link>
            )}
            <div className="paper-kept-list">
              {paper.kept.map((question) => {
                // A question of a paper comes back in the paper's list, which is where it sits: its row opens a clean page.
                const now = Date.now();
                const isBack =
                  question.back !== null && question.back.from <= now && now < question.back.until;
                return (
                  <Link
                    className="paper-kept-row"
                    to={isBack ? `/questions/${question.id}?again` : `/questions/${question.id}`}
                    key={question.id}
                  >
                    <span className="paper-kept-number">{question.number}</span>
                    <span className="paper-kept-words">{question.words}…</span>
                    {/* The paper's list is where its questions sit, so it says what the desk says of a question brought alone. */}
                    {question.state && (
                      <span className="paper-kept-state">
                        {isBack
                          ? fromBoards.desk.freshTryShort
                          : question.state === "done"
                            ? drafts.questionDone
                            : fromBoards.desk.skipped}
                      </span>
                    )}
                    {question.marks !== null && (
                      <span className="paper-kept-marks">{fromBoards.cut.marks(question.marks)}</span>
                    )}
                  </Link>
                );
              })}
            </div>
          </section>
        </main>
      </div>
    );
  }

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
    <div className="paper-page paper-fixed">
      {back}
      <div className="paper-body">
        <section className="paper-pages" aria-labelledby="pages-title">
          <div className="paper-pages-head">
            <h2 className="paper-pages-title" id="pages-title">
              {/* "Pages so far" while they arrive; how many there are once the set is settled. */}
              {!paper || paper.status === "arriving"
                ? copy.pagesSoFar
                : drafts.pagesCount(paper.pages.length)}
            </h2>
          </div>
          {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region has to take the focus to be scrolled with the keys */}
          <div className="paper-sheets" tabIndex={0} ref={sheets}>
            {paper?.pages.map((page) => (
              <figure className="paper-sheet" key={page.number}>
                <div className="paper-sheet-frame">
                  <img
                    src={`/api/papers/${paper.id}/pages/${page.number}/image`}
                    alt={drafts.pageAlt(page.number)}
                    width={page.width}
                    height={page.height}
                    loading="lazy"
                  />
                  {cutting &&
                    cutLinesOn(cut.questions, page.number).map((line) => (
                      <span className="cut-line" style={{ top: `${line.top}%` }} key={line.key}>
                        <span className="cut-line-label">{line.label}</span>
                      </span>
                    ))}
                </div>
                <figcaption aria-hidden="true">{fromBoards.cut.pageLabel(page.number)}</figcaption>
              </figure>
            ))}
            {going && <div className="paper-sheet-coming" aria-hidden="true" />}
          </div>
        </section>

        <main className="paper-side">
          {/*
            What does not scroll away. One place says what is happening to the
            pages, in turn: they are being got ready (drawn, and turned the
            right way up), sent, read, and what was found.
          */}
          {going && sending && (
            <p className="paper-sending" role="status">
              {sending.current === null
                ? drafts.preparingPages
                : drafts.sending(sending.current, sending.total)}
            </p>
          )}
          {cutting && paper && <CutHead cut={cut} pages={paper.pages.length} />}
          {/* Reading, and the moment after one question was found while it is put on the desk. */}
          {(reading || (only && !openFailed)) && (
            <p className="paper-reading" role="status">
              <span className="companion-dot paper-reading-dot" aria-hidden="true" />
              {drafts.readingPages}
            </p>
          )}

          {/* With a list in it, it scrolls, and has to take the focus to be scrolled with the keys. */}
          <div className="paper-side-scroll" tabIndex={cutting ? 0 : undefined}>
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

            {cutting && <CutList cut={cut} />}
            {cutting && cut.failed && <SiteNote>{drafts.keepFailed}</SiteNote>}
          </div>

          {cutting && <CutFoot cut={cut} />}
        </main>
      </div>
    </div>
  );
}
