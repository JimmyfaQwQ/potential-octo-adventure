import { WHOLE_QUESTION } from "./parts";

/**
 * The topics of a question as they are kept with it
 * (migrations/0019_question_topics.sql): a part's label to a topic's id, and
 * a question without parts under "".
 */
export type QuestionTopics = Record<string, string>;

/** The topics kept for a question; empty when none have been read. */
export function storedTopics(json: string | null): QuestionTopics {
  if (json === null) return {};
  try {
    const parsed: unknown = JSON.parse(json);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
    );
  } catch {
    return {};
  }
}

/**
 * The topic of the part the student is on. Without a part to go by, a
 * question that is on one topic throughout still has an answer; one whose
 * parts are on different topics has none, because a guess would send the
 * student to a page about something else.
 *
 * web/src/topics.ts has the same rule for the page.
 */
export function topicOfPart(topics: QuestionTopics, part: string | null): string | null {
  const own = part === null ? undefined : topics[part];
  if (own) return own;
  const all = new Set(Object.values(topics));
  return all.size === 1 ? (topics[WHOLE_QUESTION] ?? [...all][0] ?? null) : null;
}
