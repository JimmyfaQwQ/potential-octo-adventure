import { useEffect, useId, useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useParams } from "react-router";
import { api } from "../api";
import { SiteNote } from "../components/SiteNote";
import { drafts, fromBoards } from "../copy/learn";
import { type Exploration, startExploring } from "../learn";
import { usePageTitle } from "../page-title";
import "./Learn.css";

/**
 * Boards: ExploreText and ExploreEnd. One exploration of a topic
 * (docs/spec.md, "探一探"): the companion's questions, one on each screen,
 * each with answers to pick from and room for a sentence; then how the
 * student pictures the topic right now, what that is based on, and the two
 * answers the student can give it. The picture is on the topic's page from
 * the moment it is given. "Looks right" goes to that page; "That's not how
 * I think about it" takes the picture off it.
 *
 * Each question is written by the companion when the one before it is
 * answered, which takes a few seconds. Meanwhile its dot pulses and the
 * answers wait.
 *
 * Left out because their features are not built (docs/milestones.md, step
 * ten): answering by drawing on a scene, the reading links under the
 * picture, "Another way to see it", and the invitation to explore again in
 * a few days.
 */

type Shown =
  | { state: "loading" }
  | { state: "away" }
  | { state: "failed" }
  | { state: "open"; exploration: Exploration };

/** The row of bars and the words beside it that say how far the exploration is. */
function Progress({ exploration }: { exploration: Exploration }) {
  const { explore, end } = fromBoards;
  const { total, asked } = exploration;
  const done = asked === null;
  const filled = done ? total : asked.place;
  return (
    <div className="explore-progress">
      <span>{exploration.topic.name}</span>
      <span
        className="explore-bars"
        role="img"
        aria-label={done ? end.allAnswered(total) : explore.questionOf(filled, total)}
      >
        {Array.from({ length: total }, (_, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the bars are alike and never move
          <span className={index < filled ? "explore-bar explore-bar-done" : "explore-bar"} key={index} />
        ))}
      </span>
      <span>{done ? end.thatsAll(total) : explore.of(filled, total)}</span>
    </div>
  );
}

function Exploring({ first }: { first: Exploration | null }) {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const sentenceId = useId();
  const [shown, setShown] = useState<Shown>(
    first ? { state: "open", exploration: first } : { state: "loading" },
  );
  /** Which answer is picked for the question on the screen. */
  const [picked, setPicked] = useState<number | null>(null);
  const [sentence, setSentence] = useState("");
  /** The companion is writing what comes next. */
  const [waiting, setWaiting] = useState(false);
  const [note, setNote] = useState<string>();
  /** "That's not how I think about it" was said here, before the backend's word of it is back. */
  const [takenDown, setTakenDown] = useState(false);
  const exploration = shown.state === "open" ? shown.exploration : null;
  usePageTitle(exploration?.topic.name);

  useEffect(() => {
    if (first) return;
    let current = true;
    (async () => {
      try {
        const response = await api.learn.explorations[":id"].$get({ param: { id } });
        if (response.status === 404) {
          if (current) setShown({ state: "away" });
          return;
        }
        if (!response.ok) throw new Error(String(response.status));
        const exploration = (await response.json()) as Exploration;
        if (current) setShown({ state: "open", exploration });
      } catch {
        if (current) setShown({ state: "failed" });
      }
    })();
    return () => {
      current = false;
    };
  }, [id, first]);

  /** Sends an answer, and waits for the next question or the picture. Sent again, it only asks the companion again. */
  async function answer(place: number, option: number) {
    setWaiting(true);
    setNote(undefined);
    try {
      const response = await api.learn.explorations[":id"].answers.$post({
        param: { id },
        json: { place, picked: option, sentence: sentence.trim() || undefined },
      });
      if (!response.ok) throw new Error(String(response.status));
      setShown({ state: "open", exploration: (await response.json()) as Exploration });
      setPicked(null);
      setSentence("");
    } catch {
      setNote(drafts.goOnFailed);
    } finally {
      setWaiting(false);
    }
  }

  async function notHow() {
    setNote(undefined);
    setTakenDown(true);
    try {
      const response = await api.learn.explorations[":id"].picture.$delete({ param: { id } });
      if (!response.ok) throw new Error(String(response.status));
    } catch {
      setTakenDown(false);
      setNote(drafts.notSaved);
    }
  }

  async function again(topic: string) {
    setWaiting(true);
    setNote(undefined);
    const started = await startExploring(topic);
    setWaiting(false);
    if (started.is === "started") {
      navigate(`/learn/explore/${started.exploration.id}`, { state: started.exploration });
    } else {
      setNote(started.is === "enough" ? drafts.enoughToday : drafts.startFailed);
    }
  }

  if (shown.state === "away") return <Navigate to="/learn" replace />;
  const { explore, end } = fromBoards;
  const asked = exploration?.asked ?? null;
  const picture = exploration?.picture ?? null;
  const down = takenDown || picture?.takenDown === true;

  return (
    <div className="explore-page">
      <header className="explore-head">
        <Link className="explore-leave" to="/learn">
          {asked || !exploration ? explore.leave : end.close}
        </Link>
        {exploration && <Progress exploration={exploration} />}
      </header>

      {shown.state === "failed" && (
        <main className="explore-main">
          <SiteNote>{drafts.openFailed}</SiteNote>
        </main>
      )}

      {exploration && asked && (
        <main className="explore-main">
          <div className="explore-question">
            <span
              aria-hidden="true"
              className={waiting ? "companion-dot explore-dot learn-thinking" : "companion-dot explore-dot"}
            />
            <h1 className="explore-ask">{asked.question}</h1>
          </div>
          <div className="explore-answers">
            {asked.options.map((option, index) => (
              <button
                className="explore-option"
                type="button"
                // biome-ignore lint/suspicious/noArrayIndexKey: the answers of one question never move
                key={index}
                aria-pressed={picked === index}
                disabled={waiting}
                onClick={() => setPicked(index)}
              >
                {explore.option(String.fromCharCode(65 + index), option)}
              </button>
            ))}
            <label className="explore-sentence-label" htmlFor={sentenceId}>
              {explore.sentence}
            </label>
            <input
              className="explore-sentence"
              id={sentenceId}
              type="text"
              maxLength={300}
              placeholder={explore.why}
              value={sentence}
              disabled={waiting}
              onChange={(event) => setSentence(event.target.value)}
            />
          </div>
          {note && <SiteNote>{note}</SiteNote>}
          <div className="explore-actions">
            <button
              className="explore-next"
              type="button"
              disabled={picked === null || waiting}
              onClick={() => picked !== null && void answer(asked.place, picked)}
            >
              {explore.next}
            </button>
            {waiting && (
              <span className="sr-only" role="status">
                {asked.place === exploration.total ? drafts.picturing : drafts.thinking}
              </span>
            )}
          </div>
        </main>
      )}

      {/* Every question is answered and the picture is not there: writing it failed, and can be asked for again. */}
      {exploration && !asked && !picture && (
        <main className="explore-main">
          <div className="explore-question">
            <span
              aria-hidden="true"
              className={waiting ? "companion-dot explore-dot learn-thinking" : "companion-dot explore-dot"}
            />
            {waiting && (
              <span className="sr-only" role="status">
                {drafts.picturing}
              </span>
            )}
          </div>
          {!waiting && (
            <SiteNote
              action={
                <button
                  className="button-quiet"
                  type="button"
                  onClick={() => void answer(exploration.total, 0)}
                >
                  {drafts.tryAgain}
                </button>
              }
            >
              {drafts.goOnFailed}
            </SiteNote>
          )}
        </main>
      )}

      {exploration && picture && (
        <main className="explore-end">
          <section className="explore-picture">
            {down ? (
              <>
                <div className="explore-picture-head">
                  <span
                    aria-hidden="true"
                    className={
                      waiting ? "companion-dot explore-dot learn-thinking" : "companion-dot explore-dot"
                    }
                  />
                  <p className="explore-taken-down">{drafts.takenDown}</p>
                </div>
                <div className="explore-picture-actions">
                  <button
                    className="explore-next"
                    type="button"
                    disabled={waiting}
                    onClick={() => void again(exploration.topic.id)}
                  >
                    {fromBoards.topic.again}
                  </button>
                  {waiting && (
                    <span className="sr-only" role="status">
                      {drafts.thinking}
                    </span>
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="explore-picture-head">
                  <span aria-hidden="true" className="companion-dot explore-dot" />
                  <h1 className="explore-picture-title">{end.title}</h1>
                </div>
                <p className="explore-picture-text">{picture.text}</p>
                {picture.basis.length > 0 && (
                  <details className="explore-basis">
                    <summary>{end.basedOn}</summary>
                    <ul>
                      {picture.basis.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                  </details>
                )}
                <div className="explore-picture-actions">
                  <Link className="explore-next" to={`/learn/topics/${exploration.topic.id}`}>
                    {end.looksRight}
                  </Link>
                  <button className="explore-not-how" type="button" onClick={() => void notHow()}>
                    {end.notHow}
                  </button>
                </div>
                <p className="explore-saved">{end.saved(exploration.topic.name)}</p>
              </>
            )}
          </section>
          {note && <SiteNote>{note}</SiteNote>}
        </main>
      )}
    </div>
  );
}

/**
 * An exploration's page, new for each exploration: "Explore again" goes
 * from one straight to the next, which must not carry the first one's
 * answers over. The page that started it hands the first question along,
 * so it is not fetched again.
 */
export function Explore() {
  const { id } = useParams();
  const { state } = useLocation();
  const handed = state as Exploration | null;
  return <Exploring key={id} first={handed && handed.id === id ? handed : null} />;
}
