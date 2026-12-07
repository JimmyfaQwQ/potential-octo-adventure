import { useEffect, useState } from "react";
import { api } from "./api";
import { PRODUCT_NAME } from "./config";
import { loadInk } from "./ink";

type Check = "checking" | "ok" | "failed";

/**
 * T1 only: a build check, not a product page.
 *
 * It shows that the three parts are wired together: the page is served by the
 * Worker, the page can call the API, and the page can load the ink core. T4
 * replaces it with the Landing board. The text here is for developers and is
 * not interface copy.
 */
export function App() {
  const [apiCheck, setApiCheck] = useState<Check>("checking");
  const [coreCheck, setCoreCheck] = useState<Check>("checking");
  const [formatVersion, setFormatVersion] = useState<number>();

  useEffect(() => {
    api.health
      .$get()
      .then((response) => response.json())
      .then((body) => setApiCheck(body.ok ? "ok" : "failed"))
      .catch(() => setApiCheck("failed"));

    loadInk()
      .then((ink) => {
        setFormatVersion(ink.formatVersion());
        setCoreCheck("ok");
      })
      .catch(() => setCoreCheck("failed"));
  }, []);

  return (
    <main className="paper" style={{ minHeight: "100%", padding: "48px 56px" }}>
      <h1 style={{ margin: 0, fontSize: 20, fontWeight: 600 }}>{PRODUCT_NAME}</h1>
      <p style={{ color: "var(--color-text-secondary)" }}>Build check. Nothing to use here yet.</p>
      <dl style={{ display: "grid", gridTemplateColumns: "max-content 1fr", gap: "4px 16px", margin: 0 }}>
        <dt>API</dt>
        <dd data-testid="api-check" style={{ margin: 0 }}>
          {apiCheck}
        </dd>
        <dt>Ink core</dt>
        <dd data-testid="core-check" style={{ margin: 0 }}>
          {coreCheck}
          {formatVersion !== undefined && `, stroke format ${formatVersion}`}
        </dd>
      </dl>
      <p style={{ fontFamily: "var(--font-companion)", color: "var(--color-companion-text)" }}>
        Source Serif 4 is loaded.
      </p>
      <p
        style={{ fontFamily: "var(--font-hand)", fontSize: 36, color: "var(--color-student-ink)", margin: 0 }}
      >
        Caveat is loaded.
      </p>
    </main>
  );
}
