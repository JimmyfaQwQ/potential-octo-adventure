import { Link } from "react-router";
import { PRODUCT_NAME, SOURCE_URL } from "../config";
import { firstMilestoneSteps, fromBoards } from "../copy/sign-in";
import "./Landing.css";

const copy = fromBoards.landing;

/**
 * Board: Landing ("Arriving 1: before signing in").
 *
 * Differences from the board, all because of what the first milestone leaves
 * out: the footer link "See where the money goes" is gone (no ledger page
 * yet), and the first two steps use the sentences in `firstMilestoneSteps`.
 */
export function Landing() {
  return (
    <div className="landing">
      <header className="landing-header">
        <span className="landing-name">{PRODUCT_NAME}</span>
        <Link className="landing-returning" to="/sign-in">
          {copy.returning}
        </Link>
      </header>
      <main className="landing-main">
        <span aria-hidden="true" className="companion-dot companion-dot-large" />
        <h1 className="landing-headline">{copy.headline}</h1>
        <p className="landing-lead">{copy.lead}</p>
        <div>
          <Link className="button-primary" to="/sign-in">
            {copy.start}
          </Link>
        </div>
        <div className="landing-steps">
          {copy.steps.map((step) => (
            <div className="landing-step" key={step.when}>
              <div className="landing-step-when">{step.when}</div>
              <div className="landing-step-title">{step.title}</div>
              <div className="landing-step-text">{firstMilestoneSteps[step.title] ?? step.text}</div>
            </div>
          ))}
        </div>
        <p className="landing-footer">
          {copy.footer} <a href={SOURCE_URL}>{copy.openSource}</a>
        </p>
      </main>
    </div>
  );
}
