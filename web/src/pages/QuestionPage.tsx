import { useEffect, useState } from "react";
import { Link, Navigate, useParams } from "react-router";
import { api } from "../api";
import { fromBoards } from "../copy/desk";
import "./QuestionPage.css";

const copy = fromBoards.question;

/**
 * Boards: UploadOpen and Practice, so far only their frame: the way back to
 * the desk, the student's own photo of the question on the left, and the
 * dotted scratch paper on the right. Writing on the paper comes in T7 and
 * "Show my working" in T8.
 *
 * Left out because their features are not built yet: the On paper / On
 * screen switch, the formula sheet, "About this kind of question", and the
 * strip that lists what was brought.
 */
export function QuestionPage() {
  const { id = "" } = useParams();
  const [state, setState] = useState<"loading" | "found" | "missing">("loading");

  useEffect(() => {
    let current = true;
    api.questions[":id"]
      .$get({ param: { id } })
      .then((response) => current && setState(response.ok ? "found" : "missing"))
      .catch(() => current && setState("missing"));
    return () => {
      current = false;
    };
  }, [id]);

  // Deleted, someone else's, or never existed: back to the desk.
  if (state === "missing") return <Navigate to="/desk" replace />;

  return (
    <div className="question-page">
      <header className="question-header">
        <Link className="question-back" to="/desk">
          {copy.back}
        </Link>
      </header>
      <div className="question-body">
        <aside className="question-aside">
          <div className="question-card">
            {state === "found" && (
              <img className="question-photo" src={`/api/questions/${id}/image`} alt={copy.photoLabel} />
            )}
          </div>
        </aside>
        <section className="paper question-paper" aria-label="Scratch paper" />
      </div>
    </div>
  );
}
