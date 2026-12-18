/**
 * "Show my working": sends the page to the companion and reads its answer as
 * it arrives (docs/spec.md, "等待": "第一句先出现，批注逐条落下，学生可以取消").
 */
import { type FeedbackLine, parseFeedback, shapeOf } from "worker/src/app/feedback-format";
import type { LookBefore, LookEvent } from "worker/src/app/look";

export type LookResult =
  /** The answer is whole. `near`: the site's heads-up is due. `reached`: that was today's last look. */
  | { kind: "done"; near: boolean; reached: boolean }
  /** The companion could not finish. This look did not count. */
  | { kind: "failed" }
  /** Today's looks are used up. */
  | { kind: "ceiling" }
  | { kind: "cancelled" };

/**
 * Sends the page image, or for working on paper asks for a look at the
 * photos that were brought, and calls `onAnswer` with the whole answer so
 * far each time more of it arrives. Aborting `signal` is the student
 * pressing Cancel.
 *
 * `before` goes along when the companion has looked at this page before:
 * what it said then and which lines changed since. `part` is the part of
 * the question the student is on, when the question has parts. `earlier`
 * goes along on a new try at the question, when the try before it was
 * written on screen: the backend shows it to the companion too.
 */
export interface EarlierForLook {
  /** That try's page, drawn without line numbers. */
  page: Blob;
  /** What the companion last said about it, or null when it never looked. */
  said: string | null;
}

export async function look(
  questionId: string,
  image: Blob | "paper",
  before: LookBefore | null,
  part: string | undefined,
  signal: AbortSignal,
  onAnswer: (answerSoFar: string) => void,
  earlier?: EarlierForLook | null,
): Promise<LookResult> {
  try {
    const body = new FormData();
    // Working on paper: the backend has the photos, and is asked to show the companion those.
    if (image === "paper") body.set("paper", "1");
    else body.set("page", image);
    if (before) body.set("before", JSON.stringify(before));
    if (part) body.set("part", part);
    if (earlier) {
      body.set("earlier", earlier.page);
      if (earlier.said) body.set("earlierSaid", earlier.said);
    }
    const response = await fetch(`/api/questions/${questionId}/look`, { method: "POST", body, signal });
    if (response.status === 429) return { kind: "ceiling" };
    if (!response.ok || !response.body) return { kind: "failed" };

    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let unread = "";
    let answer = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      unread += value;
      const lines = unread.split("\n");
      unread = lines.pop() ?? "";
      for (const line of lines) {
        if (line === "") continue;
        const event = JSON.parse(line) as LookEvent;
        if (event.type === "text") {
          answer += event.text;
          onAnswer(answer);
        } else if (event.type === "done") {
          return { kind: "done", near: event.near, reached: event.reached };
        } else {
          return { kind: "failed" };
        }
      }
    }
    // The connection closed before the answer was whole.
    return { kind: "failed" };
  } catch {
    return signal.aborted ? { kind: "cancelled" } : { kind: "failed" };
  }
}

export interface AnswerSoFar {
  /** The lines that have arrived. While `whole` is false the last one may still be growing. */
  lines: FeedbackLine[];
  /** Which reply this is, once that can be told; null for an answer that does not follow the format. */
  shape: ReturnType<typeof shapeOf>;
}

/**
 * Reads an answer that may still be arriving. A note is held back until its
 * line has ended, so that it is not placed beside a line and then moved; a
 * sentence is shown as it grows.
 */
export function readAnswer(answer: string, whole: boolean): AnswerSoFar {
  const parsed = parseFeedback(answer);
  const lines = [...parsed.lines];
  if (!whole && !answer.endsWith("\n") && lines.at(-1)?.tag === "note") lines.pop();
  return { lines, shape: shapeOf(parsed) };
}
