/**
 * How a page of working is stored: the ink core's bytes, the typed lines and
 * what the companion left on the page, in one piece, so that one save
 * carries all of it. Saved apart, a connection that dropped between two
 * saves would leave ink and typing from different moments.
 *
 * Layout:
 *
 *   byte 0      255, which marks this layout
 *   byte 1      the version of this layout, 3
 *   bytes 2-5   the length of the JSON part, least significant byte first
 *   then        the JSON part in UTF-8
 *   then        the ink core's bytes, to the end
 *
 * The JSON part is `{ typed, notes, looked, last, parts }`; `last` is left
 * out until the companion has looked. `parts` came with version 3: which
 * part of the question the student is on, and where each part's working
 * starts on the page. Version 2 had no `parts`, and in version 1 the JSON
 * part was the array of typed lines alone; those pages still open.
 *
 * Pages saved before typing existed are the ink core's bytes alone. Their
 * first byte is the core's own format version, a small number, so the two
 * cannot be confused and the old pages still open too.
 *
 * The backend stores these bytes without reading them.
 */
import type { Companion, LastLook, Note, SentLine } from "./notes";
import type { TypedText } from "./typed";

const MARK = 255;
const VERSION = 3;
const HEADER = 6;

/** Where the working for one part of the question starts on the page. */
export interface PartMark {
  /** The part, as the question's parts spell it: "(b)(ii)". */
  label: string;
  /** How far down the page, in page units. The grey label is drawn here. */
  y: number;
}

/**
 * A question's parts as they stand on the page of working (board:
 * PracticePartB): all parts share the one page, each starting at its mark.
 */
export interface PartsOnPage {
  /** The part the student is on, or null when none was ever picked: then it is the first. */
  current: string | null;
  /** In the order they were started. The first part has no mark until another one is started. */
  marks: PartMark[];
}

export interface SavedPage {
  /** The ink core's bytes, for `InkPage.fromBytes`. */
  ink: Uint8Array;
  typed: TypedText[];
  companion: Companion;
  parts: PartsOnPage;
}

const NOTHING_LEFT: Companion = { notes: [], looked: false };

/**
 * The saved page was written by a newer build than this one: the site was
 * updated while this tab stayed open. The page is whole, only this tab is
 * too old to read it, so it must not be saved over (./useInkPage.ts).
 */
export class NewerLayout extends Error {
  constructor(version: number) {
    super(`The saved page uses layout ${version}, which this build cannot read.`);
  }
}

export function encodeSavedPage(
  ink: Uint8Array,
  typed: readonly TypedText[],
  companion: Companion = NOTHING_LEFT,
  parts: PartsOnPage = { current: null, marks: [] },
): Uint8Array<ArrayBuffer> {
  const json = new TextEncoder().encode(
    JSON.stringify({
      typed,
      notes: companion.notes,
      looked: companion.looked,
      last: companion.last,
      parts,
    }),
  );
  const bytes = new Uint8Array(HEADER + json.length + ink.length);
  bytes[0] = MARK;
  bytes[1] = VERSION;
  new DataView(bytes.buffer).setUint32(2, json.length, true);
  bytes.set(json, HEADER);
  bytes.set(ink, HEADER + json.length);
  return bytes;
}

/** Throws when the bytes were written by a newer build or are damaged. */
export function decodeSavedPage(bytes: Uint8Array): SavedPage {
  const noParts = (): PartsOnPage => ({ current: null, marks: [] });
  if (bytes[0] !== MARK) {
    return { ink: bytes, typed: [], companion: { notes: [], looked: false }, parts: noParts() };
  }
  if (bytes.length < HEADER) throw new Error("The saved page is damaged.");
  const version = bytes[1];
  if (version !== undefined && version > VERSION) throw new NewerLayout(version);
  if (version !== 1 && version !== 2 && version !== VERSION) throw new Error("The saved page is damaged.");
  const length = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(2, true);
  if (HEADER + length > bytes.length) throw new Error("The saved page is damaged.");
  const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes.subarray(HEADER, HEADER + length)));
  const ink = bytes.subarray(HEADER + length);

  if (version === 1) {
    if (!Array.isArray(parsed)) throw new Error("The saved page is damaged.");
    return {
      ink,
      typed: parsed.filter(isTypedText),
      companion: { notes: [], looked: false },
      parts: noParts(),
    };
  }
  if (typeof parsed !== "object" || parsed === null) throw new Error("The saved page is damaged.");
  const { typed, notes, looked, last, parts } = parsed as Record<string, unknown>;
  const companion: Companion = {
    notes: Array.isArray(notes) ? notes.filter(isNote) : [],
    looked: looked === true,
  };
  if (isLastLook(last)) companion.last = last;
  return {
    ink,
    typed: Array.isArray(typed) ? typed.filter(isTypedText) : [],
    companion,
    parts: readParts(parts),
  };
}

function readParts(value: unknown): PartsOnPage {
  if (typeof value !== "object" || value === null) return { current: null, marks: [] };
  const { current, marks } = value as Record<string, unknown>;
  return {
    current: typeof current === "string" ? current : null,
    marks: Array.isArray(marks)
      ? marks.filter(
          (mark): mark is PartMark =>
            typeof mark === "object" &&
            mark !== null &&
            typeof (mark as PartMark).label === "string" &&
            Number.isFinite((mark as PartMark).y),
        )
      : [],
  };
}

function isTypedText(value: unknown): value is TypedText {
  if (typeof value !== "object" || value === null) return false;
  const line = value as Record<string, unknown>;
  return (
    Number.isInteger(line.id) &&
    (line.id as number) > 0 &&
    Number.isFinite(line.x) &&
    Number.isFinite(line.y) &&
    typeof line.text === "string" &&
    line.text.length > 0
  );
}

/** A line as the companion was sent it: stroke ids, and typed lines with their words. */
function isSentLine(value: unknown): value is SentLine {
  if (typeof value !== "object" || value === null) return false;
  const line = value as Record<string, unknown>;
  return (
    Array.isArray(line.strokes) &&
    line.strokes.every((id) => Number.isInteger(id)) &&
    Array.isArray(line.typed) &&
    line.typed.every(
      (each) =>
        typeof each === "object" &&
        each !== null &&
        Number.isInteger((each as Record<string, unknown>).id) &&
        typeof (each as Record<string, unknown>).text === "string",
    )
  );
}

function isNote(value: unknown): value is Note {
  if (!isSentLine(value)) return false;
  const note = value as unknown as Record<string, unknown>;
  return typeof note.text === "string" && typeof note.arrow === "boolean";
}

function isLastLook(value: unknown): value is LastLook {
  if (typeof value !== "object" || value === null) return false;
  const last = value as Record<string, unknown>;
  return typeof last.answer === "string" && Array.isArray(last.lines) && last.lines.every(isSentLine);
}
