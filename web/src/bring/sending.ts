/**
 * Gets the pages of a paper ready and sends them, one at a time, and lets a
 * page watch how far that has got. The pages of a mark scheme go the same
 * way, to their own routes (worker/src/app/schemes.ts), and so do the photos
 * of a question's working (worker/src/app/working.ts), which get their own
 * kind of ruled copy.
 *
 * The desk starts a paper and moves on to the paper's own page at once, so
 * this work cannot belong to either page: it lives here, for as long as this
 * tab is open.
 *
 * Getting ready comes first. Every page is drawn once and kept as a JPEG,
 * and a small copy of each goes to the backend with two questions: which way
 * up is it, and where are the corners of the sheet (worker/src/app/turn.ts).
 * A phone lying flat cannot tell how it is held and a scanner takes a sheet
 * however it is fed, so pages do arrive on their side and upside down; and a
 * photo is never square to the sheet. The ruler and the cutting need a page
 * flat and upright, and only the browser can redraw an image. If the
 * questions cannot be answered the pages go as they came: a paper that
 * arrives is worth more than one held back.
 *
 * Then the pages go out, each photo pulled flat and each page turned upright
 * if it needs it, with its ruled copy. The kept JPEGs stay in memory until every page has arrived, so that
 * a page that failed can be sent again (docs/spec.md, "出错时"). After a
 * reload they are gone; the paper's page then only offers to carry on with
 * what arrived.
 */
import { useSyncExternalStore } from "react";
import { type Corners, fillsImage, flattened } from "./flatten";
import {
  type BroughtPage,
  drawPage,
  isPhoto,
  readyPage,
  readyWorkingPage,
  type Source,
  smallOf,
  type Turn,
  toJpeg,
  upright,
} from "./pages";

export interface Sending {
  total: number;
  /** True while the pages are drawn and their way up is found, before any goes out. */
  preparing: boolean;
  /** The pages that have arrived, in the order they did. */
  arrived: number[];
  /** The pages that were tried and did not arrive. */
  failed: number[];
  /** The page being sent now, or null when none is going out. */
  current: number | null;
}

/** A page as it came, and what it needs: how far to turn it back, and for a photo the sheet's corners. */
interface Kept {
  page: Blob;
  turn: Turn;
  /** Null for a PDF's page, and for a photo whose corners could not be found: it is then not pulled flat. */
  corners: Corners | null;
  photo: boolean;
}

/** Where a set of pages goes, and how each is made ready. */
interface Target {
  /** Asked which way up the pages are and where their corners are. */
  turns: string;
  /** Where page `number` of the set, counted from 1, is put. */
  page: (number: number) => string;
  /** Makes an upright page ready to send, with the ruled copy its reader needs. */
  ready: (page: HTMLCanvasElement) => Promise<BroughtPage>;
}

interface Entry {
  target: Target;
  kept: Map<number, Kept>;
  state: Sending;
}

const papers = new Map<string, Entry>();
const listeners = new Set<() => void>();

function update(id: string, change: (state: Sending) => Sending) {
  const entry = papers.get(id);
  if (!entry) return;
  entry.state = change(entry.state);
  for (const listener of listeners) listener();
}

/** Draws every page once, and asks which way up each one is. */
async function prepare(target: Target, sources: Source[], total: number, kept: Map<number, Kept>) {
  const form = new FormData();
  for (let number = 1; number <= total; number++) {
    try {
      const canvas = await drawPage(sources, number);
      kept.set(number, {
        page: await toJpeg(canvas),
        turn: 0,
        corners: null,
        photo: isPhoto(sources, number),
      });
      form.set(`small-${number}`, await smallOf(canvas), "small.jpg");
    } catch {
      // A page that cannot be drawn is not kept; sending it fails, and it is listed as missing.
    }
  }
  if (kept.size === 0) return;
  try {
    // The body is a form with files, so this call does not go through the typed client.
    const response = await fetch(target.turns, { method: "POST", body: form });
    if (!response.ok) return;
    const { pages } = (await response.json()) as {
      pages: Record<string, { turn: Turn; corners: Corners | null }>;
    };
    for (const [number, fix] of Object.entries(pages)) {
      const page = kept.get(Number(number));
      if (!page) continue;
      page.turn = fix.turn;
      // Only a photo is pulled flat, and only when there is something to pull: a PDF's page is already flat.
      if (page.photo && fix.corners && !fillsImage(fix.corners)) page.corners = fix.corners;
    }
  } catch {
    // No answer: the pages go as they came.
  }
}

async function sendOne(target: Target, kept: Map<number, Kept>, number: number): Promise<boolean> {
  const from = kept.get(number);
  if (!from) return false;
  try {
    const bitmap = await createImageBitmap(from.page);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
    bitmap.close();
    // Flat first, by the corners as they lie in the photo; then upright.
    const flat = from.corners ? flattened(canvas, from.corners) : canvas;
    const page = await target.ready(upright(flat, from.turn));
    const form = new FormData();
    // A page that needed nothing goes as the JPEG already made, not encoded a second time.
    form.set("page", from.turn === 0 && !from.corners ? from.page : page.page, "page.jpg");
    form.set("ruled", page.ruled, "ruled.jpg");
    form.set("width", String(page.width));
    form.set("height", String(page.height));
    const response = await fetch(target.page(number), { method: "PUT", body: form });
    return response.ok;
  } catch {
    return false;
  }
}

async function run(id: string, numbers: number[]) {
  const entry = papers.get(id);
  if (!entry) return;
  for (const number of numbers) {
    update(id, (state) => ({
      ...state,
      current: number,
      failed: state.failed.filter((page) => page !== number),
    }));
    const ok = await sendOne(entry.target, entry.kept, number);
    update(id, (state) =>
      ok
        ? { ...state, arrived: [...state.arrived, number] }
        : { ...state, failed: [...state.failed, number] },
    );
  }
  update(id, (state) => ({ ...state, current: null }));
  // Every page is in: the kept copies are no longer needed.
  if (entry.state.arrived.length === entry.state.total) entry.kept.clear();
}

function start(id: string, sources: Source[], target: Target) {
  const total = sources.reduce((sum, source) => sum + source.pages, 0);
  const kept = new Map<number, Kept>();
  papers.set(id, { target, kept, state: { total, preparing: true, arrived: [], failed: [], current: null } });
  void (async () => {
    await prepare(target, sources, total, kept);
    update(id, (state) => ({ ...state, preparing: false }));
    await run(
      id,
      Array.from({ length: total }, (_, index) => index + 1),
    );
  })();
}

/**
 * Starts getting ready and sending every page of a paper that was just
 * created, or with `base` "/api/schemes" of a mark scheme.
 */
export function startSending(id: string, sources: Source[], base = "/api/papers") {
  start(id, sources, {
    turns: `${base}/${id}/turns`,
    page: (number) => `${base}/${id}/pages/${number}`,
    ready: readyPage,
  });
}

/** What `useSending` is asked for to watch the photos of a question's working go out. */
export const workingSendingId = (questionId: string) => `working:${questionId}`;

/**
 * Starts getting ready and sending photos of a question's working. `first`
 * is the place the first of them takes among the question's pages: 1 when
 * they replace what was there, otherwise the place after the last.
 */
export function startSendingWorking(questionId: string, sources: Source[], first: number) {
  const base = `/api/questions/${questionId}/working`;
  start(workingSendingId(questionId), sources, {
    turns: `${base}/turns`,
    page: (number) => `${base}/pages/${first + number - 1}`,
    ready: readyWorkingPage,
  });
}

/** "Send them again": the pages that did not arrive, in order. */
export function sendAgain(id: string) {
  const entry = papers.get(id);
  if (!entry || entry.state.preparing || entry.state.current !== null) return;
  void run(
    id,
    [...entry.state.failed].sort((a, b) => a - b),
  );
}

/** Whether this tab still holds the pages of a paper, so that its missing ones can be sent again. */
export function canSendAgain(id: string): boolean {
  return (papers.get(id)?.kept.size ?? 0) > 0;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** How the sending of a paper stands, or undefined when this tab is not sending it. */
export function useSending(id: string | undefined): Sending | undefined {
  return useSyncExternalStore(subscribe, () => (id ? papers.get(id)?.state : undefined));
}
