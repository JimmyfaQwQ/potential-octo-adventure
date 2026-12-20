import { useCallback, useEffect, useRef, useState } from "react";
import type { InkPage, InkViewport } from "../../../core/pkg/ink_core.js";
import { loadInk } from "../ink";
import type { Companion } from "./notes";
import { decodeSavedPage, encodeSavedPage, NewerLayout, type PartsOnPage } from "./saved-page";
import { TypedPage } from "./typed";

/**
 * Opens the page of working that belongs to a question: its ink, its typed
 * lines and what the companion left on it. It keeps the page saved, all
 * three as one piece (./saved-page.ts).
 *
 * "做题过程按题保存" (docs/spec.md): the student never presses Save.
 *
 * - Every change is written to this browser's storage at once, marked as not
 *   yet sent. That copy is what makes a closed tab, a crash or a dropped
 *   connection harmless ("断网：草稿保存在本机").
 * - A moment after the student stops, the page is sent to the backend, and
 *   the local copy is marked as sent.
 * - On opening: if the local copy was never sent, it is the newest and wins;
 *   otherwise the backend's copy is used.
 *
 * A page written by a newer build than this tab's is never saved over. The
 * site was updated while the tab stayed open, so the tab loads itself again
 * once to become that newer build. If it still cannot read the page after
 * that, it opens a blank sheet and keeps it out of both stores: the stored
 * page is whole and a later visit will read it, and what this tab would
 * write in its place is a page without it.
 *
 * Known limit: the same question open on two devices at once. Whichever
 * saves last wins; nothing merges the two (PROGRESS.md, question D8).
 *
 * A question can be tried more than once, and each try has its own page
 * (worker/migrations/0013_tries.sql). Every save says which try it is of,
 * and the backend refuses one for a try the question has moved on from.
 *
 * A try that has not been started yet is a clean page (board: PracticeRedo).
 * It is not asked for from the backend, where its place holds nothing or
 * the try before it. `begin` starts the try, and nothing is sent until it
 * has: the student's first stroke is what starts a try, and a clean page
 * that was only looked at changes nothing.
 */

const SAVE_AFTER_MS = 800;

export interface LocalCopy {
  /** The saved page (./saved-page.ts) in base64. */
  bytes: string;
  /** True until the backend has confirmed it holds these bytes. */
  unsent: boolean;
}

export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  }
  return btoa(binary);
}

export function fromBase64(text: string): Uint8Array {
  return Uint8Array.from(atob(text), (character) => character.charCodeAt(0));
}

export function readLocal(key: string): LocalCopy | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as LocalCopy) : null;
  } catch {
    return null;
  }
}

export function writeLocal(key: string, copy: LocalCopy) {
  try {
    localStorage.setItem(key, JSON.stringify(copy));
  } catch {
    // Private window or full storage: saving to the backend still happens.
  }
}

/**
 * The name of a try's copy in this browser. The first try's copy is under
 * the name every page had before there were tries.
 */
export const localKeyOf = (questionId: string, tryNumber: number) =>
  tryNumber === 1 ? `page:${questionId}` : `page:${questionId}:${tryNumber}`;

/**
 * Loads the tab again so that it becomes the newer build, once for each
 * page in this tab's lifetime. Returns false when that was already tried,
 * or when this browser keeps no note of it.
 */
function reloadOnce(key: string): boolean {
  const note = `reloaded:${key}`;
  try {
    if (sessionStorage.getItem(note)) return false;
    sessionStorage.setItem(note, "1");
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}

export interface OpenInkPage {
  page: InkPage;
  typed: TypedPage;
  /** The companion's notes and whether it has looked before. Change it in place, then call `changed`. */
  companion: Companion;
  /** Which part the student is on and where each part starts on the page. Change it in place, then call `changed`. */
  parts: PartsOnPage;
  view: InkViewport;
  /** Call after the ink, the typing or the companion's notes changed. */
  changed: () => void;
}

export interface InkPageOf {
  /** Which try of the question the page is of, counted from 1. */
  tryNumber: number;
  /**
   * Set while that try has not been started: starts it, and resolves to
   * whether it is started now. It is called before every save until then, so
   * it has to answer the same once the try is started.
   */
  begin?: () => Promise<boolean>;
}

export function useInkPage(questionId: string, { tryNumber, begin }: InkPageOf): OpenInkPage | null {
  return useInkPageAt(
    localKeyOf(questionId, tryNumber),
    `/api/questions/${questionId}/page?try=${tryNumber}`,
    begin,
  );
}

/**
 * A page of ink kept at `url`, with its copy in this browser under
 * `localKey`: a question's page, or a topic's page in the notebook
 * (pages/TopicPage.tsx). The page is fetched from `url` and saved to it
 * with PUT.
 */
export function useInkPageAt(
  localKey: string,
  url: string,
  begin?: () => Promise<boolean>,
): OpenInkPage | null {
  const [open, setOpen] = useState<Omit<OpenInkPage, "changed"> | null>(null);
  const pageRef = useRef<{
    page: InkPage;
    typed: TypedPage;
    companion: Companion;
    parts: PartsOnPage;
  } | null>(null);
  const timer = useRef(0);
  /** Counts changes, so a save that finishes late does not mark newer ink as sent. */
  const version = useRef(0);
  /** True when the stored page is from a newer build: nothing this tab holds may replace it. */
  const frozen = useRef(false);
  /** Read when a save goes out, so that the try having started does not open the page again. */
  const beginRef = useRef(begin);
  beginRef.current = begin;
  /** Whether the try was still to be started when the page was opened: then the backend has no page of it. */
  const clean = useRef(begin !== undefined);

  const send = useCallback(
    async (keepalive = false) => {
      if (!pageRef.current || frozen.current) return;
      // A try that is still to be started is started now. If that did not go
      // through, the page stays in this browser, marked as unsent.
      if (beginRef.current && !(await beginRef.current().catch(() => false))) return;
      const current = pageRef.current;
      if (!current || frozen.current) return;
      const sentVersion = version.current;
      const bytes = encodeSavedPage(
        current.page.toBytes(),
        current.typed.lines,
        current.companion,
        current.parts,
      );
      try {
        const response = await fetch(url, { method: "PUT", body: bytes, keepalive });
        if (response.ok && version.current === sentVersion) {
          writeLocal(localKey, { bytes: toBase64(bytes), unsent: false });
        }
      } catch {
        // Offline: the local copy stays marked as unsent and is sent next time.
      }
    },
    [url, localKey],
  );

  const changed = useCallback(() => {
    const current = pageRef.current;
    if (!current || frozen.current) return;
    version.current += 1;
    const bytes = encodeSavedPage(
      current.page.toBytes(),
      current.typed.lines,
      current.companion,
      current.parts,
    );
    writeLocal(localKey, { bytes: toBase64(bytes), unsent: true });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void send(), SAVE_AFTER_MS);
  }, [localKey, send]);

  useEffect(() => {
    let current = true;
    frozen.current = false;
    (async () => {
      const ink = await loadInk();
      const local = readLocal(localKey);
      let bytes: Uint8Array | null = local?.unsent ? fromBase64(local.bytes) : null;
      if (!bytes && !clean.current) {
        try {
          const response = await fetch(url);
          if (response.status === 200) bytes = new Uint8Array(await response.arrayBuffer());
        } catch {
          // Offline: fall back to whatever this browser last held.
          if (local) bytes = fromBase64(local.bytes);
        }
      }
      let page: InkPage;
      let typed: TypedPage;
      let companion: Companion = { notes: [], looked: false };
      let parts: PartsOnPage = { current: null, marks: [] };
      try {
        const saved = bytes ? decodeSavedPage(bytes) : null;
        page = saved ? ink.InkPage.fromBytes(saved.ink) : new ink.InkPage();
        typed = new TypedPage(saved?.typed);
        if (saved) companion = saved.companion;
        if (saved) parts = saved.parts;
      } catch (error) {
        if (error instanceof NewerLayout) {
          if (reloadOnce(localKey)) return;
          frozen.current = true;
        }
        // Bytes this build cannot read must not block the student from working.
        page = new ink.InkPage();
        typed = new TypedPage();
      }
      if (!current) return;
      pageRef.current = { page, typed, companion, parts };
      setOpen({ page, typed, companion, parts, view: new ink.InkViewport() });
      // A local copy that was never sent is sent now.
      if (local?.unsent && !frozen.current) void send();
    })();

    // Leaving the page: send what the timer has not sent yet.
    const leave = () => {
      if (!frozen.current && readLocal(localKey)?.unsent) void send(true);
    };
    window.addEventListener("pagehide", leave);
    return () => {
      current = false;
      window.removeEventListener("pagehide", leave);
      window.clearTimeout(timer.current);
      leave();
      pageRef.current = null;
    };
  }, [localKey, url, send]);

  return open ? { ...open, changed } : null;
}
