import { type ChangeEvent, useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { api } from "../api";
import { CannotOpen, isOnePhoto, openFiles } from "../bring/pages";
import { startSending } from "../bring/sending";
import { SiteNote } from "../components/SiteNote";
import { PRODUCT_NAME } from "../config";
import { drafts, fromBoards, stepTwo } from "../copy/desk";
import { fromBoards as signInCopy } from "../copy/sign-in";
import { usePageTitle } from "../page-title";
import { NotAnImage, prepareImage } from "../prepare-image";
import { useSession } from "../session";
import "./Desk.css";

// The boards' own title and text come back when working and mark schemes can be brought too.
const copy = { ...fromBoards.desk, ...stepTwo.desk };

/** A row of the desk: a question brought on its own, or a paper. */
interface DeskQuestion {
  id: string;
  createdAt: number;
  /** Set when the row is a paper. */
  paper?: {
    /** Null until the paper is kept. */
    name: string | null;
    /** False while the paper is still on its way in or waiting to be checked. */
    kept: boolean;
    pageCount: number;
    questionCount: number;
  };
}

/** "7 December", with the year when it is not this year. Never a countdown. */
export function dateOf(time: number): string {
  const date = new Date(time);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: sameYear ? undefined : "numeric",
  });
}

/**
 * "7 December at 14:05": the day and the time, for names a screen reader says.
 * A row shows only the day, and the photo tells a seeing student which
 * question it is; without the time, every question brought on one day would
 * be announced the same.
 */
export function momentOf(time: number): string {
  const clock = new Date(time).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return `${dateOf(time)} at ${clock}`;
}

/**
 * Board: PracticeHome ("Practice: your desk"), cut down to what is built:
 * one upload door and the list "On your desk". One photo is one question
 * and opens at once; several files, or a PDF, are the pages of a paper and
 * go to the paper's own page (PaperPage). A paper is one row here (board:
 * DeskPaper), with its name and how many questions it has.
 *
 * Left out because their features are not built yet: the Practice / Learn /
 * You navigation, the QR code, and the sections "With your teacher", "Saved
 * for a mock" and "Earlier". A row shows the photo and the day it was
 * brought, because nothing reads a question's title yet (PROGRESS.md, A3).
 * "Sign out" sits in the header until there is a Settings page (E2).
 */
export function Desk() {
  const navigate = useNavigate();
  const { signOut } = useSession();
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

  return (
    <div className="desk">
      <header className="desk-header">
        <span className="desk-name">{PRODUCT_NAME}</span>
        <button className="link-quiet" type="button" onClick={() => void signOut()}>
          {signInCopy.signOut}
        </button>
      </header>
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

        {questions && questions.length > 0 && (
          <section className="desk-list" aria-labelledby="on-your-desk">
            <h2 className="desk-list-title" id="on-your-desk" tabIndex={-1} ref={listTitle}>
              {copy.onYourDesk}
            </h2>
            {questions.map((question) =>
              confirming === question.id ? (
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
                    <button
                      className="button-quiet"
                      type="button"
                      disabled={busy}
                      onClick={() => void remove(question)}
                    >
                      {question.paper ? drafts.deletePaperConfirm : drafts.deleteConfirm}
                    </button>
                  </div>
                </div>
              ) : question.paper ? (
                <div className="desk-row" key={question.id}>
                  <Link className="desk-row-open desk-row-paper" to={`/papers/${question.id}`}>
                    <span className="desk-row-name">
                      {question.paper.name ?? fromBoards.cut.defaultName(dateOf(question.createdAt))}
                    </span>
                    <span className="desk-row-about">
                      {question.paper.kept
                        ? drafts.paperQuestions(question.paper.questionCount)
                        : drafts.paperWaiting(question.paper.pageCount)}
                    </span>
                  </Link>
                  <button
                    className="link-quiet"
                    type="button"
                    data-delete-for={question.id}
                    aria-label={drafts.deletePaperLabel(
                      question.paper.name ?? fromBoards.cut.defaultName(dateOf(question.createdAt)),
                    )}
                    onClick={() => setConfirming(question.id)}
                  >
                    {drafts.delete}
                  </button>
                </div>
              ) : (
                <div className="desk-row" key={question.id}>
                  <Link
                    className="desk-row-open"
                    to={`/questions/${question.id}`}
                    aria-label={drafts.rowLabel(momentOf(question.createdAt))}
                  >
                    <img
                      className="desk-row-photo"
                      src={`/api/questions/${question.id}/image`}
                      alt=""
                      loading="lazy"
                    />
                    <span className="desk-row-date">{dateOf(question.createdAt)}</span>
                  </Link>
                  <button
                    className="link-quiet"
                    type="button"
                    data-delete-for={question.id}
                    aria-label={drafts.deleteLabel(momentOf(question.createdAt))}
                    onClick={() => setConfirming(question.id)}
                  >
                    {drafts.delete}
                  </button>
                </div>
              ),
            )}
          </section>
        )}
      </main>
    </div>
  );
}
