import { type ChangeEvent, useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { api } from "../api";
import { CannotOpen, isOnePhoto, openFiles } from "../bring/pages";
import { startSending } from "../bring/sending";
import { SiteNote } from "../components/SiteNote";
import { TopBar } from "../components/TopBar";
import { drafts, fromBoards, stepTwo } from "../copy/desk";
import { usePageTitle } from "../page-title";
import { NotAnImage, prepareImage } from "../prepare-image";
import { agoOf, dateOf, dayOf, momentOf } from "../when";
import "./Desk.css";

// The boards' own title and text come back when working and mark schemes can be brought too.
const copy = { ...fromBoards.desk, ...stepTwo.desk };

/** A row of the desk: a question brought on its own, or a paper. */
interface DeskQuestion {
  id: string;
  createdAt: number;
  /** A question's short name, once it has been read. */
  title?: string | null;
  /** Where a question stands (worker/src/app/questions.ts). */
  skippedAt?: number | null;
  doneAt?: number | null;
  toLookAt?: string | null;
  /** How many times the question has been tried. */
  tries?: number;
  /** From when until when it is back on the desk after its mark scheme was read (worker/src/app/tries-store.ts). */
  back?: { from: number; until: number } | null;
  /** Set when the row is a paper. */
  paper?: {
    /** Null until the paper is kept. */
    name: string | null;
    /** False while the paper is still on its way in or waiting to be checked. */
    kept: boolean;
    pageCount: number;
    questionCount: number;
    /** How many of its questions are done. */
    doneCount: number;
    /** Put away unseen until the student opens it. */
    savedForMock: boolean;
  };
}

/** A skipped question that nobody wrote on for this long moves down to Earlier. */
const LEFT_AFTER_MS = 14 * 24 * 60 * 60 * 1000;

const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/** What a question is called on the desk. */
const nameOf = (question: DeskQuestion) => question.title ?? drafts.rowLabel(dateOf(question.createdAt));

/** The question is back on the desk now: a few days after its mark scheme was read, for two weeks. */
const isBack = (question: DeskQuestion, now: number) =>
  question.back != null && question.back.from <= now && now < question.back.until;

/** When a question went down to Earlier, or null while it is on the desk. */
function earlierSince(question: DeskQuestion, now: number): number | null {
  if (question.paper) return null;
  if (question.doneAt != null) return isBack(question, now) ? null : question.doneAt;
  if (question.skippedAt != null && now - question.skippedAt > LEFT_AFTER_MS) return question.skippedAt;
  return null;
}

/** The line under a question's name on the desk. */
function aboutOf(question: DeskQuestion): string | undefined {
  // On the desk and done: it is back after its mark scheme was read, which was days ago.
  if (question.doneAt != null) return copy.freshTry(dayOf(question.doneAt) ?? drafts.today.toLowerCase());
  if (question.skippedAt != null) {
    const day = dayOf(question.skippedAt);
    return day === null ? drafts.skippedToday : copy.skippedOn(day);
  }
  if (question.toLookAt) return copy.toLookAt(question.toLookAt);
  // A question without a name of its own is already called by the day it was brought.
  return question.title ? dateOf(question.createdAt) : undefined;
}

/** What Earlier says beside a question: how long ago, and for a skipped one that it was left. */
function earlierOf(question: DeskQuestion, since: number): string {
  const ago = agoOf(since);
  if (question.doneAt == null) return copy.leftUnfinished(ago ?? drafts.today.toLowerCase());
  if ((question.tries ?? 1) > 1) return copy.tries(question.tries ?? 1, ago ?? drafts.today.toLowerCase());
  return ago === null ? drafts.today : capital(ago);
}

/**
 * Board: PracticeHome ("Practice: your desk"), cut down to what is built:
 * one upload door and the list "On your desk". One photo is one question
 * and opens at once; several files, or a PDF, are the pages of a paper and
 * go to the paper's own page (PaperPage). A paper is one row here (board:
 * DeskPaper).
 *
 * A question's row is its name and one line about how it stands (boards:
 * PracticeHome, DeskAgain): skipped, something the companion left to look
 * at, or else the day it was brought. A paper's row counts its questions
 * that are done. Under the desk is "Earlier": the questions that are done,
 * and the skipped ones nobody touched for two weeks (docs/spec.md, "卡住了":
 * "两周未动移到“之前的”，标为没做完"). A paper stays on the desk.
 *
 * A question whose mark scheme was read is back on the desk a few days
 * later, once, as "Worth a fresh try" (board: DeskAgain); its row opens a
 * clean page. Left alone for two weeks, it goes back under Earlier. Earlier
 * says how many times a question was tried, when that is more than once.
 *
 * Between the two is "Saved for a mock": papers put away unseen. A row there
 * leads to the card that asks before it opens the paper (./PaperPage.tsx).
 *
 * Left out because their features are not built yet: the QR code, and the
 * section "With your teacher". "Sign out" is on the Settings page.
 */
export function Desk() {
  const navigate = useNavigate();
  const [questions, setQuestions] = useState<DeskQuestion[]>();
  /** The list did not arrive. Without saying so the desk would look empty, as if the questions were gone. */
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string>();
  const [confirming, setConfirming] = useState<string>();
  const picker = useRef<HTMLInputElement>(null);
  usePageTitle(drafts.pageTitle);

  const load = useCallback(async () => {
    try {
      const [alone, papers] = await Promise.all([api.questions.$get(), api.papers.$get()]);
      if (!alone.ok) throw new Error(`questions: ${alone.status}`);
      if (!papers.ok) throw new Error(`papers: ${papers.status}`);
      const rows: DeskQuestion[] = [
        ...(await alone.json()).questions,
        ...(await papers.json()).papers.map(({ id, createdAt, ...paper }) => ({ id, createdAt, paper })),
      ];
      // Newest first, whichever kind.
      setQuestions(rows.sort((a, b) => b.createdAt - a.createdAt));
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function bring(event: ChangeEvent<HTMLInputElement>) {
    const chosen = [...(event.target.files ?? [])];
    event.target.value = ""; // so choosing the same file again still fires
    const file = chosen[0];
    if (!file) return;

    setBusy(true);
    setNote(undefined);
    if (!isOnePhoto(chosen)) {
      await bringPages(chosen);
      setBusy(false);
      return;
    }
    try {
      const photo = await prepareImage(file);
      // The body is the photo itself, so this call does not go through the typed client.
      const response = await fetch("/api/questions", {
        method: "POST",
        headers: { "Content-Type": photo.type },
        body: photo,
      });
      if (response.status === 201) {
        const { id } = (await response.json()) as { id: string };
        // "题目上传后以原图立即打开": straight to the question.
        navigate(`/questions/${id}`);
        return;
      }
      setNote(
        response.status === 413
          ? drafts.tooLarge
          : response.status === 400
            ? drafts.notAnImage
            : drafts.uploadFailed,
      );
    } catch (error) {
      setNote(error instanceof NotAnImage ? drafts.notAnImage : drafts.uploadFailed);
    } finally {
      setBusy(false);
    }
  }

  /** Several files, or a PDF: the pages of a paper. They are sent from the paper's own page. */
  async function bringPages(chosen: File[]) {
    try {
      const sources = await openFiles(chosen);
      const pages = sources.reduce((sum, source) => sum + source.pages, 0);
      const response = await api.papers.$post({ json: { pages } });
      if (response.status === 201) {
        const { id } = await response.json();
        startSending(id, sources);
        navigate(`/papers/${id}`);
        return;
      }
      if (response.status === 413) {
        setNote(drafts.tooManyPages(((await response.json()) as { max: number }).max));
      } else {
        setNote(response.status === 429 ? drafts.dayFull : drafts.pagesFailed);
      }
    } catch (error) {
      setNote(error instanceof CannotOpen ? drafts.cannotOpen : drafts.pagesFailed);
    }
  }

  const listTitle = useRef<HTMLHeadingElement>(null);
  /**
   * Where the focus goes once the question in place is gone, so it does not
   * fall back to the page: that row's Delete after "Keep it", or the list's
   * title (the string "list") after a delete.
   */
  const focusAfter = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (confirming !== undefined || !focusAfter.current) return;
    const target = focusAfter.current;
    focusAfter.current = undefined;
    if (target === "list") listTitle.current?.focus();
    else document.querySelector<HTMLElement>(`[data-delete-for="${target}"]`)?.focus();
  }, [confirming]);

  function keep(id: string) {
    focusAfter.current = id;
    setConfirming(undefined);
  }

  async function remove({ id, paper }: DeskQuestion) {
    focusAfter.current = "list";
    setBusy(true);
    setNote(undefined);
    try {
      const response = paper
        ? await api.papers[":id"].$delete({ param: { id } })
        : await api.questions[":id"].$delete({ param: { id } });
      if (!response.ok && response.status !== 404) throw new Error("delete failed");
      setQuestions((current) => current?.filter((question) => question.id !== id));
    } catch {
      setNote(paper ? drafts.deletePaperFailed : drafts.deleteFailed);
    } finally {
      setConfirming(undefined);
      setBusy(false);
    }
  }

  // Which rows are on the desk, which are saved for a mock, and which are under "Earlier", latest first.
  const now = Date.now();
  const saved = questions?.filter((question) => question.paper?.savedForMock) ?? [];
  const onDesk =
    questions?.filter((question) => !question.paper?.savedForMock && earlierSince(question, now) === null) ??
    [];
  const earlier = (questions ?? [])
    .flatMap((question) => {
      const since = earlierSince(question, now);
      return since === null ? [] : [{ question, since }];
    })
    .sort((a, b) => b.since - a.since);

  /** "Delete this question?", asked in the row's place. */
  const confirm = (question: DeskQuestion) => (
    // A question asked in place, not a dialog: the rest of the desk
    // stays reachable. Escape keeps the question, like "Keep it".
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would add a visible frame the board does not have
    <div
      className="desk-confirm"
      role="group"
      aria-labelledby="delete-title"
      key={question.id}
      onKeyDown={(event) => {
        if (event.key === "Escape") keep(question.id);
      }}
    >
      <h3 className="desk-confirm-title" id="delete-title">
        {question.paper ? drafts.deletePaperTitle : drafts.deleteTitle}
      </h3>
      <p className="desk-confirm-text">
        {question.paper ? drafts.deletePaperWhat : drafts.deleteWhat} {fromBoards.goneForGood}
      </p>
      <div className="desk-confirm-actions">
        <button
          className="button-quiet"
          type="button"
          // The safe choice takes focus when the question appears.
          ref={(button) => button?.focus()}
          onClick={() => keep(question.id)}
        >
          {fromBoards.keepIt}
        </button>
        <button className="button-quiet" type="button" disabled={busy} onClick={() => void remove(question)}>
          {question.paper ? drafts.deletePaperConfirm : drafts.deleteConfirm}
        </button>
      </div>
    </div>
  );

  /** A row's Delete. Every row's button reads "Delete", so its name for a screen reader says which. */
  const deleteButton = (question: DeskQuestion) => (
    <button
      className="link-quiet"
      type="button"
      data-delete-for={question.id}
      aria-label={
        question.paper
          ? drafts.deletePaperLabel(
              question.paper.name ?? fromBoards.cut.defaultName(dateOf(question.createdAt)),
            )
          : question.title
            ? drafts.deletePaperLabel(question.title)
            : drafts.deleteLabel(momentOf(question.createdAt))
      }
      onClick={() => setConfirming(question.id)}
    >
      {drafts.delete}
    </button>
  );

  return (
    <div className="desk">
      <TopBar current="practice" />
      <main className="desk-main">
        <section className="desk-bring">
          <span aria-hidden="true" className="companion-dot desk-dot" />
          <h1 className="desk-title">{copy.title}</h1>
          <p className="desk-text">{copy.text}</p>
          <div>
            <button
              className="button-primary desk-choose"
              type="button"
              disabled={busy}
              aria-busy={busy}
              onClick={() => picker.current?.click()}
            >
              {copy.choose}
            </button>
            <input
              ref={picker}
              type="file"
              accept="image/*,application/pdf"
              multiple
              hidden
              onChange={bring}
            />
          </div>
          {note && <SiteNote>{note}</SiteNote>}
        </section>

        {loadFailed && (
          <SiteNote
            action={
              <button className="button-quiet" type="button" onClick={() => void load()}>
                {drafts.tryAgain}
              </button>
            }
          >
            {drafts.deskFailed}
          </SiteNote>
        )}

        {onDesk.length > 0 && (
          <section className="desk-list" aria-labelledby="on-your-desk">
            <h2 className="desk-list-title" id="on-your-desk" tabIndex={-1} ref={listTitle}>
              {copy.onYourDesk}
            </h2>
            {onDesk.map((question) =>
              confirming === question.id ? (
                confirm(question)
              ) : (
                <div className="desk-row" key={question.id}>
                  {question.paper ? (
                    <Link className="desk-row-open" to={`/papers/${question.id}`}>
                      <span className="desk-row-name">
                        {question.paper.name ?? fromBoards.cut.defaultName(dateOf(question.createdAt))}
                      </span>
                      <span className="desk-row-about">
                        {question.paper.kept
                          ? copy.paperDone(question.paper.doneCount, question.paper.questionCount)
                          : drafts.paperWaiting(question.paper.pageCount)}
                      </span>
                    </Link>
                  ) : (
                    <Link
                      className="desk-row-open"
                      to={
                        question.doneAt != null
                          ? `/questions/${question.id}?again`
                          : `/questions/${question.id}`
                      }
                    >
                      <span className="desk-row-name">{nameOf(question)}</span>
                      {aboutOf(question) && <span className="desk-row-about">{aboutOf(question)}</span>}
                    </Link>
                  )}
                  {deleteButton(question)}
                </div>
              ),
            )}
          </section>
        )}

        {saved.length > 0 && (
          <section className="desk-list" aria-labelledby="saved-for-a-mock">
            <h2 className="desk-list-title" id="saved-for-a-mock">
              {copy.savedForMock}
            </h2>
            {saved.map((question) =>
              confirming === question.id ? (
                confirm(question)
              ) : (
                <div className="desk-row desk-saved-row" key={question.id}>
                  <Link className="desk-saved-open" to={`/papers/${question.id}`}>
                    <span className="desk-saved-name">{question.paper?.name}</span>
                    <span className="desk-row-about">{copy.hiddenUntilOpened}</span>
                  </Link>
                  {deleteButton(question)}
                </div>
              ),
            )}
          </section>
        )}

        {earlier.length > 0 && (
          <section className="desk-earlier" aria-labelledby="earlier">
            <h2 className="desk-list-title" id="earlier">
              {copy.earlier}
            </h2>
            {earlier.map(({ question, since }) =>
              confirming === question.id ? (
                confirm(question)
              ) : (
                <div className="desk-earlier-row" key={question.id}>
                  <Link className="desk-earlier-open" to={`/questions/${question.id}`}>
                    <span className="desk-earlier-name">{nameOf(question)}</span>
                    <span className="desk-earlier-when">{earlierOf(question, since)}</span>
                  </Link>
                  {deleteButton(question)}
                </div>
              ),
            )}
          </section>
        )}
      </main>
    </div>
  );
}
