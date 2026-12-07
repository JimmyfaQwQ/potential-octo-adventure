/**
 * How a page of working is stored: the ink core's bytes, the typed lines and
 * what the companion left on the page, in one piece, so that one save
 * carries all of it. Saved apart, a connection that dropped between two
 * saves would leave ink and typing from different moments.
 *
 * Layout:
 *
 *   byte 0      255, which marks this layout
 *   byte 1      the version of this layout, 2
 *   bytes 2-5   the length of the JSON part, least significant byte first
 *   then        the JSON part in UTF-8
 *   then        the ink core's bytes, to the end
 *
 * The JSON part is `{ typed, notes, looked }`. In version 1 it was the
 * array of typed lines alone; those pages still open.
 *
 * Pages saved before typing existed are the ink core's bytes alone. Their
 * first byte is the core's own format version, a small number, so the two
 * cannot be confused and the old pages still open too.
 *
 * The backend stores these bytes without reading them.
 */
import type { Companion, Note } from "./notes";
import type { TypedText } from "./typed";

const MARK = 255;
const VERSION = 2;
const HEADER = 6;

export interface SavedPage {
  /** The ink core's bytes, for `InkPage.fromBytes`. */
  ink: Uint8Array;
  typed: TypedText[];
  companion: Companion;
}

const NOTHING_LEFT: Companion = { notes: [], looked: false };

export function encodeSavedPage(
  ink: Uint8Array,
  typed: readonly TypedText[],
  companion: Companion = NOTHING_LEFT,
): Uint8Array<ArrayBuffer> {
  const json = new TextEncoder().encode(
    JSON.stringify({ typed, notes: companion.notes, looked: companion.looked }),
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
  if (bytes[0] !== MARK) return { ink: bytes, typed: [], companion: { notes: [], looked: false } };
  if (bytes.length < HEADER) throw new Error("The saved page is damaged.");
  const version = bytes[1];
  if (version !== 1 && version !== VERSION) {
    throw new Error(`The saved page uses layout ${version}, which this build cannot read.`);
  }
  const length = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(2, true);
  if (HEADER + length > bytes.length) throw new Error("The saved page is damaged.");
  const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes.subarray(HEADER, HEADER + length)));
  const ink = bytes.subarray(HEADER + length);

  if (version === 1) {
    if (!Array.isArray(parsed)) throw new Error("The saved page is damaged.");
    return { ink, typed: parsed.filter(isTypedText), companion: { notes: [], looked: false } };
  }
  if (typeof parsed !== "object" || parsed === null) throw new Error("The saved page is damaged.");
  const { typed, notes, looked } = parsed as Record<string, unknown>;
  return {
    ink,
    typed: Array.isArray(typed) ? typed.filter(isTypedText) : [],
    companion: { notes: Array.isArray(notes) ? notes.filter(isNote) : [], looked: looked === true },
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

function isNote(value: unknown): value is Note {
  if (typeof value !== "object" || value === null) return false;
  const note = value as Record<string, unknown>;
  return (
    typeof note.text === "string" &&
    typeof note.arrow === "boolean" &&
    Array.isArray(note.strokes) &&
    note.strokes.every((id) => Number.isInteger(id)) &&
    Array.isArray(note.typed) &&
    note.typed.every(
      (each) =>
        typeof each === "object" &&
        each !== null &&
        Number.isInteger((each as Record<string, unknown>).id) &&
        typeof (each as Record<string, unknown>).text === "string",
    )
  );
}
