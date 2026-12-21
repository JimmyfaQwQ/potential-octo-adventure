import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import type { ShownStrip } from "worker/src/app/scheme-store";
import { api } from "../api";
import { renderPageImage } from "../canvas/page-image";
import { measured } from "../canvas/typed";
import { useInkPage } from "../canvas/useInkPage";
import { SiteNote } from "../components/SiteNote";
import { fromBoards as deskCopy, drafts as deskDrafts } from "../copy/desk";
import { drafts as learnDrafts } from "../copy/learn";
import { drafts, fromBoards } from "../copy/practice";
import { startExploring } from "../learn";
import { usePageTitle } from "../page-title";
import { topicOfPart } from "../topics";
import { momentOf } from "../when";
import { LeaveAsking, LeaveLink } from "./ProfileAsk";
import { FIRST_MARK_Y } from "./QuestionPage";
import "./MarkSchemePage.css";

/**
 * Board: MarkSchemeView. The student asked to see the whole mark scheme,
 * which ended the try (docs/spec.md, "卡住了": "看完整评分标准：先确认，结束本次作答，
 * 草稿与评分标准并排显示"). On the left their working as they left it, no longer
 * written on; on the right their mark scheme "as you uploaded it": the
 * stretches of their own pages that mark this question, not a copy of them.
 * A question that was being worked on paper shows the photos of the working.
 *
 * A question whose try has not ended has no such page: it goes back to the
 * page where it is worked on, so the mark scheme is only laid open by the
 * student saying so there.
 *
 * At the foot, the companion says "This one comes back blank in a few
 * days." while that is still to happen: after the first try that ended this
 * way, until the question is back on the desk (worker/src/app/tries-store.ts).
 * Beside it is "Try it again on a clean page", which the board does not
 * have: this page is what such a question opens as from Earlier, and the
 * owner asked for the way into another try to be on it (docs/decisions.md,
 * 2026-12-18).
 *
 * Also at the foot is the board's "Explore this concept": an exploration
 * of the topic the part the student was on belongs to, when the question
 * was read with one (docs/milestones.md, step eleven).
 */
export function MarkSchemePage() {
  const { id = "" } = useParams();
  const [state, setState] = useState<"loading" | "found" | "open" | "missing" | "failed">("loading");
  /** Goes up on "Try again". */
  const [attempt, setAttempt] = useState(0);
  const [createdAt, setCreatedAt] = useState<number>();
  usePageTitle(createdAt === undefined ? undefined : deskDrafts.rowLabel(momentOf(createdAt)));
  /** The labels of the question's parts, to mark where each starts in the working. */
  const [parts, setParts] = useState<string[]>([]);
  const [strips, setStrips] = useState<ShownStrip[]>([]);
  /** For a question that was worked on paper: the photos of the working, as page number and arrival time. */
  const [photos, setPhotos] = useState<{ number: number; at: number }[]>([]);
  /** Which of the question's tries this is. */
  const [tryNumber, setTryNumber] = useState(1);
  /** The question is still to come back to the desk. */
  const [comesBack, setComesBack] = useState(false);
  /** The topic of the part the student was on when the try ended: where "Explore this concept" leads. */
  const [exploreTopic, setExploreTopic] = useState<string | null>(null);
  /** The companion is writing the first question of that exploration. */
  const [exploring, setExploring] = useState(false);
  /** Said by the site when the exploration could not start. */
  const [exploreNote, setExploreNote] = useState<string>();
  const navigate = useNavigate();

  async function explore() {
    if (!exploreTopic || exploring) return;
    setExploring(true);
    setExploreNote(undefined);
    const begun = await startExploring(exploreTopic);
    if (begun.is === "started") {
      navigate(`/learn/explore/${begun.exploration.id}`, { state: begun.exploration });
      return;
    }
    setExploring(false);
    setExploreNote(begun.is === "enough" ? learnDrafts.enoughToday : learnDrafts.startFailed);
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` is how "Try again" asks once more
  useEffect(() => {
    let current = true;
    (async () => {
      const param = { id };
      const asked = await api.questions[":id"].$get({ param });
      if (!current) return;
      if (asked.status === 404) return setState("missing");
      if (!asked.ok) return setState("failed");
      const question = await asked.json();
      if (question.done?.by !== "mark_scheme") return setState("open");
      const shown = await api.questions[":id"].scheme.$get({ param });
      if (!current) return;
      // Gone since the try ended (the mark scheme went with its paper): the working is still shown.
      if (!shown.ok && shown.status !== 404) return setState("failed");
      setStrips(shown.ok ? (await shown.json()).strips : []);
      setCreatedAt(question.createdAt);
      setParts((question.parts ?? []).map((part) => part.label));
      setPhotos(question.onPaper ? question.working.pages : []);
      setTryNumber(question.try);
      setComesBack(question.back !== null && Date.now() < question.back.from);
      setExploreTopic(topicOfPart(question.topics, question.onPart));
      setState("found");
    })().catch(() => current && setState("failed"));
    return () => {
      current = false;
    };
  }, [id, attempt]);

  if (state === "missing") return <Navigate to="/desk" replace />;
  if (state === "open") return <Navigate to={`/questions/${id}`} replace />;

  const { markSchemeView } = fromBoards;
  return (
    <LeaveAsking>
      <div className="scheme-view">
        <header className="question-header">
          <LeaveLink className="question-back" to="/desk">
            {deskCopy.question.back}
          </LeaveLink>
        </header>
        {state === "failed" && (
          <main className="question-failed">
            <SiteNote
              action={
                <button
                  className="button-quiet"
                  type="button"
                  onClick={() => {
                    setState("loading");
                    setAttempt((value) => value + 1);
                  }}
                >
                  {deskDrafts.tryAgain}
                </button>
              }
            >
              {deskDrafts.questionFailed}
            </SiteNote>
          </main>
        )}
        {state === "found" && (
          <div className="scheme-view-body">
            <section className="scheme-view-working" aria-labelledby="scheme-view-working">
              <h1 className="scheme-view-heading" id="scheme-view-working">
                {markSchemeView.working}
              </h1>
              {photos.length > 0 ? (
                photos.map((photo) => (
                  <img
                    key={photo.number}
                    className="scheme-view-picture scheme-view-photo"
                    src={`/api/questions/${id}/working/pages/${photo.number}?v=${photo.at}`}
                    alt={drafts.photoAlt(photo.number)}
                  />
                ))
              ) : (
                <Working questionId={id} tryNumber={tryNumber} parts={parts} />
              )}
            </section>
            <section className="scheme-view-scheme" aria-label={markSchemeView.schemeLabel}>
              <h2 className="scheme-view-heading">{markSchemeView.scheme}</h2>
              {strips.map((strip) => (
                <Strip key={`${strip.page}:${strip.from}`} questionId={id} strip={strip} />
              ))}
              {exploreNote && <SiteNote>{exploreNote}</SiteNote>}
              <div className="scheme-view-foot">
                {comesBack && (
                  <div className="scheme-view-said">
                    <span className="corner-dot" aria-hidden="true" />
                    <p>{markSchemeView.comesBack}</p>
                  </div>
                )}
                {exploreTopic && (
                  <button
                    className="button-quiet"
                    type="button"
                    aria-busy={exploring}
                    disabled={exploring}
                    onClick={() => void explore()}
                  >
                    {fromBoards.exploreConcept}
                  </button>
                )}
                <Link className="button-primary" to={`/questions/${id}?again`}>
                  {fromBoards.again.tryAgain}
                </Link>
              </div>
            </section>
          </div>
        )}
      </div>
    </LeaveAsking>
  );
}

/**
 * The working as a picture: the same drawing the companion was shown
 * (../canvas/page-image.ts), without its line numbers and with the parts'
 * labels where the student started each part.
 */
function Working({
  questionId,
  tryNumber,
  parts,
}: {
  questionId: string;
  tryNumber: number;
  parts: string[];
}) {
  const ink = useInkPage(questionId, { tryNumber });
  const [picture, setPicture] = useState<{ url: string; width: number }>();

  // biome-ignore lint/correctness/useExhaustiveDependencies: the page is opened once and never changed here
  useEffect(() => {
    if (!ink) return;
    let url: string | undefined;
    let current = true;
    const [first] = parts;
    const labels = first
      ? [
          { label: first, y: FIRST_MARK_Y },
          ...ink.parts.marks.filter((mark) => mark.label !== first && parts.includes(mark.label)),
        ]
      : [];
    renderPageImage(ink.page, { typed: measured(ink.typed.lines), numbers: false, labels })
      .then((image) => {
        if (!image || !current) return;
        url = URL.createObjectURL(image.blob);
        setPicture({ url, width: image.width / image.scale });
      })
      .catch(() => undefined);
    return () => {
      current = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [ink]);

  if (!picture) return null;
  return (
    <img
      className="scheme-view-picture"
      src={picture.url}
      alt={fromBoards.markSchemeView.working}
      style={{ width: picture.width }}
    />
  );
}

/**
 * One stretch of one page of the mark scheme, cut out of the page's image by
 * showing the image through a window: the frame has the stretch's shape and
 * the image is moved up behind it. Positions are the ruler's marks, 0 at the
 * top of a page and 100 at the bottom (worker/src/app/cut.ts).
 */
function Strip({ questionId, strip }: { questionId: string; strip: ShownStrip }) {
  const share = (strip.to - strip.from) / 100;
  return (
    <div className="scheme-view-strip" style={{ aspectRatio: `${strip.width} / ${strip.height * share}` }}>
      <img
        src={`/api/questions/${questionId}/scheme/pages/${strip.page}`}
        alt=""
        style={{ transform: `translateY(-${strip.from}%)` }}
      />
    </div>
  );
}
