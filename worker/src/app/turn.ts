import type { ModelPart, ModelRequest } from "../ports";

/**
 * Putting the pages of a paper right before it is cut into questions
 * (docs/milestones.md, step two; docs/decisions.md, "推进"): finding which
 * way up each page is, so it can be turned upright, and where the corners of
 * a photographed sheet are, so it can be pulled flat.
 *
 * The model is shown a small copy of every page and says, for each, where
 * its top is and where the sheet's four corners are. The instructions it
 * follows are companion/turning.md. Both were measured before they were
 * built (evals/orient/, evals/corners/): working out the way up in the
 * browser from the pixels costs nothing but is wrong, and sure of itself, on
 * pages with almost nothing on them, where the model was right on every
 * page; and the model's corners put a page's edges within a degree of level
 * on most photos.
 *
 * This file holds what more than one place has to agree on: what the model
 * is sent and how its reply is read. The tests in evals/ use both.
 */

type Image = Extract<ModelPart, { type: "image" }>;

/** How far a page has been turned clockwise from upright. */
export type Turn = 0 | 90 | 180 | 270;

/**
 * The four corners of the sheet in the image, each [x, y] in percent of the
 * image's width and height, in the order top-left, top-right, bottom-right,
 * bottom-left as they lie in the image. A corner may be a little outside it.
 */
export type Corners = [[number, number], [number, number], [number, number], [number, number]];

export interface PageFix {
  turn: Turn;
  /** Null when no corners were given, or what was given is not the outline of a sheet. */
  corners: Corners | null;
}

/**
 * How many pages go to the model in one call. The calls for one paper run
 * side by side, and a call's time is mostly its reply: at 20 pages a call
 * took 8 to 15 s, at 10 about half that, with the answers as good.
 */
export const TURN_BATCH = 10;

/** The first thing the model is sent. The fake model knows this kind of request by it. */
export const TURN_OPENING = "Which way up is each of these pages, and where are its corners?";

/** The limit covers the model's thinking as well as its reply, which is a short line a page. */
export const TURN_MAX_OUTPUT_TOKENS = 8000;

/** Where the top of the page is in the image, and how far the page was turned for it to be there. */
const TURN_OF: Record<string, Turn> = { up: 0, right: 90, down: 180, left: 270 };

/** What the model is sent. `instructions` is companion/turning.md, whole; `pages` are the small copies. */
export function turnRequest(instructions: string, pages: Omit<Image, "type">[]): ModelRequest {
  const content: ModelPart[] = [{ type: "text", text: TURN_OPENING }];
  pages.forEach((page, index) => {
    content.push({ type: "text", text: `Page ${index + 1}:` });
    content.push({ type: "image", ...page });
  });
  return { system: instructions, content, maxOutputTokens: TURN_MAX_OUTPUT_TOKENS };
}

/** How far outside the image a corner may be given. */
const OUTSIDE = 30;
/** A sheet takes up at least this share of the picture it was photographed in. */
const SMALLEST_SHARE = 0.2;
/** No side of a sheet is shorter than this, in percent of the image. */
const SHORTEST_SIDE = 20;

/**
 * The corners as given, or null when they are not the outline of a sheet of
 * paper: not four points, a point far outside the picture, a shape that
 * folds over itself or bulges inward, a sliver, or something tiny. Pulling a
 * page "flat" by such corners would mangle it, and a page left as it came is
 * the smaller harm.
 */
export function readCorners(value: unknown): Corners | null {
  if (!Array.isArray(value) || value.length !== 4) return null;
  const points: [number, number][] = [];
  for (const corner of value) {
    if (!Array.isArray(corner) || corner.length !== 2) return null;
    const [x, y] = corner as unknown[];
    if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y))
      return null;
    if (x < -OUTSIDE || x > 100 + OUTSIDE || y < -OUTSIDE || y > 100 + OUTSIDE) return null;
    points.push([x, y]);
  }
  // Going top-left, top-right, bottom-right, bottom-left, every bend turns the same way.
  let area = 0;
  for (let index = 0; index < 4; index++) {
    const [ax, ay] = points[index] as [number, number];
    const [bx, by] = points[(index + 1) % 4] as [number, number];
    const [cx, cy] = points[(index + 2) % 4] as [number, number];
    const bend = (bx - ax) * (cy - by) - (by - ay) * (cx - bx);
    if (bend <= 0) return null;
    if (Math.hypot(bx - ax, by - ay) < SHORTEST_SIDE) return null;
    area += ax * by - bx * ay;
  }
  if (area / 2 < SMALLEST_SHARE * 100 * 100) return null;
  return points as Corners;
}

/**
 * Reads the model's reply: one entry per page, in order. Returns null when
 * the reply is not the JSON object asked for or does not cover every page.
 * A word for the top that is none of the four counts as "up": a page left as
 * it came is a smaller harm than a page turned on a guess.
 */
export function parseTurns(answer: string, pageCount: number): PageFix[] | null {
  const start = answer.indexOf("{");
  const end = answer.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(answer.slice(start, end + 1));
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const pages = (parsed as Record<string, unknown>).pages;
  if (!Array.isArray(pages) || pages.length !== pageCount) return null;
  return pages.map((page) => {
    const { top, corners } = (typeof page === "object" && page !== null ? page : {}) as Record<
      string,
      unknown
    >;
    return {
      turn: typeof top === "string" ? (TURN_OF[top.trim().toLowerCase()] ?? 0) : 0,
      corners: readCorners(corners),
    };
  });
}
