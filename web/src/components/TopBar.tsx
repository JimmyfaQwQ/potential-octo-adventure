import { Link } from "react-router";
import { PRODUCT_NAME } from "../config";
import { fromBoards } from "../copy/you";
import "./TopBar.css";

/**
 * The bar at the top of the pages that are not a question: the product's
 * name, and the way between the desk, the notebook and what the companion
 * knows (boards: PracticeHome, Learn, AboutYou, Settings).
 */
export function TopBar({ current }: { current: "practice" | "learn" | "you" }) {
  const { nav } = fromBoards;
  return (
    <header className="top-bar">
      <span className="top-bar-name">{PRODUCT_NAME}</span>
      <nav className="top-bar-nav" aria-label={nav.label}>
        <Link to="/desk" aria-current={current === "practice" ? "page" : undefined}>
          {nav.practice}
        </Link>
        <Link to="/learn" aria-current={current === "learn" ? "page" : undefined}>
          {nav.learn}
        </Link>
        <Link to="/you" aria-current={current === "you" ? "page" : undefined}>
          {nav.you}
        </Link>
      </nav>
    </header>
  );
}
