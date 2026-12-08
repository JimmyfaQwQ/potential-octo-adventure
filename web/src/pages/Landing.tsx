import { Link } from "react-router";
import { PRODUCT_NAME, SOURCE_URL } from "../config";
import { fromBoards as practiceCopy } from "../copy/practice";
import { fromBoards } from "../copy/sign-in";
import { usePageTitle } from "../page-title";
import "./Landing.css";

const copy = fromBoards.landing;

/**
 * Board: Landing ("Arriving 1: before signing in"), as redrawn on 2026-12-08.
 *
 * The page has to say what the violet dot is. On the left the companion says
 * it in one sentence; on the right is a still of the question page, so the
 * way the site is used is shown and not listed. The board before this one had
 * three steps under the sentence, which read like a manual for a tool.
 *
 * There is one thing to do here, Start, and one button for it. New and
 * returning students sign in the same way (an email, then a code), so the
 * board's second way in, "I've been here before", led to the same page and
 * is gone. The button is under the lead; Landing.css says why it is there.
 *
 * The page does not say that the companion gives no marks and no answers.
 * Those are rules it keeps, not a reason to come here; they belong on the
 * companion's own page (board: AboutCompanion).
 *
 * Difference from the board: the footer link "See where the money goes" is
 * left out, because the first milestone has no ledger page.
 */
export function Landing() {
  usePageTitle();
  return (
    <div className="landing">
      <header className="landing-header">
        <span className="landing-name">{PRODUCT_NAME}</span>
      </header>
      <main className="landing-main">
        <div className="landing-top">
          <div className="landing-said">
            <span aria-hidden="true" className="companion-dot landing-dot" />
            <h1 className="landing-headline">{copy.headline}</h1>
            <p className="landing-lead">{copy.lead}</p>
            <Link className="button-primary landing-start" to="/sign-in">
              {copy.start}
            </Link>
          </div>
          <Still />
        </div>
        <p className="landing-footer">
          {copy.footer} <a href={SOURCE_URL}>{copy.openSource}</a>
        </p>
      </main>
    </div>
  );
}

/**
 * A picture of the question page made of text: the question, three lines of
 * working, one note, and the companion's card in its corner. It is hidden
 * from screen readers because it is an example, and read aloud it would
 * sound like something the companion is saying to the visitor.
 */
function Still() {
  const still = copy.still;
  return (
    <div aria-hidden="true" className="landing-still">
      <div className="landing-still-paper paper">
        <div className="landing-still-lines">
          {still.lines.map((line, index) => (
            <div className="landing-still-line" key={line}>
              <span>{line}</span>
              {index === 0 && <span className="landing-still-note">{still.note}</span>}
            </div>
          ))}
        </div>
      </div>
      <div className="landing-still-question">{still.question}</div>
      <div className="landing-still-card">
        <div className="landing-still-said">
          <span className="companion-dot landing-still-dot" />
          <p>{still.said}</p>
        </div>
        <p>
          {practiceCopy.oneThingToTry} {still.toTry}
        </p>
      </div>
    </div>
  );
}
