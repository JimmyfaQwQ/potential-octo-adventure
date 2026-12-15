import { useCallback, useRef, useState } from "react";
import { api } from "../api";

/**
 * "Skip for now" on the question page (docs/spec.md, "卡住了"; ./Companion.tsx).
 * The question is marked as skipped until the student undoes that or works
 * on it again, by writing on the page or by bringing a photo of their working.
 */
export function useSkip(questionId: string, initial: number | null) {
  const [skippedAt, setSkippedAt] = useState(initial);
  const isSkipped = useRef(skippedAt !== null);
  isSkipped.current = skippedAt !== null;

  /** Marks the question as skipped, or takes the mark off. Resolves to whether that went through. */
  const skip = useCallback(
    async (on: boolean) => {
      try {
        const route = api.questions[":id"].skip;
        if (on) {
          const response = await route.$post({ param: { id: questionId } });
          if (!response.ok) return false;
          setSkippedAt((await response.json()).skippedAt);
        } else {
          const response = await route.$delete({ param: { id: questionId } });
          if (!response.ok) return false;
          setSkippedAt(null);
        }
        return true;
      } catch {
        return false;
      }
    },
    [questionId],
  );

  /**
   * The student worked on a skipped question: it is taken up again. The page
   * says so at once; if the backend did not hear, the question is still
   * marked the next time it is opened, and the next change tells it again.
   */
  const takeUp = useCallback(() => {
    if (!isSkipped.current) return;
    setSkippedAt(null);
    void api.questions[":id"].skip.$delete({ param: { id: questionId } }).catch(() => undefined);
  }, [questionId]);

  return { skippedAt, skip, takeUp };
}
