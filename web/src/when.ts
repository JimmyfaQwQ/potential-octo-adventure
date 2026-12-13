/**
 * How the site says when something happened (docs/decisions.md: "日期写成具体
 * 日期或“三周”这样的说法"). A day is named so that it means one day: never a
 * countdown, and never "5 days ago".
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** The boards write a number of weeks as a word ("three weeks ago"). */
const WEEKS = ["two", "three", "four", "five", "six", "seven", "eight"];

/** How many midnights lie between then and now, by this device's clock. */
function daysSince(time: number, now: Date): number {
  const then = new Date(time);
  const from = new Date(then.getFullYear(), then.getMonth(), then.getDate()).getTime();
  const to = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((to - from) / DAY_MS);
}

/** "7 December", with the year when it is not this year. */
export function dateOf(time: number, now = new Date()): string {
  const date = new Date(time);
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: sameYear ? undefined : "numeric",
  });
}

/**
 * "7 December at 14:05": the day and the time, for names a screen reader
 * says. Without the time, every question brought on one day would be
 * announced the same.
 */
export function momentOf(time: number): string {
  const clock = new Date(time).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return `${dateOf(time)} at ${clock}`;
}

/**
 * The day something happened, to go after "on" (boards: DeskAgain, "Skipped
 * on Tuesday"; PracticeReturn, "Left here on Tuesday."): the weekday while
 * that names one day only, which is for six days, then the date. Null when
 * it was today, which each sentence says in its own way.
 */
export function dayOf(time: number, now = new Date()): string | null {
  const days = daysSince(time, now);
  if (days <= 0) return null;
  if (days <= 6) return new Date(time).toLocaleDateString("en-GB", { weekday: "long" });
  return dateOf(time, now);
}

/**
 * How long ago, as the desk's "Earlier" says it (boards: PracticeHome,
 * "Monday", "Last week"; DeskAgain, "three weeks ago"): the weekday, then
 * "last week", then a number of weeks in words, and after eight weeks the
 * date. In lower case except for a weekday, to follow other words; alone,
 * the caller gives it a capital. Null when it was today.
 */
export function agoOf(time: number, now = new Date()): string | null {
  const days = daysSince(time, now);
  if (days <= 0) return null;
  if (days <= 6) return new Date(time).toLocaleDateString("en-GB", { weekday: "long" });
  if (days < 14) return "last week";
  const weeks = WEEKS[Math.floor(days / 7) - 2];
  return weeks ? `${weeks} weeks ago` : dateOf(time, now);
}
