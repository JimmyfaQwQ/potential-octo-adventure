import { aboutWorking } from "worker/src/app/feedback-format";
import { type Companion, sentLines } from "../canvas/notes";
import { renderPageImage } from "../canvas/page-image";
import { decodeSavedPage, encodeSavedPage } from "../canvas/saved-page";
import { measured, TypedPage } from "../canvas/typed";
import { fromBase64, localKeyOf, readLocal, toBase64, writeLocal } from "../canvas/useInkPage";
import { loadInk } from "../ink";
import { look, readAnswer } from "../look";
import { notesIn } from "./InkLook";

/**
 * A look at a page of working that is not open on the screen
 * (docs/milestones.md, step nine). After a paper worked straight through,
 * the companion looks at each question in turn: the question's saved page
 * is drawn as it would be for "Show my working", sent the same way, and the
 * companion's notes and its reply are saved back into the page, so that the
 * question opens with them on it (./InkLook.tsx does the same for a page
 * that is open).
 */

export type SavedLook =
  /** The companion replied about the working, and its reply is kept with the page. */
  | "looked"
  /** Nothing is written on the page, or what the companion said was not about working. */
  | "nothing"
  /** Today's looks are used up. */
  | "ceiling"
  | "failed";

export async function lookAtSaved(
  questionId: string,
  tryNumber: number,
  signal: AbortSignal,
): Promise<SavedLook> {
  try {
    const key = localKeyOf(questionId, tryNumber);
    const url = `/api/questions/${questionId}/page?try=${tryNumber}`;
    // As when a page is opened: a copy in this browser that was never sent is the newest.
    const local = readLocal(key);
    let bytes: Uint8Array | null = local?.unsent ? fromBase64(local.bytes) : null;
    if (!bytes) {
      const response = await fetch(url, { signal });
      if (response.status === 204) return "nothing";
      if (!response.ok) return "failed";
      bytes = new Uint8Array(await response.arrayBuffer());
    }
    const saved = decodeSavedPage(bytes);
    const ink = await loadInk();
    const page = ink.InkPage.fromBytes(saved.ink);
    const typed = new TypedPage(saved.typed);
    const image = await renderPageImage(page, { typed: measured(typed.lines) });
    if (!image) return "nothing";
    // The companion's line numbers mean the lines as they are in this image.
    const sent = sentLines(image.lines, typed.lines);

    let answer = "";
    const result = await look(
      questionId,
      image.blob,
      null,
      saved.parts.current ?? undefined,
      signal,
      (soFar) => {
        answer = soFar;
      },
    );
    if (result.kind === "ceiling") return "ceiling";
    if (result.kind !== "done") return "failed";
    const { shape } = readAnswer(answer, true);
    if (shape === null) return "failed";

    const companion: Companion = {
      notes: notesIn(answer, true, sent),
      looked: saved.companion.looked || aboutWorking(shape),
    };
    if (shape !== "safety" && shape !== "empty") companion.last = { answer, lines: sent };
    const next = encodeSavedPage(saved.ink, saved.typed, companion, saved.parts);
    const kept = await fetch(url, { method: "PUT", body: next }).catch(() => null);
    writeLocal(key, { bytes: toBase64(next), unsent: !kept?.ok });
    return aboutWorking(shape) ? "looked" : "nothing";
  } catch {
    return "failed";
  }
}
