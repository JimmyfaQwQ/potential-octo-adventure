/**
 * Sends the pages of a paper, one at a time, and lets a page watch how far
 * it has got.
 *
 * The desk starts a paper and moves on to the paper's own page at once, so
 * the sending cannot belong to either page: it lives here, for as long as
 * this tab is open. The chosen files stay in memory until every page has
 * arrived, so that a page that failed can be sent again
 * (docs/spec.md, "出错时"). After a reload they are gone; the paper's page
 * then only offers to carry on with what arrived.
 */
import { useSyncExternalStore } from "react";
import { bringPage, type Source } from "./pages";

export interface Sending {
  total: number;
  /** The pages that have arrived, in the order they did. */
  arrived: number[];
  /** The pages that were tried and did not arrive. */
  failed: number[];
  /** The page being drawn or sent now, or null when nothing is going out. */
  current: number | null;
}

interface Entry {
  sources: Source[];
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

async function sendOne(id: string, sources: Source[], number: number): Promise<boolean> {
  try {
    const page = await bringPage(sources, number);
    const form = new FormData();
    form.set("page", page.page, "page.jpg");
    form.set("ruled", page.ruled, "ruled.jpg");
    form.set("width", String(page.width));
    form.set("height", String(page.height));
    // The body is a form with files, so this call does not go through the typed client.
    const response = await fetch(`/api/papers/${id}/pages/${number}`, { method: "PUT", body: form });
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
    const ok = await sendOne(id, entry.sources, number);
    update(id, (state) =>
      ok
        ? { ...state, arrived: [...state.arrived, number] }
        : { ...state, failed: [...state.failed, number] },
    );
  }
  update(id, (state) => ({ ...state, current: null }));
  // Every page is in: the files are no longer needed.
  if (entry.state.arrived.length === entry.state.total) entry.sources = [];
}

/** Starts sending every page of a paper that was just created. */
export function startSending(id: string, sources: Source[]) {
  const total = sources.reduce((sum, source) => sum + source.pages, 0);
  papers.set(id, { sources, state: { total, arrived: [], failed: [], current: null } });
  void run(
    id,
    Array.from({ length: total }, (_, index) => index + 1),
  );
}

/** "Send them again": the pages that did not arrive, in order. */
export function sendAgain(id: string) {
  const entry = papers.get(id);
  if (!entry || entry.state.current !== null) return;
  void run(
    id,
    [...entry.state.failed].sort((a, b) => a - b),
  );
}

/** Whether this tab still holds the files of a paper, so that its missing pages can be sent again. */
export function canSendAgain(id: string): boolean {
  return (papers.get(id)?.sources.length ?? 0) > 0;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** How the sending of a paper stands, or undefined when this tab is not sending it. */
export function useSending(id: string | undefined): Sending | undefined {
  return useSyncExternalStore(subscribe, () => (id ? papers.get(id)?.state : undefined));
}
