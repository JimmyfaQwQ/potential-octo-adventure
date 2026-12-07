import { useCallback, useEffect, useRef, useState } from "react";
import type { InkPage, InkViewport } from "../../../core/pkg/ink_core.js";
import { InkSurface, type Tool } from "../canvas/InkSurface";
import { linesOf, renderPageImage } from "../canvas/page-image";
import { decodeSavedPage, encodeSavedPage } from "../canvas/saved-page";
import {
  deleteSelection,
  isEmptySelection,
  measured,
  NOTHING_SELECTED,
  type Selection,
  TypedPage,
  undo as undoStep,
} from "../canvas/typed";
import { loadInk } from "../ink";

/**
 * /dev/ink: a page for developers, not for students. It is the ink core and
 * the canvas with nothing around them, to try how writing feels on a real
 * tablet and to export the numbered image the companion would be shown.
 * The text on it is not interface copy. The real page is built in T7.
 *
 * The ink and the typed lines are kept in this browser only, so a reload
 * does not lose them.
 */

const STORE = "dev-ink-page";

/** Window hooks for automated checks, since a script cannot hold a pen. */
declare global {
  interface Window {
    devInk?: {
      page: InkPage;
      refresh: () => void;
      exportImage: () => Promise<Blob | null>;
      renderTyped: typeof renderTyped;
    };
  }
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(text: string): Uint8Array {
  return Uint8Array.from(atob(text), (character) => character.charCodeAt(0));
}

/**
 * Renders lines of text, set in the handwriting font, as a numbered page
 * image, and says which number each line was given. The line-number
 * experiment (evals/line-numbers) uses it to make pages whose content is
 * known, through the same grouping and drawing code as real ink.
 */
async function renderTyped(
  lines: { x: number; y: number; text: string }[],
  fontPixels: number,
): Promise<{ blob: Blob; numbers: number[] } | null> {
  const ink = await loadInk();
  const font = `${fontPixels}px "Caveat Variable", cursive`;
  await document.fonts.load(font);
  const measure = document.createElement("canvas").getContext("2d");
  if (!measure) return null;
  measure.font = font;
  const typed = lines.map((line, index) => ({
    ...line,
    id: index + 1,
    width: measure.measureText(line.text).width,
    height: fontPixels,
    font,
  }));
  const page = new ink.InkPage();
  const image = await renderPageImage(page, { typed });
  if (!image) return null;
  const rects = new Float32Array(
    typed.flatMap((line) => [line.x, line.y, line.x + line.width, line.y + line.height]),
  );
  return { blob: image.blob, numbers: Array.from(page.lineNumbers(rects)) };
}

export function DevInk() {
  const [core, setCore] = useState<{ page: InkPage; typed: TypedPage; view: InkViewport }>();
  const [tool, setTool] = useState<Tool>("pen");
  const [selection, setSelection] = useState<Selection>(NOTHING_SELECTED);
  const [showLines, setShowLines] = useState(false);
  const [revision, setRevision] = useState(0);
  const [pointer, setPointer] = useState("none yet");
  const [counts, setCounts] = useState({ strokes: 0, lines: 0 });
  const coreRef = useRef(core);
  coreRef.current = core;

  useEffect(() => {
    let current = true;
    loadInk().then((ink) => {
      if (!current) return;
      let page: InkPage;
      let typed: TypedPage;
      try {
        const stored = localStorage.getItem(STORE);
        const saved = stored ? decodeSavedPage(fromBase64(stored)) : null;
        page = saved ? ink.InkPage.fromBytes(saved.ink) : new ink.InkPage();
        typed = new TypedPage(saved?.typed);
      } catch {
        page = new ink.InkPage();
        typed = new TypedPage();
      }
      setCore({ page, typed, view: new ink.InkViewport() });
    });
    return () => {
      current = false;
    };
  }, []);

  const changed = useCallback(() => {
    if (!coreRef.current) return;
    const { page, typed } = coreRef.current;
    setCounts({ strokes: page.strokeIds().length, lines: linesOf(page, measured(typed.lines)).length });
    try {
      localStorage.setItem(STORE, toBase64(encodeSavedPage(page.toBytes(), typed.lines)));
    } catch {
      // Private window or full storage: the page still works, it just is not kept.
    }
  }, []);

  /** After a change made here, not by the surface: redraw and recount. */
  const refresh = useCallback(() => {
    setSelection(NOTHING_SELECTED);
    setRevision((value) => value + 1);
    changed();
  }, [changed]);

  const exportImage = useCallback(async () => {
    if (!coreRef.current) return null;
    const { page, typed } = coreRef.current;
    return (await renderPageImage(page, { typed: measured(typed.lines) }))?.blob ?? null;
  }, []);

  useEffect(() => {
    if (!core) return;
    changed();
    window.devInk = { page: core.page, refresh, exportImage, renderTyped };
    return () => {
      window.devInk = undefined;
    };
  }, [core, changed, refresh, exportImage]);

  const undo = useCallback(() => {
    if (coreRef.current && undoStep(coreRef.current.page, coreRef.current.typed)) refresh();
  }, [refresh]);

  const removeSelection = useCallback(() => {
    if (coreRef.current && !isEmptySelection(selection)) {
      deleteSelection(coreRef.current.page, coreRef.current.typed, selection);
      refresh();
    }
  }, [selection, refresh]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Keys typed into a line on the page belong to that line.
      if (event.target instanceof HTMLInputElement) return;
      if ((event.metaKey || event.ctrlKey) && event.key === "z") {
        event.preventDefault();
        undo();
      } else if (event.key === "Backspace" || event.key === "Delete") {
        removeSelection();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, removeSelection]);

  async function download() {
    const blob = await exportImage();
    if (!blob) return;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "page.png";
    link.click();
    URL.revokeObjectURL(link.href);
  }

  function clear() {
    if (!core) return;
    deleteSelection(core.page, core.typed, {
      strokes: Array.from(core.page.strokeIds()),
      typed: core.typed.lines.map((line) => line.id),
    });
    refresh();
  }

  if (!core) return null;

  const tools: Tool[] = ["pen", "eraser", "select"];
  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column" }}>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 8,
          padding: "8px 12px",
          borderBottom: "1px solid var(--color-divider)",
          fontSize: 14,
        }}
      >
        {tools.map((each) => (
          <button
            key={each}
            type="button"
            className="button-quiet"
            aria-pressed={tool === each}
            style={
              tool === each ? { background: "var(--color-text)", color: "var(--color-surface)" } : undefined
            }
            onClick={() => {
              setTool(each);
              if (each !== "select") setSelection(NOTHING_SELECTED);
            }}
          >
            {each}
          </button>
        ))}
        <button type="button" className="button-quiet" onClick={undo}>
          undo
        </button>
        <button
          type="button"
          className="button-quiet"
          onClick={removeSelection}
          disabled={isEmptySelection(selection)}
        >
          delete selection
        </button>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 44 }}>
          <input
            type="checkbox"
            checked={showLines}
            onChange={(event) => setShowLines(event.target.checked)}
          />
          show lines
        </label>
        <button type="button" className="button-quiet" onClick={() => void download()}>
          export numbered image
        </button>
        <button type="button" className="button-quiet" onClick={clear}>
          clear
        </button>
        <span data-testid="dev-ink-status" style={{ color: "var(--color-text-secondary)" }}>
          {counts.strokes} strokes · {counts.lines} lines ·{" "}
          {selection.strokes.length + selection.typed.length} selected · last pointer: {pointer}
        </span>
      </div>
      <div className="paper" style={{ flex: 1, minHeight: 0 }}>
        <InkSurface
          page={core.page}
          typed={core.typed}
          view={core.view}
          tool={tool}
          selection={selection}
          onSelect={setSelection}
          onChange={changed}
          onPointerKind={setPointer}
          showLines={showLines}
          revision={revision}
        />
      </div>
    </div>
  );
}
