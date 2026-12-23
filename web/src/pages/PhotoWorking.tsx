import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { useBringWorking, type WorkingView } from "../bring/working";
import { useInkPage } from "../canvas/useInkPage";
import { SiteNote } from "../components/SiteNote";
import { CHECK_IN } from "../config";
import { drafts, fourthStep, fromBoards } from "../copy/practice";
import { dayOf } from "../when";
import { Companion } from "./Companion";
import { IssueNumber } from "./IssueNumber";
import { usePhotoLook } from "./PhotoLook";
import { MARGIN_GAP, type PhotoNote, sheetLayout, stackNotes } from "./photo-notes";
import type { PaperProps } from "./QuestionPage";
import { useSkip } from "./skip";
import "./PhotoWorking.css";

/**
 * Working on paper (docs/spec.md, "在纸上做"; docs/milestones.md, step four).
 * Boards: Paper (nothing photographed yet), PaperReading (the photo shows at
 * once and the companion reads it) and PaperFeedback (its notes on the
 * photo). It takes the place of the scratch paper on the question's page
 * while the question is set to "On paper".
 *
 * The student writes on paper and brings photos of it from here. On the
 * boards the photos come from a paired phone; pairing was set aside
 * (PROGRESS.md), so this page has the boards' other way in, uploading a
 * photo, as its only one, and "Retake" and "Add a page" open the same chooser.
 *
 * The companion looks as soon as the photos are in ("在纸上作答时，从按下快门
 * 开始读"). Its notes go where the owner settled on 2026-12-14
 * (docs/decisions.md, "第四步的界面"): an underline and a number on the photo
 * at each place, the handwritten words in the space to the right of the
 * photo at the same height. A real page of working is full of writing, and
 * words written beside the place itself, as PaperFeedback draws them, landed
 * on the student's own writing.
 *
 * On a screen too narrow for a column beside the photo, the words are
 * listed under it, each with its number.
 */

/** The room around the photos, as in ./PhotoWorking.css. */
const AREA_PADDING = 24;
/** The row of buttons above the first photo, with the space under it. */
const ACTIONS_HEIGHT = 56;
/** The height of one line of a note beside a photo, which is level with its place. */
const NOTE_LINE = 26;

/** Board: PracticeReturn, "Left here on Tuesday." */
function leftHere(time: number): string {
  const day = dayOf(time);
  return day === null ? drafts.leftHereToday : fromBoards.leftHere(day);
}

interface PhotoWorkingProps extends PaperProps {
  /** The photos of the working and what the companion last said of them, as the question's page holds them. */
  working: WorkingView;
  /** Told whenever that changes here: photos came in, or the companion answered. */
  onWorking: (working: WorkingView) => void;
}

export function PhotoWorking(props: PhotoWorkingProps) {
  const { questionId, parts } = props;
  // The page of ink is where the part the student is on is kept, for both ways of working.
  const ink = useInkPage(questionId, { tryNumber: props.tryNumber, begin: props.begin });
  /** Goes up when photos have just come in, to ask the companion for a look. */
  const [lookNow, setLookNow] = useState(0);
  const { skippedAt, skip, takeUp } = useSkip(questionId, props.skippedAt);
  const bring = useBringWorking(
    questionId,
    props.working,
    () => {
      takeUp();
      setLookNow((count) => count + 1);
    },
    { tryNumber: props.tryNumber, begin: props.begin },
  );
  const { pages } = bring.working;
  const { onWorking } = props;
  useEffect(() => onWorking(bring.working), [onWorking, bring.working]);

  // The part the student is on. All parts are worked on the same paper, so
  // unlike on screen a part has no place of its own here: it is only what
  // the companion is told, and what "On to (b)" moves on.
  const [picked, setPicked] = useState<string>();
  const known = (label: string | null | undefined): label is string =>
    parts.some((part) => part.label === label);
  const current = known(picked) ? picked : known(ink?.parts.current) ? ink.parts.current : parts[0]?.label;
  const { onCurrentPart, onStartedParts } = props;
  useEffect(() => onCurrentPart(current), [onCurrentPart, current]);
  // Which parts have writing under them cannot be told from a photo.
  useEffect(() => onStartedParts([]), [onStartedParts]);
  const goTo = (label: string) => {
    if (!known(label)) return;
    setPicked(label);
    if (ink) {
      ink.parts.current = label;
      ink.changed();
    }
  };
  props.goToPart.current = goTo;
  const index = parts.findIndex((part) => part.label === current);
  const nextPart = index >= 0 ? parts[index + 1]?.label : undefined;

  // How much room the photos have: each is sized so a whole page shows where that leaves it readable.
  const area = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = area.current;
    if (!element) return;
    const measure = () =>
      setRoom({
        width: element.clientWidth - 2 * AREA_PADDING,
        height: element.clientHeight - 2 * AREA_PADDING - ACTIONS_HEIGHT,
      });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const { source, notes } = usePhotoLook({
    questionId,
    working: bring.working,
    onAnswered: bring.answered,
    currentPart: current,
    lookedOnScreen: ink?.companion.looked ?? false,
    area,
    earlier: props.earlierForLook,
  });

  const nothingYet = pages.length === 0 && !bring.coming;
  /** A picture on its way in is as wide as an upright sheet will be once it has arrived, so little moves then. */
  const previewWidth = sheetLayout(room, { width: 210, height: 297 }).photo;
  return (
    <section className="question-paper photo-working" aria-label={drafts.photosLabel}>
      <div className="photo-surface">
        <div className="photo-area" ref={area}>
          {bring.note && <SiteNote>{bring.note}</SiteNote>}
          {/* Board: Paper. Said by the companion while there is nothing to look at yet. */}
          {nothingYet && (
            <div className="on-paper-ask">
              <span className="corner-dot" aria-hidden="true" />
              <div className="on-paper-ask-words">
                <p>{fourthStep.write}</p>
                <button
                  className="companion-secondary on-paper-upload"
                  type="button"
                  onClick={bring.addPage}
                  disabled={bring.busy}
                >
                  {fourthStep.upload}
                </button>
              </div>
            </div>
          )}
          {/* Board: PaperFeedback, where these two are under the question and speak of the phone. */}
          {!nothingYet && (
            <div className="photo-actions">
              <button className="button-quiet" type="button" onClick={bring.retake} disabled={bring.busy}>
                {fourthStep.retake}
              </button>
              <button className="button-quiet" type="button" onClick={bring.addPage} disabled={bring.busy}>
                {fourthStep.addPage}
              </button>
              {bring.coming && (
                <span className="photo-coming" role="status">
                  {bring.coming.line}
                </span>
              )}
            </div>
          )}
          {room.width > 0 &&
            pages.map((page) => (
              <PhotoSheet
                key={`${page.number}:${page.at}`}
                src={`/api/questions/${questionId}/working/pages/${page.number}?v=${page.at}`}
                alt={drafts.photoAlt(page.number)}
                size={page}
                room={room}
                notes={notes.filter((note) => note.page === page.number)}
              />
            ))}
          {/* Board: PaperReading, "the photo shows at once": the pictures as chosen, until they have arrived. */}
          {bring.coming?.previews.map((url, at) => (
            <img
              key={url}
              className="photo-preview"
              src={url}
              alt={drafts.photoAlt(pages.length + at + 1)}
              style={{ maxWidth: previewWidth }}
            />
          ))}
        </div>
        <Companion
          questionId={questionId}
          working={source}
          ceilingReached={props.ceilingReached}
          cornerTaken={false}
          lookNow={lookNow}
          checkIn={props.onCheckedIn && { pauseMs: CHECK_IN.onPaperPauseMs, onAsked: props.onCheckedIn }}
          onSnap={bring.addPage}
          currentPart={current}
          topics={props.topics}
          nextPart={nextPart}
          onNextPart={nextPart ? () => goTo(nextPart) : undefined}
          scheme={props.scheme}
          onAddScheme={props.onAddScheme}
          onNoSchemeForPaper={props.onNoSchemeForPaper}
          schemeLines={props.schemeLines}
          schemeWhole={props.schemeWhole}
          skipped={skippedAt !== null}
          onSkip={skip}
          deskPath={props.deskPath}
          begin={props.begin}
          onSeeBoth={props.onSeeBoth}
          comesBack={props.comesBack}
        />
        {/* Board: PracticeReturn. Only for a skip from before the page was opened: one made now has the companion's card. */}
        {skippedAt !== null && skippedAt === props.skippedAt && (
          <p className="left-here">
            {leftHere(skippedAt)}
            {pages.length > 0 && <Link to={props.cleanPagePath}>{fromBoards.again.cleanPageInstead}</Link>}
          </p>
        )}
        {bring.picker}
      </div>
    </section>
  );
}

interface PhotoSheetProps {
  src: string;
  alt: string;
  /** The photo's own size in pixels. */
  size: { width: number; height: number };
  /** The room the photo and its notes may take. */
  room: { width: number; height: number };
  /** The companion's notes on this photo. */
  notes: PhotoNote[];
}

/** One photo of the working, with the companion's notes: marks on it, words beside it. */
export function PhotoSheet({ src, alt, size, room, notes }: PhotoSheetProps) {
  const layout = sheetLayout(room, size);
  const height = (layout.photo * size.height) / size.width;
  const beside = useRef<HTMLDivElement>(null);
  /** How long the underline at a place is: about a number's width in the student's handwriting. */
  const underline = Math.min(48, Math.max(26, layout.photo * 0.085));
  /** How far under the place the underline is drawn: the place is level with the writing, the line goes below it. */
  const below = Math.max(8, height * 0.016);

  // Each note starts level with its place; one that would run into the note above it starts under that one.
  // After every render: a note that has just arrived has no place yet.
  useLayoutEffect(() => {
    const elements = Array.from(beside.current?.children ?? []) as HTMLElement[];
    const wanted = notes.map((note) => (note.y / 100) * height - NOTE_LINE / 2);
    const tops = stackNotes(
      wanted,
      elements.map((element) => element.offsetHeight),
    );
    elements.forEach((element, at) => {
      element.style.top = `${tops[at] ?? 0}px`;
    });
  });

  const words = (note: PhotoNote) => (
    <>
      {note.number !== undefined && <IssueNumber number={note.number} />}
      {note.text}
    </>
  );
  const keyOf = (note: PhotoNote) => `${note.y}:${note.x}:${note.text}`;

  return (
    <div className="photo-sheet">
      <div className="photo-row">
        <div className="photo-page" style={{ width: layout.photo, height }}>
          <img src={src} alt={alt} />
          {notes.map((note) => (
            <span key={keyOf(note)} aria-hidden="true">
              <span
                className="photo-mark"
                style={{ left: `${note.x}%`, top: `calc(${note.y}% + ${below}px)`, width: underline }}
              />
              {note.number !== undefined && (
                <span
                  className="photo-number"
                  style={{
                    left: `max(2px, calc(${note.x}% - ${underline / 2 + 26}px))`,
                    top: `max(2px, calc(${note.y}% - 22px))`,
                  }}
                >
                  {note.number}
                </span>
              )}
            </span>
          ))}
        </div>
        {layout.margin > 0 && (
          <div
            className="photo-beside"
            ref={beside}
            style={{ width: layout.margin, height, marginLeft: MARGIN_GAP }}
          >
            {notes.map((note) => (
              <p key={keyOf(note)} className="photo-note">
                {words(note)}
              </p>
            ))}
          </div>
        )}
      </div>
      {layout.margin === 0 && notes.length > 0 && (
        <div className="photo-under" style={{ width: layout.photo }}>
          {notes.map((note) => (
            <p key={keyOf(note)} className="photo-note">
              {words(note)}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
