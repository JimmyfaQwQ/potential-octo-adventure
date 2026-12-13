import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { readLookBefore } from "worker/src/app/look";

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
  /** File name of the image of one page of working. */
  working: string;
  /** Where the page came from. */
  source: "photo" | "tablet" | "screen";
  /**
   * How many numbered lines are printed in the margin of the working image.
   * 0 for photos and for tablet exports, which have none.
   */
  printedLines: number;
  /**
   * For a second look: the companion's last reply on this page and what
   * changed since, as the website would send them (worker/src/app/look.ts).
   */
  before?: { answer: string; changed: number[]; removed: boolean };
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
    if (item.before !== undefined && readLookBefore(item.before) === null) {
      throw new Error(`${path}: "${item.id}" has a "before" the website would not accept.`);
    }
  }
  return manifest;
}
