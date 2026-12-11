import type { Config } from "../config";
import type { Database } from "../ports";
import { type Caller, localDay, type ModelEntry } from "./model-entry";
import { type ImageType, sniff } from "./questions";
import { type PageFix, parseTurns, TURN_BATCH, turnRequest } from "./turn";

/**
 * What is the same for every set of pages a student brings, whether they
 * are a paper (./papers.ts) or a mark scheme (./schemes.ts): the pages are
 * counted against the day, each comes as a form with the page and its ruled
 * copy, and before any is sent the browser asks which way up they are.
 */

/** The largest small copy taken for the turning question. The browser sends about 40 KB; this is a guard. */
export const MAX_SMALL_BYTES = 400 * 1024;

/** A side of a page in pixels. The browser sends pages no larger than 1600; this is a guard. */
const MAX_SIDE = 10000;

/**
 * Takes `pages` from what the student may bring today, or says which limit
 * is in the way (docs/decisions.md: "一次能带多少页、一天能带多少页各有一个上限").
 */
export async function takePages(
  db: Database,
  user: Caller,
  pages: number,
  limits: Config["upload"],
  now: () => Date,
): Promise<"taken" | "too_many_pages" | "day_full"> {
  if (pages > limits.maxPagesPerUpload) return "too_many_pages";
  // The check and the count are one statement, so two uploads starting
  // together cannot both take the last pages of the day.
  const counted = await db.query(
    `INSERT INTO page_days (user_id, day, pages) VALUES (?, ?, ?)
     ON CONFLICT (user_id, day) DO UPDATE SET pages = pages + excluded.pages
       WHERE pages + excluded.pages <= ?
     RETURNING pages`,
    [user.userId, localDay(now(), user.timezone), pages, limits.maxPagesPerDay],
  );
  return counted.rows.length === 0 ? "day_full" : "taken";
}

export interface PageUpload {
  page: Uint8Array;
  pageType: ImageType;
  ruled: Uint8Array;
  ruledType: ImageType;
  /** Pixels of the page image, without the ruler. */
  width: number;
  height: number;
}

/**
 * Reads one page as the browser sends it: a form with `page` (the page as
 * brought), `ruled` (the same page with the ruler) and the page's `width`
 * and `height` in pixels.
 */
export async function readPageUpload(
  form: FormData | null,
  maxImageBytes: number,
): Promise<PageUpload | "not_a_page" | "too_large"> {
  const page = form?.get("page");
  const ruled = form?.get("ruled");
  if (!form || !page || !ruled || typeof page === "string" || typeof ruled === "string") {
    return "not_a_page";
  }
  const width = Number(form.get("width"));
  const height = Number(form.get("height"));
  const whole = (value: number) => Number.isInteger(value) && value >= 1 && value <= MAX_SIDE;
  if (!whole(width) || !whole(height)) return "not_a_page";
  if (page.size > maxImageBytes || ruled.size > maxImageBytes) return "too_large";

  const pageBytes = new Uint8Array(await page.arrayBuffer());
  const ruledBytes = new Uint8Array(await ruled.arrayBuffer());
  const pageType = sniff(pageBytes);
  const ruledType = sniff(ruledBytes);
  if (!pageType || !ruledType) return "not_a_page";
  return { page: pageBytes, pageType, ruled: ruledBytes, ruledType, width, height };
}

/**
 * What each page needs to be put right, asked before any page is sent: a
 * form with one small copy per page, `small-1`, `small-2` and so on. The
 * answer gives, for each page sent, how far it has been turned clockwise
 * and, when they could be found, the corners of the sheet (./turn.ts).
 */
export async function askTurns(
  deps: { entry: ModelEntry; turning: string },
  user: Caller,
  form: FormData | null,
  pageCount: number,
): Promise<{ pages: Record<number, PageFix> } | "not_a_page" | "too_large" | "read_failed"> {
  if (!form) return "not_a_page";
  const copies: { number: number; mediaType: ImageType; data: Uint8Array }[] = [];
  for (let number = 1; number <= pageCount; number++) {
    const small = form.get(`small-${number}`);
    if (!small || typeof small === "string") continue;
    if (small.size > MAX_SMALL_BYTES) return "too_large";
    const data = new Uint8Array(await small.arrayBuffer());
    const mediaType = sniff(data);
    if (!mediaType) return "not_a_page";
    copies.push({ number, mediaType, data });
  }
  if (copies.length === 0) return "not_a_page";

  // A few calls side by side, each with as many pages as were measured to a call.
  const batches: (typeof copies)[] = [];
  for (let start = 0; start < copies.length; start += TURN_BATCH) {
    batches.push(copies.slice(start, start + TURN_BATCH));
  }
  try {
    const answers = await Promise.all(
      batches.map(async (batch) => {
        let answer = "";
        const events = deps.entry.stream(user, {
          purpose: "turn",
          prepared: false,
          request: turnRequest(deps.turning, batch),
        });
        for await (const event of events) {
          if (event.type === "text") answer += event.text;
        }
        const fixes = parseTurns(answer, batch.length);
        if (!fixes) throw new Error("The reply about the pages' way up and corners could not be read.");
        return fixes;
      }),
    );
    const pages: Record<number, PageFix> = {};
    answers.flat().forEach((fix, index) => {
      pages[(copies[index] as (typeof copies)[number]).number] = fix;
    });
    return { pages };
  } catch (error) {
    // The entry point has recorded a failed call. The browser carries on
    // with the pages as they came: pages that arrive are worth more than
    // pages held back until every one is surely upright.
    console.error("could not find the pages' way up and corners", error);
    return "read_failed";
  }
}
