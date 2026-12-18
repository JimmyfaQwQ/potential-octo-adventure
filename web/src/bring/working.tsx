/**
 * Bringing photos of a question's working (docs/milestones.md, step four:
 * "作答的照片从做题页传上来").
 *
 * The student chooses photos or a PDF on the question's page and stays
 * there. The pages are got ready and sent as a paper's are (./sending.ts):
 * turned upright, photos pulled flat, each with the copy the companion is
 * shown. The chosen photos are on the page at once, before any has arrived
 * (board: PaperReading, "the photo shows at once"), and when the pages are
 * in the page is told, so that it can ask the companion to look.
 */
import { type ChangeEvent, type ReactNode, useEffect, useRef, useState } from "react";
import type { WorkingView } from "worker/src/app/working-store";
import { api } from "../api";
import { drafts as deskDrafts } from "../copy/desk";
import { drafts } from "../copy/practice";
import { CannotOpen, openFiles } from "./pages";
import { startSendingWorking, useSending, workingSendingId } from "./sending";

export type { WorkingPage, WorkingView } from "worker/src/app/working-store";

export interface BringWorking {
  /** The photos that have arrived, and what the companion last said about them. */
  working: WorkingView;
  /** The companion has just answered about the photos as they are now. */
  answered: (answer: string) => void;
  /**
   * Photos on their way in: the chosen pictures, to show meanwhile, and a
   * line that says how far the sending has got. Null when none are.
   */
  coming: { previews: string[]; line: string } | null;
  /** What the site has to say about the last try to bring photos, if anything. */
  note: string | undefined;
  busy: boolean;
  /** Opens the file chooser for photos that take the place of the ones there are. */
  retake: () => void;
  /** Opens it for photos that follow the ones there are. */
  addPage: () => void;
  /** The file chooser itself, which the page renders once, anywhere. */
  picker: ReactNode;
}

/**
 * `initial` is the question's working as the page heard of it when it
 * opened. `onArrived` is called once photos have come in. `of` says which
 * try the photos are for; while that try is still to be started, on a clean
 * page, `begin` starts it before the first photo goes.
 */
export function useBringWorking(
  questionId: string,
  initial: WorkingView,
  onArrived: () => void,
  of: { tryNumber: number; begin?: () => Promise<boolean> },
): BringWorking {
  const input = useRef<HTMLInputElement>(null);
  /** Whether the photos being chosen replace the ones there are. */
  const replacing = useRef(false);
  const [working, setWorking] = useState(initial);
  const [previews, setPreviews] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string>();
  /** True from the moment photos start out until what arrived has been fetched. */
  const [sent, setSent] = useState(false);
  const sending = useSending(sent ? workingSendingId(questionId) : undefined);
  const going = sending ? sending.preparing || sending.current !== null : false;

  async function chosen(event: ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])];
    event.target.value = ""; // so choosing the same file again still fires
    if (files.length === 0) return;
    const replace = replacing.current;
    setBusy(true);
    setNote(undefined);
    try {
      const sources = await openFiles(files);
      const pages = sources.reduce((sum, source) => sum + source.pages, 0);
      if (of.begin && !(await of.begin())) {
        setNote(deskDrafts.pagesFailed);
        return;
      }
      const response = await api.questions[":id"].working.$post({
        param: { id: questionId },
        json: { pages, replace, try: of.tryNumber },
      });
      if (response.status === 201) {
        const { first } = await response.json();
        // The photos as they were chosen, until they have arrived. A PDF has no picture to show yet.
        setPreviews(
          files.filter((file) => file.type.startsWith("image/")).map((file) => URL.createObjectURL(file)),
        );
        if (replace) setWorking((now) => ({ pages: [], look: now.look && { ...now.look, current: false } }));
        startSendingWorking(questionId, sources, first);
        setSent(true);
      } else if (response.status === 413) {
        const refused = (await response.json()) as { max: number; limit?: number };
        setNote(
          refused.limit !== undefined
            ? drafts.workingFull(refused.limit)
            : deskDrafts.tooManyPages(refused.max),
        );
      } else {
        setNote(response.status === 429 ? deskDrafts.dayFull : deskDrafts.pagesFailed);
      }
    } catch (error) {
      setNote(error instanceof CannotOpen ? deskDrafts.cannotOpen : deskDrafts.pagesFailed);
    } finally {
      setBusy(false);
    }
  }

  // The sending has stopped: ask which photos the question has now. A page
  // that did not arrive is not among them, and the site says so.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `going` turning false is what says the sending stopped
  useEffect(() => {
    if (!sent || !sending || going) return;
    let current = true;
    (async () => {
      let arrived = false;
      try {
        const response = await api.questions[":id"].$get({ param: { id: questionId } });
        if (response.ok) {
          const question = await response.json();
          arrived = question.working.pages.length > 0;
          if (current) setWorking(question.working);
        }
      } catch {
        // The photos are kept on the backend; the page shows them the next time it opens.
      }
      if (!current) return;
      if (sending.arrived.length < sending.total) setNote(deskDrafts.pagesFailed);
      setSent(false);
      setPreviews((urls) => {
        for (const url of urls ?? []) URL.revokeObjectURL(url);
        return null;
      });
      if (arrived && sending.arrived.length > 0) onArrived();
    })();
    return () => {
      current = false;
    };
  }, [sent, going]);

  const choose = (replace: boolean) => {
    replacing.current = replace;
    input.current?.click();
  };

  return {
    working,
    answered: (answer) => setWorking((now) => ({ ...now, look: { answer, current: true } })),
    coming:
      sent && previews
        ? {
            previews,
            line:
              sending && sending.current !== null
                ? deskDrafts.sending(sending.current, sending.total)
                : deskDrafts.preparingPages,
          }
        : null,
    note,
    busy: busy || sent,
    retake: () => choose(true),
    addPage: () => choose(false),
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
