import { useEffect, useState } from "react";
import { Link } from "react-router";
import { api } from "../api";
import { SiteNote } from "../components/SiteNote";
import { TopBar } from "../components/TopBar";
import { drafts, fromBoards } from "../copy/learn";
import { fromBoards as youCopy } from "../copy/you";
import { firstSentences, pageDay } from "../learn";
import { usePageTitle } from "../page-title";
import "./Learn.css";

/**
 * Board: Learn. The notebook: a way into the syllabus, and the student's
 * pages, one for each topic they have explored, each showing the first
 * sentences of the picture the companion gave last (docs/spec.md, "学习板块").
 * A new student sees the same page with only the way into the syllabus.
 *
 * Left out because their features are not built (docs/milestones.md, step
 * ten): the companion's sentence at the top and "Inspire me" (they need a
 * word for where each topic stands), the suggested topics (where the class
 * is, a question that was brought, a page due another look), and the
 * strange questions.
 */

/** The syllabus and the student's pages, as the backend tells them (worker/src/app/learn.ts). */
export interface LearnData {
  groups: {
    id: string;
    name: string;
    topics: {
      id: string;
      name: string;
      higher: boolean;
      page: boolean;
      parts: { id: string; name: string; page: boolean }[];
    }[];
  }[];
  pages: { topic: string; name: string; picture: string | null; at: number }[];
}

/** Fetches the syllabus and the pages. `attempt` goes up to ask again. */
export function useLearn(attempt = 0): LearnData | "loading" | "failed" {
  const [data, setData] = useState<LearnData | "loading" | "failed">("loading");
  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` is how "Try again" asks once more
  useEffect(() => {
    let current = true;
    setData("loading");
    (async () => {
      try {
        const response = await api.learn.$get();
        if (!response.ok) throw new Error(String(response.status));
        const learn = (await response.json()) as LearnData;
        if (current) setData(learn);
      } catch {
        if (current) setData("failed");
      }
    })();
    return () => {
      current = false;
    };
  }, [attempt]);
  return data;
}

export function Learn() {
  usePageTitle(youCopy.nav.learn);
  const [attempt, setAttempt] = useState(0);
  const data = useLearn(attempt);
  const { learn } = fromBoards;

  return (
    <div className="learn-page">
      <TopBar current="learn" />
      <main className="learn-main">
        {data === "failed" && (
          <SiteNote
            action={
              <button className="button-quiet" type="button" onClick={() => setAttempt((count) => count + 1)}>
                {drafts.tryAgain}
              </button>
            }
          >
            {drafts.openFailed}
          </SiteNote>
        )}
        {typeof data === "object" && (
          <>
            <section className="learn-pick">
              <h1 className="learn-title">{learn.title}</h1>
              <div className="learn-pick-from">{drafts.pickFrom}</div>
              <div className="learn-groups">
                {data.groups.map((group) => (
                  <Link className="learn-pill" key={group.id} to={`/learn/syllabus#${group.id}`}>
                    {group.name}
                  </Link>
                ))}
              </div>
            </section>
            {data.pages.length > 0 && (
              <section className="learn-pages">
                <h2 className="learn-pages-title">{learn.pages}</h2>
                <div className="learn-pages-grid">
                  {data.pages.map((page) => (
                    <Link className="learn-page-card" key={page.topic} to={`/learn/topics/${page.topic}`}>
                      <span className="learn-page-name">{page.name}</span>
                      {page.picture && (
                        <span className="learn-page-picture">{firstSentences(page.picture)}</span>
                      )}
                      <span className="learn-page-day">{pageDay(page.at)}</span>
                    </Link>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
