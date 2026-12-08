import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { api } from "../api";
import { canSendAgain, sendAgain, useSending } from "../bring/sending";
import { SiteNote } from "../components/SiteNote";
import { drafts, fromBoards } from "../copy/desk";
import { usePageTitle } from "../page-title";
import "./PaperPage.css";

const copy = fromBoards.paper;

interface Paper {
  id: string;
  pageCount: number;
  status: "arriving" | "arrived";
  pages: { number: number; width: number; height: number }[];
}

/**
 * The pages a student brought in one go (docs/milestones.md, step two).
 *
 * While the pages go out, each appears under "Pages so far" as it arrives
 * (board: TestBackUpload). When some did not arrive, the card from the board
 * UploadFail lists every page and offers to send the missing ones again or
 * to carry on without them.
 *
 * Reading the pages and cutting them into questions comes next and is not
 * here yet.
 */
export function PaperPage() {
  const { id } = useParams();
  const sending = useSending(id);
  const [paper, setPaper] = useState<Paper>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  usePageTitle(drafts.paperPageTitle);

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

  async function carryOn() {
    if (!id) return;
    setBusy(true);
    try {
      const response = await api.papers[":id"]["carry-on"].$post({ param: { id } });
      if (response.ok) setPaper(await response.json());
      else await load();
    } catch {
      setLoadFailed(true);
    } finally {
      setBusy(false);
    }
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
                <button className="link-quiet" type="button" disabled={busy} onClick={() => void carryOn()}>
                  {copy.carryOn}
                </button>
              )}
            </div>
          </section>
        )}

        {paper && (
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
