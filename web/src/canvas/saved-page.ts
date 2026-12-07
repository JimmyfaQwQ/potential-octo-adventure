/**
 * How a page of working is stored: the ink core's bytes and the typed lines
 * in one piece, so that one save carries both. Saved apart, a connection
 * that dropped between the two saves would leave ink and typing from
 * different moments.
 *
 * Layout:
 *
 *   byte 0      255, which marks this layout
 *   byte 1      the version of this layout, 1
 *   bytes 2-5   the length of the typed lines' JSON, least significant byte first
 *   then        the typed lines as JSON in UTF-8
 *   then        the ink core's bytes, to the end
 *
 * Pages saved before typing existed are the ink core's bytes alone. Their
 * first byte is the core's own format version, a small number, so the two
 * cannot be confused and the old pages still open.
 *
 * The backend stores these bytes without reading them.
 */
import type { TypedText } from "./typed";

const MARK = 255;
const VERSION = 1;
const HEADER = 6;

export interface SavedPage {
  /** The ink core's bytes, for `InkPage.fromBytes`. */
  ink: Uint8Array;
  typed: TypedText[];
}

export function encodeSavedPage(ink: Uint8Array, typed: readonly TypedText[]): Uint8Array<ArrayBuffer> {
  const json = new TextEncoder().encode(JSON.stringify(typed));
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
  if (bytes[0] !== MARK) return { ink: bytes, typed: [] };
  if (bytes.length < HEADER) throw new Error("The saved page is damaged.");
  if (bytes[1] !== VERSION)
    throw new Error(`The saved page uses layout ${bytes[1]}, which this build cannot read.`);
  const length = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(2, true);
  if (HEADER + length > bytes.length) throw new Error("The saved page is damaged.");
  const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes.subarray(HEADER, HEADER + length)));
  if (!Array.isArray(parsed)) throw new Error("The saved page is damaged.");
  return { ink: bytes.subarray(HEADER + length), typed: parsed.filter(isTypedText) };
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
