/**
 * Bringing a mark scheme for a question or for a paper (docs/milestones.md,
 * step three; docs/decisions.md: "评分标准从 'Add the mark scheme' 带进来，一道题上
 * 和一张卷子上各有一个入口；从这个入口带进来的页就当评分标准").
 *
 * The student chooses photos or a PDF where they are, on the question's page
 * or the paper's, and stays there: the pages are got ready and sent exactly
 * as a paper's are (./sending.ts), then read in the background, and the page
 * shows how that stands. This hook holds what both pages share: the file
 * chooser, the sending, asking again while the reading runs, and what to
 * show.
 */
import { type ChangeEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { api } from "../api";
import { drafts as deskDrafts } from "../copy/desk";
import { CannotOpen, openFiles } from "./pages";
import { startSending, useSending } from "./sending";

/** How a mark scheme stands, as the backend tells it (worker/src/app/scheme-store.ts). */
export interface SchemeView {
  id: string;
  state: "arriving" | "reading" | "read" | "none" | "unread";
  pages: number;
}

/** What the page shows about the mark scheme. */
export type SchemePhase =
  /** There is none: the page offers "Add the mark scheme". */
  | { is: "absent" }
  /** Its pages are being got ready or sent; `line` says how far that is. */
  | { is: "sending"; line: string }
  | { is: "reading" }
  | { is: "read"; pages: number }
  /** The marking was not found on the pages: say so, and offer to bring another. */
  | { is: "none" }
  /** The reading did not finish: the site says so and offers another try. */
  | { is: "unread" };

export interface BringScheme {
  phase: SchemePhase;
  /** Opens the file chooser. */
  add: () => void;
  /** "Try again", after a reading that did not finish. */
  retry: () => void;
  busy: boolean;
  /** What the site has to say about the last try to bring one, if anything. */
  note: string | undefined;
  /** The file chooser itself, which the page renders once, anywhere. */
  picker: ReactNode;
}

/** While a mark scheme is read, the page asks again this often. */
const ASK_EVERY_MS = 1500;

/**
 * `scheme` is how the question's or the paper's mark scheme stands, as the
 * page last heard; `reload` asks again, and must keep its identity between
 * renders.
 */
export function useBringScheme(
  target: { questionId: string } | { paperId: string },
  scheme: SchemeView | null | undefined,
  reload: () => unknown,
): BringScheme {
  const input = useRef<HTMLInputElement>(null);
  /** The mark scheme this tab is sending, or has sent and not yet seen read. */
  const [sendingId, setSendingId] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string>();
  const sending = useSending(sendingId);
  const going = sending ? sending.preparing || sending.current !== null : false;

  async function chosen(event: ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])];
    event.target.value = ""; // so choosing the same file again still fires
    if (files.length === 0) return;
    setBusy(true);
    setNote(undefined);
    try {
      const sources = await openFiles(files);
      const pages = sources.reduce((sum, source) => sum + source.pages, 0);
      const response = await api.schemes.$post({ json: { pages, ...target } });
      if (response.status === 201) {
        const { id } = await response.json();
        startSending(id, sources, "/api/schemes");
        setSendingId(id);
      } else if (response.status === 413) {
        setNote(deskDrafts.tooManyPages(((await response.json()) as { max: number }).max));
      } else {
        setNote(response.status === 429 ? deskDrafts.dayFull : deskDrafts.pagesFailed);
      }
    } catch (error) {
      setNote(error instanceof CannotOpen ? deskDrafts.cannotOpen : deskDrafts.pagesFailed);
    } finally {
      setBusy(false);
    }
  }

  // The sending has stopped. Every page in: the reading has started, so ask
  // how it stands. A page missing: the mark scheme is taken back, so that
  // nothing half-brought is left behind, and the site says so.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `going` turning false is what says the sending stopped
  useEffect(() => {
    if (!sendingId || !sending || going) return;
    if (sending.arrived.length === sending.total) {
      void reload();
      return;
    }
    setSendingId(undefined);
    setNote(deskDrafts.pagesFailed);
    api.schemes[":id"]
      .$delete({ param: { id: sendingId } })
      .catch(() => undefined)
      .finally(() => void reload());
  }, [sendingId, going, reload]);

  // What this tab sent counts as on its way until the page has heard of it from the backend.
  const unheard =
    sendingId !== undefined && (going || !scheme || scheme.id !== sendingId || scheme.state === "arriving");
  let phase: SchemePhase;
  if (unheard) {
    phase =
      going && sending
        ? {
            is: "sending",
            line:
              sending.current === null
                ? deskDrafts.preparingPages
                : deskDrafts.sending(sending.current, sending.total),
          }
        : { is: "reading" };
  } else if (!scheme || scheme.state === "arriving") {
    // Pages left on their way by a tab that is gone never arrive: there is no mark scheme.
    phase = { is: "absent" };
  } else if (scheme.state === "read") {
    phase = { is: "read", pages: scheme.pages };
  } else {
    phase = { is: scheme.state };
  }

  const reading = phase.is === "reading";
  useEffect(() => {
    if (!reading) return;
    const timer = window.setInterval(() => void reload(), ASK_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [reading, reload]);

  async function retry() {
    if (!scheme) return;
    setBusy(true);
    try {
      await api.schemes[":id"].read.$post({ param: { id: scheme.id } });
    } catch {
      // The page still says the reading did not finish, and offers the try again.
    } finally {
      await reload();
      setBusy(false);
    }
  }

  return {
    phase,
    add: () => input.current?.click(),
    retry: () => void retry(),
    busy,
    note,
    picker: (
      <input
        ref={input}
        type="file"
        accept="image/*,application/pdf"
        multiple
        hidden
        onChange={(event) => void chosen(event)}
      />
    ),
  };
}
