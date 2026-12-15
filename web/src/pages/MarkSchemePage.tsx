import { useEffect, useState } from "react";
import { Link, Navigate, useParams } from "react-router";
import type { ShownStrip } from "worker/src/app/scheme-store";
import { api } from "../api";
import { renderPageImage } from "../canvas/page-image";
import { measured } from "../canvas/typed";
import { useInkPage } from "../canvas/useInkPage";
import { SiteNote } from "../components/SiteNote";
import { fromBoards as deskCopy, drafts as deskDrafts } from "../copy/desk";
import { drafts, fromBoards } from "../copy/practice";
import { usePageTitle } from "../page-title";
import { momentOf } from "../when";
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
 * Left out because their features are not built yet: the companion's card
 * at the foot, which on the board holds "This one comes back blank in a few
 * days." (trying a question again) and "Explore this concept" (Learn).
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
    <div className="scheme-view">
      <header className="question-header">
        <Link className="question-back" to="/desk">
          {deskCopy.question.back}
        </Link>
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
              <Working questionId={id} parts={parts} />
            )}
          </section>
          <section className="scheme-view-scheme" aria-label={markSchemeView.schemeLabel}>
            <h2 className="scheme-view-heading">{markSchemeView.scheme}</h2>
            {strips.map((strip) => (
              <Strip key={`${strip.page}:${strip.from}`} questionId={id} strip={strip} />
            ))}
          </section>
        </div>
      )}
    </div>
  );
}

/**
 * The working as a picture: the same drawing the companion was shown
 * (../canvas/page-image.ts), without its line numbers and with the parts'
 * labels where the student started each part.
 */
function Working({ questionId, parts }: { questionId: string; parts: string[] }) {
  const ink = useInkPage(questionId);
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
