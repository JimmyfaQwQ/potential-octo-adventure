import { type ChangeEvent, useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { api } from "../api";
import { SiteNote } from "../components/SiteNote";
import { PRODUCT_NAME } from "../config";
import { drafts, firstMilestone, fromBoards } from "../copy/desk";
import { fromBoards as signInCopy } from "../copy/sign-in";
import { NotAnImage, prepareImage } from "../prepare-image";
import { useSession } from "../session";
import "./Desk.css";

// The boards' own sentences come back when whole papers and mark schemes can be brought.
const copy = { ...fromBoards.desk, ...firstMilestone.desk };

interface DeskQuestion {
  id: string;
  createdAt: number;
}

/** "7 December", with the year when it is not this year. Never a countdown. */
function dateOf(time: number): string {
  const date = new Date(time);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: sameYear ? undefined : "numeric",
  });
}

/**
 * Board: PracticeHome ("Practice: your desk"), cut down to the first
 * milestone: one upload door and the list "On your desk".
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
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string>();
  const [confirming, setConfirming] = useState<string>();
  const picker = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const response = await api.questions.$get();
    if (response.ok) setQuestions((await response.json()).questions);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function bring(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ""; // so choosing the same file again still fires
    if (!file) return;

    setBusy(true);
    setNote(undefined);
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

  async function remove(id: string) {
    setBusy(true);
    setNote(undefined);
    try {
      const response = await api.questions[":id"].$delete({ param: { id } });
      if (!response.ok && response.status !== 404) throw new Error("delete failed");
      setQuestions((current) => current?.filter((question) => question.id !== id));
    } catch {
      setNote(drafts.deleteFailed);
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
            <input ref={picker} type="file" accept="image/*" hidden onChange={bring} />
          </div>
          {note && <SiteNote>{note}</SiteNote>}
        </section>

        {questions && questions.length > 0 && (
          <section className="desk-list" aria-labelledby="on-your-desk">
            <h2 className="desk-list-title" id="on-your-desk">
              {copy.onYourDesk}
            </h2>
            {questions.map((question) =>
              confirming === question.id ? (
                <div
                  className="desk-confirm"
                  role="alertdialog"
                  aria-labelledby="delete-title"
                  key={question.id}
                >
                  <h3 className="desk-confirm-title" id="delete-title">
                    {drafts.deleteTitle}
                  </h3>
                  <p className="desk-confirm-text">
                    {drafts.deleteWhat} {fromBoards.goneForGood}
                  </p>
                  <div className="desk-confirm-actions">
                    <button
                      className="button-quiet"
                      type="button"
                      // The safe choice takes focus when the question appears.
                      ref={(button) => button?.focus()}
                      onClick={() => setConfirming(undefined)}
                    >
                      {fromBoards.keepIt}
                    </button>
                    <button
                      className="button-quiet"
                      type="button"
                      disabled={busy}
                      onClick={() => void remove(question.id)}
                    >
                      {drafts.deleteConfirm}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="desk-row" key={question.id}>
                  <Link
                    className="desk-row-open"
                    to={`/questions/${question.id}`}
                    aria-label={drafts.rowLabel(dateOf(question.createdAt))}
                  >
                    <img
                      className="desk-row-photo"
                      src={`/api/questions/${question.id}/image`}
                      alt=""
                      loading="lazy"
                    />
                    <span className="desk-row-date">{dateOf(question.createdAt)}</span>
                  </Link>
                  <button className="link-quiet" type="button" onClick={() => setConfirming(question.id)}>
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
