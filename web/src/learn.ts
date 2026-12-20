/**
 * What the pages of Learn share: the shape of an exploration as the backend
 * tells it (worker/src/app/learn.ts), starting one, and the short form of a
 * picture.
 */
import { api } from "./api";
import { drafts } from "./copy/learn";
import { agoOf } from "./when";

export interface Exploration {
  id: string;
  topic: { id: string; name: string };
  total: number;
  /** The question the student is on. Null once the last one is answered. */
  asked: { place: number; question: string; options: string[] } | null;
  answered: number;
  picture: { text: string; basis: string[]; at: number; takenDown: boolean } | null;
}

/** How starting an exploration ended. */
export type Started = { is: "started"; exploration: Exploration } | { is: "enough" } | { is: "failed" };

/**
 * Starts an exploration of a topic: the backend has the companion write the
 * first question, which takes a few seconds. Called from a tap, never from
 * an effect, so that one tap starts one exploration.
 */
export async function startExploring(topic: string): Promise<Started> {
  try {
    const response = await api.learn.explorations.$post({ json: { topic } });
    if (response.status === 429) return { is: "enough" };
    if (!response.ok) return { is: "failed" };
    return { is: "started", exploration: (await response.json()) as Exploration };
  } catch {
    return { is: "failed" };
  }
}

/**
 * The first one or two sentences of a picture, which is how a page shows it
 * where there is little room (docs/spec.md, "学习板块": "每页在 Learn 页露出最近一次
 * 自画像的一两句话"). The companion is asked to make these two carry the
 * picture: what is steady, then what is off.
 */
export function firstSentences(picture: string, count = 2): string {
  return picture
    .split(/(?<=[.!?]["”]?)\s+/)
    .slice(0, count)
    .join(" ");
}

/** When a page was last added to, as the Learn page says it: "Today", "Monday", "Last week". */
export function pageDay(at: number): string {
  const ago = agoOf(at);
  return ago ? `${ago.charAt(0).toUpperCase()}${ago.slice(1)}` : drafts.today;
}
