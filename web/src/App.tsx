import type { ReactNode } from "react";
import { Navigate, Route, Routes, useParams } from "react-router";
import { AboutYou } from "./pages/AboutYou";
import { BuildCheck } from "./pages/BuildCheck";
import { Desk } from "./pages/Desk";
import { DevInk } from "./pages/DevInk";
import { Landing } from "./pages/Landing";
import { MarkSchemePage } from "./pages/MarkSchemePage";
import { PaperPage } from "./pages/PaperPage";
import { PaperReview } from "./pages/PaperReview";
import { QuestionPage } from "./pages/QuestionPage";
import { Settings } from "./pages/Settings";
import { SignUp } from "./pages/SignUp";
import { SignUpCode } from "./pages/SignUpCode";
import { useSession } from "./session";

/**
 * The pages and who may see them.
 *
 * Signing in comes before anything else (boards, "Arriving"). In the first
 * milestone a signed-in student lands on the desk: the Home pages are not
 * part of it (PROGRESS.md, question A1).
 */

/** For pages only a signed-out visitor should see: a signed-in one goes to the desk. */
function SignedOutOnly({ children }: { children: ReactNode }) {
  const { session } = useSession();
  if (session.state === "loading") return null;
  if (session.state === "signed-in") return <Navigate to="/desk" replace />;
  return children;
}

/** For pages that need a student: a signed-out visitor goes to the front page. */
function SignedInOnly({ children }: { children: ReactNode }) {
  const { session } = useSession();
  if (session.state === "loading") return null;
  if (session.state === "signed-out") return <Navigate to="/" replace />;
  return children;
}

/**
 * A question's page, new for each question: going from one question of a
 * paper straight to the next must not carry the first one's state over.
 */
function QuestionById() {
  const { id } = useParams();
  return <QuestionPage key={id} />;
}

export function App() {
  return (
    <Routes>
      <Route
        path="/"
        element={
          <SignedOutOnly>
            <Landing />
          </SignedOutOnly>
        }
      />
      <Route
        path="/sign-in"
        element={
          <SignedOutOnly>
            <SignUp />
          </SignedOutOnly>
        }
      />
      <Route
        path="/sign-in/code"
        element={
          <SignedOutOnly>
            <SignUpCode />
          </SignedOutOnly>
        }
      />
      <Route
        path="/desk"
        element={
          <SignedInOnly>
            <Desk />
          </SignedInOnly>
        }
      />
      <Route
        path="/questions/:id"
        element={
          <SignedInOnly>
            <QuestionById />
          </SignedInOnly>
        }
      />
      <Route
        path="/questions/:id/mark-scheme"
        element={
          <SignedInOnly>
            <MarkSchemePage />
          </SignedInOnly>
        }
      />
      <Route
        path="/papers/:id"
        element={
          <SignedInOnly>
            <PaperPage />
          </SignedInOnly>
        }
      />
      <Route
        path="/papers/:id/review"
        element={
          <SignedInOnly>
            <PaperReview />
          </SignedInOnly>
        }
      />
      <Route
        path="/you"
        element={
          <SignedInOnly>
            <AboutYou />
          </SignedInOnly>
        }
      />
      <Route
        path="/you/settings"
        element={
          <SignedInOnly>
            <Settings />
          </SignedInOnly>
        }
      />
      <Route path="/build-check" element={<BuildCheck />} />
      <Route path="/dev/ink" element={<DevInk />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
