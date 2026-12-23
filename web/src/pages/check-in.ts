import { CHECK_IN } from "../config";

/**
 * When the companion asks "How's it going?" (docs/spec.md, "伴侣的角落":
 * "由长时间停顿或反复擦除触发"; docs/milestones.md, step twelve). The page
 * decides this by itself: no model is asked.
 */

/**
 * Calls `onPause` once, when the student has gone `ms` without pressing a key
 * or anything on the page. Time with the page hidden does not count: the
 * companion speaks only while the student is there, so the count starts again
 * when they come back. Returns how to stop watching.
 */
export function watchForPause(ms: number, onPause: () => void): () => void {
  let timer: number | undefined;
  const restart = () => {
    window.clearTimeout(timer);
    if (!document.hidden) timer = window.setTimeout(onPause, ms);
  };
  restart();
  window.addEventListener("keydown", restart, true);
  window.addEventListener("pointerdown", restart, true);
  window.addEventListener("pointerup", restart, true);
  document.addEventListener("visibilitychange", restart);
  return () => {
    window.clearTimeout(timer);
    window.removeEventListener("keydown", restart, true);
    window.removeEventListener("pointerdown", restart, true);
    window.removeEventListener("pointerup", restart, true);
    document.removeEventListener("visibilitychange", restart);
  };
}

/** The times the student rubbed something out, with `now` added and those from too long ago left out. */
export function recentErasings(before: readonly number[], now: number): number[] {
  return [...before.filter((time) => now - time < CHECK_IN.erasingWithinMs), now];
}
