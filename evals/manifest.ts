import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { readEarlierReply, readLookBefore } from "worker/src/app/look";

/**
 * A test set is a folder with a `manifest.json` and the images it names.
 * The format is described for people in evals/README.md; this file is the
 * same thing for the scripts.
 */

export interface ManifestItem {
  /** A short name, unique in the set. Used in file names and the report. */
  id: string;
  /** Which scenario of evals/plan.json this page belongs to, for example "S2". */
  scenario: string;
  /** File name of the question image, relative to the set folder. */
  question: string;
  /** File name of the image of one page of working. For working of several photos, the first. */
  working: string;
  /**
   * For working that was photographed on more than one page: the photos, in
   * order. Left out, the one photo is `working`.
   */
  photos?: string[];
  /** Where the page came from. */
  source: "photo" | "tablet" | "screen";
  /**
   * How many numbered lines are printed in the margin of the working image.
   * 0 for photos and for tablet exports, which have none: the website draws
   * rulers beside those, and the scripts send the copy with the rulers
   * (evals/photos/rule.py).
   */
  printedLines: number;
  /**
   * For a second look: the companion's last reply on this page and what
   * changed since, as the website would send them (worker/src/app/look.ts).
   * For photographed working the website only knows that it was photographed
   * again.
   */
  before?:
    | { answer: string; changed: number[]; removed: boolean }
    | { answer: string; photographedAgain: true };
  /**
   * The question's parts as the website would have read them, and the part
   * the student is on (worker/src/app/look.ts). Left out for a question whose
   * parts were not read.
   */
  parts?: { label: string; marks: number | null }[];
  current?: string;
  /**
   * The marking points of the question's mark scheme, part by part, as the
   * website would have read them from what the student brought
   * (worker/src/app/scheme.ts). Left out for a question without one.
   */
  scheme?: { label: string; marks: number | null; points: string[] }[];
  /**
   * For a new try at a question: the try before it, as the website would
   * send it (worker/src/app/look.ts, `LookEarlier`). `when` follows a comma
   * ("on Tuesday"); `pages` are the images of that try, a page written on
   * screen drawn without line numbers or photos without rulers; `reply` is
   * what the companion last said about it, left out when it never looked.
   */
  earlier?: { when: string; pages: string[]; reply?: string };
  /**
   * For a student who asked the companion to remember how they work: its
   * list about them, as the website would send it (worker/src/app/
   * noticing.ts, `ListedObservation`). `seen` is what showed each line,
   * question by question; `gone` in how many questions it stayed away;
   * `spoken` marks a line the companion may speak of and `showedLast` one
   * whose latest entry is "seen". The instructions for the list
   * (companion/list.md) go along with such an item.
   */
  list?: { text: string; seen: string[]; gone: number; spoken?: boolean; showedLast?: boolean }[];
  /**
   * What the website says to do with a page on which only the numbers are
   * left (worker/src/app/look.ts, `NumbersLeft`). Left out, the request has
   * no line about it, as before step eight.
   */
  numbersLeft?: "next" | "finish";
  /** What a reviewer should know about the page. Never sent to the model. */
  about?: string;
}

export interface Manifest {
  items: ManifestItem[];
}

const MEDIA_TYPES = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
} as const;

export type MediaType = (typeof MEDIA_TYPES)[keyof typeof MEDIA_TYPES];

export function mediaTypeOf(file: string): MediaType {
  const type = MEDIA_TYPES[extname(file).toLowerCase() as keyof typeof MEDIA_TYPES];
  if (!type) {
    throw new Error(`${file}: only .png, .jpg, .jpeg and .webp can be sent. Convert HEIC and PDF first.`);
  }
  return type;
}

/**
 * The photos of an item's working, in order; none for a page written on
 * screen. An export from a note-taking app is brought the way a photo is.
 */
export function photosOf(item: ManifestItem): string[] {
  return item.source === "screen" ? [] : (item.photos ?? [item.working]);
}

/** The copy of a photo the companion is shown, with the rulers beside it (evals/photos/rule.py). */
export function ruledOf(file: string): string {
  return `${file.slice(0, file.length - extname(file).length)}-ruled.jpg`;
}

export async function readManifest(setDir: string): Promise<Manifest> {
  const path = join(setDir, "manifest.json");
  const manifest = JSON.parse(await readFile(path, "utf8")) as Manifest;
  if (!Array.isArray(manifest.items) || manifest.items.length === 0) {
    throw new Error(`${path} has no items.`);
  }

  const seen = new Set<string>();
  for (const item of manifest.items) {
    for (const field of ["id", "scenario", "question", "working", "source"] as const) {
      if (typeof item[field] !== "string" || item[field] === "") {
        throw new Error(`${path}: an item is missing "${field}".`);
      }
    }
    if (!Number.isInteger(item.printedLines) || item.printedLines < 0) {
      throw new Error(`${path}: "${item.id}" needs "printedLines" (0 for a photo).`);
    }
    if (seen.has(item.id)) throw new Error(`${path}: the id "${item.id}" appears twice.`);
    seen.add(item.id);
    mediaTypeOf(item.question);
    mediaTypeOf(item.working);
    for (const photo of item.photos ?? []) mediaTypeOf(photo);
    for (const page of item.earlier?.pages ?? []) mediaTypeOf(page);
    if (item.earlier && (typeof item.earlier.when !== "string" || item.earlier.pages.length === 0)) {
      throw new Error(`${path}: "${item.id}" has an "earlier" without "when" or without pages.`);
    }
    if (item.earlier?.reply !== undefined && readEarlierReply(item.earlier.reply) === null) {
      throw new Error(`${path}: "${item.id}" has an "earlier.reply" the website would not accept.`);
    }
    // What the companion said last time is checked the same way for both kinds of second look.
    const said = item.before && "photographedAgain" in item.before;
    const before = said ? { answer: item.before?.answer, changed: [], removed: false } : item.before;
    if (item.before !== undefined && readLookBefore(before) === null) {
      throw new Error(`${path}: "${item.id}" has a "before" the website would not accept.`);
    }
  }
  return manifest;
}
