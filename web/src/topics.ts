/**
 * The topic of the syllabus a question's part is on (docs/milestones.md,
 * step eleven). The backend reads a topic for each part when it reads the
 * parts and tells the page as a part's label to a topic's id; a question
 * without parts has its topic under "".
 */
export type QuestionTopics = Record<string, string>;

/**
 * The topic of the part the student is on, which is where "Explore this
 * concept" leads. Without a part to go by, a question that is on one topic
 * throughout still has an answer; one whose parts are on different topics
 * has none, because a guess would open a page about something else.
 *
 * worker/src/app/question-topics.ts has the same rule for the backend.
 */
export function topicOfPart(topics: QuestionTopics, part: string | null | undefined): string | null {
  const own = part ? topics[part] : undefined;
  if (own) return own;
  const all = new Set(Object.values(topics));
  return all.size === 1 ? ([...all][0] ?? null) : null;
}
