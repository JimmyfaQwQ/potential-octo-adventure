import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { WorkingPage } from "worker/src/app/working-store";
import { type Note, placeNotes } from "../canvas/notes";
import { renderPageImage } from "../canvas/page-image";
import { decodeSavedPage } from "../canvas/saved-page";
import { measured, TypedPage } from "../canvas/typed";
import { drafts, fromBoards } from "../copy/practice";
import { loadInk } from "../ink";
import { dayOf } from "../when";
import { IssueNumber } from "./IssueNumber";
import { PhotoSheet } from "./PhotoWorking";
import { photoNotesOf } from "./photo-notes";
import { cutForNotes, type PictureNote, type TryPicture } from "./try-picture";
import "./PutAwayTry.css";

export type { TryPicture } from "./try-picture";

/**
 * A try at a question that has been put away (docs/spec.md, "我的题": "只读显示
 * 上次的草稿和批注"; worker/migrations/0013_tries.sql), or one that is about
 * to be: the try a clean page is opened in front of. It is shown and never
 * written on.
 *
 * Boards: EarlierOpen, where the try fills the paper's place and the
 * companion's notes stand beside the lines they were written for; and
 * PracticeRedoPeek, where it is a card over the new try's paper and each
 * note stands under its line, since the card is narrow.
 *
 * A try written on screen is drawn as a picture, the same drawing the
 * companion was shown without its line numbers (../canvas/page-image.ts). A
 * try worked on paper is its photos, with the companion's notes where they
 * were (./PhotoWorking.tsx).
 */

export interface PutAwayTry {
  questionId: string;
  /** Which try of the question, counted from 1. */
  number: number;
  /** When it ended, in Unix milliseconds: what it is called by. */
  endedAt: number;
  /** It was worked on paper: `pages` are its photos. */
  onPaper: boolean;
  pages: WorkingPage[];
  /** What the companion said about the photos, when they were the ones it saw. */
  answer: string | null;
}

/** What a try is called: "Tuesday's try" (boards), or the drafts for today and for a date. */
export function tryName(endedAt: number): string {
  const day = dayOf(endedAt);
  if (day === null) return drafts.tryToday;
  // After six days the day is a date ("7 December"), which the boards' form does not fit.
  return /\d/.test(day) ? drafts.tryOn(day) : fromBoards.again.named(day);
}

/**
 * Fetches a try's page of ink and draws it. Null when nothing is written on
 * it. `parts` are the labels of the question's parts, drawn where the
 * student started each. The caller lets go of `url` when it is done with it.
 */
export async function loadTryPicture(
  questionId: string,
  number: number,
  parts: readonly string[],
): Promise<TryPicture | null> {
  const response = await fetch(`/api/questions/${questionId}/page?try=${number}`);
  if (response.status === 204) return null;
  if (!response.ok) throw new Error(`the page of try ${number} could not be fetched`);
  const saved = decodeSavedPage(new Uint8Array(await response.arrayBuffer()));
  const ink = await loadInk();
  const page = ink.InkPage.fromBytes(saved.ink);
  const typed = new TypedPage(saved.typed);
  const [first] = parts;
  // As on the paper: the first part's label is above where writing starts, the others where they were put.
  const labels = first
    ? [
        { label: first, y: FIRST_LABEL_Y },
        ...saved.parts.marks.filter((mark) => mark.label !== first && parts.includes(mark.label)),
      ]
    : [];
  const image = await renderPageImage(page, { typed: measured(typed.lines), numbers: false, labels });
  if (!image) return null;
  const [left, top] = image.origin;
  const placed = placeNotes(saved.companion.notes, image.lines, typed.lines);
  return {
    blob: image.blob,
    url: URL.createObjectURL(image.blob),
    width: image.width / image.scale,
    height: image.height / image.scale,
    notes: placed.map(({ note, rect }) => ({
      ...noteWords(note),
      box: [rect[0] - left, rect[1] - top, rect[2] - left, rect[3] - top],
    })),
    said: saved.companion.last?.answer ?? null,
    inset: Math.min(...image.lines.map((line) => line.rect[0])) - left,
    rows: [
      ...image.lines.map((line): [number, number] => [line.rect[1] - top, line.rect[3] - top]),
      ...labels.map((label): [number, number] => [label.y - top - 8, label.y - top + 8]),
    ],
  };
}

/** Where the first part's label is drawn on a page, in page units (./QuestionPage.tsx, FIRST_MARK_Y). */
const FIRST_LABEL_Y = 22;

const noteWords = ({ text, arrow, number }: Note) =>
  number === undefined ? { text, arrow } : { text, arrow, number };

type Loaded = "loading" | "empty" | "failed" | TryPicture;

/** Loads the picture of a try written on screen, and lets go of it when the try shown changes. */
export function useTryPicture(shown: PutAwayTry | null, parts: readonly string[]): Loaded {
  const [picture, setPicture] = useState<Loaded>("loading");
  const questionId = shown?.questionId;
  const number = shown && !shown.onPaper ? shown.number : undefined;
  const labels = parts.join("\n");
  useEffect(() => {
    if (questionId === undefined || number === undefined) return;
    let current = true;
    let url: string | undefined;
    setPicture("loading");
    loadTryPicture(questionId, number, labels === "" ? [] : labels.split("\n"))
      .then((loaded) => {
        if (!current) {
          if (loaded) URL.revokeObjectURL(loaded.url);
          return;
        }
        url = loaded?.url;
        setPicture(loaded ?? "empty");
      })
      .catch(() => current && setPicture("failed"));
    return () => {
      current = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [questionId, number, labels]);
  return picture;
}

interface TryShownProps {
  shown: PutAwayTry;
  /** The picture, for a try written on screen (`useTryPicture`). */
  picture: Loaded;
  /** "page": in the paper's place, notes beside their lines. "card": in a narrow card, notes under their lines. */
  layout: "page" | "card";
}

/** The working of a try that is put away, with the companion's notes on it. */
export function TryShown({ shown, picture, layout }: TryShownProps) {
  if (shown.onPaper) return <TryPhotos shown={shown} />;
  if (picture === "loading") return null;
  if (picture === "failed") return <p className="try-nothing">{drafts.tryFailed}</p>;
  if (picture === "empty") return <p className="try-nothing">{drafts.tryEmpty}</p>;
  return layout === "page" ? <PicturePage picture={picture} /> : <PictureCard picture={picture} />;
}

const words = (note: PictureNote) => (
  <>
    {note.arrow ? "← " : ""}
    {note.number !== undefined && <IssueNumber number={note.number} />}
    {note.text}
  </>
);

/** Board: EarlierOpen. The page as it was written, each note beside its line. */
function PicturePage({ picture }: { picture: TryPicture }) {
  return (
    <div className="try-page" style={{ width: picture.width, height: picture.height }}>
      <img
        src={picture.url}
        alt={fromBoards.markSchemeView.working}
        width={picture.width}
        height={picture.height}
      />
      {picture.notes.map((note) => (
        <span
          key={`${note.box.join()}:${note.text}`}
          className="paper-note"
          style={{ left: note.box[2] + 14, top: (note.box[1] + note.box[3]) / 2 }}
        >
          {words(note)}
        </span>
      ))}
    </div>
  );
}

/**
 * Board: PracticeRedoPeek. The page made as narrow as the card, with each
 * note under the line it belongs to. The picture is cut across, between two
 * rows of writing, at each place where a note goes in; rows that stand side
 * by side or run into each other are never cut apart.
 */
function PictureCard({ picture }: { picture: TryPicture }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => setWidth(element.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const shrink = width > 0 ? Math.min(1, width / picture.width) : 1;
  const pieces = cutForNotes(picture);
  return (
    <div className="try-card-picture" ref={box}>
      {width > 0 &&
        pieces.map((piece) => (
          <div key={piece.from}>
            <div
              className="try-slice"
              role="img"
              aria-label={piece.from === 0 ? fromBoards.markSchemeView.working : undefined}
              style={{
                width: picture.width * shrink,
                height: (piece.to - piece.from) * shrink,
                backgroundImage: `url(${picture.url})`,
                backgroundSize: `${picture.width * shrink}px ${picture.height * shrink}px`,
                backgroundPosition: `0 ${-piece.from * shrink}px`,
              }}
            />
            {piece.notes.map((note) => (
              <p
                key={`${note.box.join()}:${note.text}`}
                className="try-note-under"
                // In line with the writing it is about, as the board has it.
                style={{ paddingLeft: picture.inset * shrink }}
              >
                {words(note)}
              </p>
            ))}
          </div>
        ))}
    </div>
  );
}

/** A try worked on paper: its photos as they were brought, with the companion's notes. */
function TryPhotos({ shown }: { shown: PutAwayTry }) {
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    // The photos take the width there is; a whole page shows where the place is tall enough for that.
    const measure = () => setRoom({ width: element.clientWidth, height: window.innerHeight - 160 });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const notes = shown.answer ? photoNotesOf(shown.answer, true) : [];
  return (
    <div className="try-photos" ref={box}>
      {shown.pages.length === 0 && <p className="try-nothing">{drafts.tryEmpty}</p>}
      {room.width > 0 &&
        shown.pages.map((page) => (
          <PhotoSheet
            key={`${page.number}:${page.at}`}
            src={`/api/questions/${shown.questionId}/working/pages/${page.number}?try=${shown.number}&v=${page.at}`}
            alt={drafts.photoAlt(page.number)}
            size={page}
            room={room}
            notes={notes.filter((note) => note.page === page.number)}
          />
        ))}
    </div>
  );
}
