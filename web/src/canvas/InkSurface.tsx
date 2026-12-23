import {
  type ChangeEvent as ReactChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import type { InkPage, InkViewport } from "../../../core/pkg/ink_core.js";
import { drawStroke, drawTyped, INK_COLOR, NUMBER_COLOR, RULE_COLOR } from "./draw";
import { linesOf } from "./page-image";
import {
  isEmptySelection,
  measured,
  NOTHING_SELECTED,
  type Selection,
  TYPED_HEIGHT,
  TYPED_SIZE,
  TYPED_STEP,
  type TypedLine,
  type TypedPage,
  type TypedText,
  typedAt,
  typedFontReady,
  typedInLoop,
  typedNear,
  typedWidth,
  wrapPoint,
} from "./typed";

/**
 * The scratch paper: a canvas that shows a page and turns pointer events
 * into ink, and a box that appears where the student types.
 *
 * How input is read (docs/spec.md, "手写画布"):
 * - A pen or a mouse uses the current tool: write, erase, or select.
 * - One finger moves the page; two fingers zoom it. Fingers never write, so
 *   a palm resting on a tablet does not leave marks.
 * - A wheel or trackpad scrolls the page, and pinching (or Ctrl + wheel)
 *   zooms.
 *
 * Typing ("同一张纸接受打字和笔迹"), with the Pen tool:
 * - Press and drag: ink.
 * - A mouse click that does not travel puts a caret there, or in the typed
 *   line that was clicked. Return starts a new line below; clicking
 *   elsewhere, or Escape, ends typing. A line left empty is not kept.
 * - A line that reaches the right edge of the paper on screen breaks at its
 *   last space, and the words after it go to a new line below. The paper
 *   itself has no edge, so the edge is where the student could no longer see
 *   what they type. Lines already typed do not move when the window changes.
 * - A real pen's tap stays a dot, because that is how a decimal point is
 *   written. With "Type only" on, nothing draws, and a tap with a pen or a
 *   mouse puts the caret.
 *
 * The Select tool works on lines, the same lines the companion's numbers
 * use, because a line is what a student means by "this bit":
 * - Press on ink or typed text and drag: that line moves.
 * - Tap ink or typed text: that line is selected.
 * - Drag from empty paper: a loop, for picking part of a line or several.
 * - Tap empty paper: nothing is selected.
 *
 * The core (Rust) owns the ink and the Undo history. The typed lines live in
 * a TypedPage (./typed.ts). This component collects events, asks those two
 * to change, and redraws.
 */

export type Tool = "pen" | "eraser" | "select";

/**
 * Where one part of the question starts on the paper (board: PracticePartB):
 * a small grey label, and for every part after the first a dashed rule
 * across the paper. They are drawn with the ink, so they move and grow with
 * the page, but they are not ink: no tool touches them.
 */
export interface SurfaceMark {
  label: string;
  /** In page units. */
  y: number;
  /** A dashed rule to the right of the label. */
  rule: boolean;
  /** Words shown under the label while nothing is written for this part yet. */
  hint?: string;
}

/** Where a mark's label starts, in page units: in line with the words on an empty paper. */
export const MARK_X = 96;
/** A mark's hint sits this far under its label, in page units. */
const MARK_HINT_DROP = 36;

export interface InkSurfaceProps {
  page: InkPage;
  /** The typed lines of the same page. */
  typed: TypedPage;
  view: InkViewport;
  tool: Tool;
  /** With the Pen tool: draw nothing, and let a tap with a pen or a mouse start typing. */
  typeOnly?: boolean;
  /** What is selected. The parent owns the selection. */
  selection: Selection;
  onSelect: (selection: Selection) => void;
  /** Called after the page's ink or typing changed. */
  onChange: () => void;
  /** One drag of the eraser has rubbed something out. Told once a drag, after the last `onChange` of it. */
  onErased?: () => void;
  /** Called with "pen", "mouse" or "touch" whenever a pointer goes down. */
  onPointerKind?: (kind: string) => void;
  /** Called when the student starts and stops typing a line. */
  onTyping?: (typing: boolean) => void;
  /** What a screen reader calls the box the student types into. */
  typingLabel?: string;
  /** Shown at the top right corner of the selection, for example a Delete button. */
  selectionActions?: ReactNode;
  /** Called on every redraw with the current view, for things that follow the page (the paper's dots). */
  onView?: (view: InkViewport) => void;
  /** Where the question's parts start on this page. Change `revision` after changing them. */
  marks?: readonly SurfaceMark[];
  /** For developers: outline each line and show its number. */
  showLines?: boolean;
  /** Change this to make the surface redraw after the parent changed the page (undo, load). */
  revision: number;
}

/** How close the eraser and a tap must come to a stroke, in screen pixels. */
const ERASER_RADIUS = 10;
const TAP_RADIUS = 8;
/** A press that travels no further than this, in screen pixels, is a tap. */
const TAP_SLOP = 4;
/** A typed line wraps before it comes this close to the right edge of the paper on screen, in screen pixels. */
const WRAP_MARGIN = 32;
/** The space between selected ink and the edge of its highlight, in screen pixels. */
const SELECTION_MARGIN = 6;
/** The highlight behind selected ink: the tint the boards put behind a picked line. */
const SELECTION_COLOR = "#eeebfc";
const LASSO_COLOR = "#5746d9";

type Action =
  | {
      kind: "draw";
      /** False with "Type only": no stroke was started. */
      ink: boolean;
      /** Whether this press puts a caret if it turns out to be a tap. */
      taps: boolean;
      /** A line was being typed when the press began; the press ended it. */
      wasTyping: boolean;
      downX: number;
      downY: number;
      far: boolean;
    }
  | { kind: "erase"; typedBefore: readonly TypedText[]; inkErased: number; erased: boolean }
  | { kind: "lasso"; corners: number[] }
  | { kind: "move"; selection: Selection; fromX: number; fromY: number; dx: number; dy: number }
  | { kind: "pan"; lastX: number; lastY: number }
  | { kind: "pinch"; lastDistance: number; lastX: number; lastY: number };

/** The line being typed. `id` is null until a new line is first kept. */
interface Editing {
  id: number | null;
  x: number;
  y: number;
  text: string;
}

export function InkSurface(props: InkSurfaceProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // Pointer handlers and the draw loop read the latest props through this.
  const latest = useRef(props);
  latest.current = props;

  const action = useRef<Action | null>(null);
  /** The pointer that started the current pen, eraser or select action. */
  const activePointer = useRef<number | null>(null);
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const samples = useRef(new Map<number, Float32Array>());
  /** Where a pen or mouse last was, on screen, to draw the eraser's ring there. */
  const hover = useRef<{ x: number; y: number } | null>(null);
  const frame = useRef(0);

  // The state renders the box; the ref is what handlers and the draw loop
  // read, and what stops one line from being kept twice.
  const [editing, setEditing] = useState<Editing | null>(null);
  const editingRef = useRef<Editing | null>(null);

  /** Puts the typing box over its place on the page, at the page's zoom. */
  const placeEditor = useCallback(() => {
    const input = inputRef.current;
    const edit = editingRef.current;
    if (!input || !edit) return;
    const { view } = latest.current;
    const [left, top] = view.toScreen(edit.x, edit.y) as unknown as [number, number];
    input.style.left = `${left}px`;
    input.style.top = `${top}px`;
    input.style.height = `${TYPED_HEIGHT * view.scale}px`;
    input.style.fontSize = `${TYPED_SIZE * view.scale}px`;
    // Room for the caret and the next letter.
    input.style.width = `${(typedWidth(edit.text) + TYPED_SIZE) * view.scale}px`;
  }, []);

  const draw = useCallback(() => {
    frame.current = 0;
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const { page, typed, view, selection, showLines, tool, onView, marks } = latest.current;
    const typedLines = measured(typed.lines);
    const ratio = window.devicePixelRatio || 1;
    onView?.(view);

    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    const scale = view.scale * ratio;
    context.setTransform(scale, 0, 0, scale, view.offsetX * ratio, view.offsetY * ratio);

    const current = action.current;
    const moving = current?.kind === "move" ? current : null;
    const selected = moving ? moving.selection : selection;

    // The parts' labels go under everything the student wrote.
    if (marks && marks.length > 0) {
      const [right] = view.toPage(canvas.width / ratio, 0) as unknown as [number, number];
      context.textAlign = "left";
      context.textBaseline = "middle";
      for (const mark of marks) {
        context.font = '600 12px "Inter Variable", system-ui, sans-serif';
        context.fillStyle = NUMBER_COLOR;
        context.fillText(mark.label, MARK_X, mark.y);
        if (mark.rule) {
          const from = MARK_X + context.measureText(mark.label).width + 10;
          context.save();
          context.strokeStyle = RULE_COLOR;
          context.lineWidth = 1 / view.scale;
          context.setLineDash([4 / view.scale, 4 / view.scale]);
          context.beginPath();
          context.moveTo(from, mark.y);
          context.lineTo(Math.max(from, right - 56 / view.scale), mark.y);
          context.stroke();
          context.restore();
        }
        if (mark.hint) {
          context.font = '20px "Inter Variable", system-ui, sans-serif';
          context.fillStyle = NUMBER_COLOR;
          context.fillText(mark.hint, MARK_X, mark.y + MARK_HINT_DROP);
        }
      }
    }

    // The highlight goes under the ink.
    const box = boundsOf(page, typedLines, selected);
    if (box) {
      const margin = SELECTION_MARGIN / view.scale;
      context.fillStyle = SELECTION_COLOR;
      context.beginPath();
      context.roundRect(
        box[0] - margin + (moving?.dx ?? 0),
        box[1] - margin + (moving?.dy ?? 0),
        box[2] - box[0] + margin * 2,
        box[3] - box[1] + margin * 2,
        4 / view.scale,
      );
      context.fill();
    }

    context.strokeStyle = INK_COLOR;
    context.fillStyle = INK_COLOR;
    for (const id of page.strokeIds()) {
      let stroke = samples.current.get(id);
      if (!stroke) {
        stroke = page.strokeSamples(id);
        samples.current.set(id, stroke);
      }
      if (moving?.selection.strokes.includes(id)) {
        context.save();
        context.translate(moving.dx, moving.dy);
        drawStroke(context, stroke);
        context.restore();
      } else {
        drawStroke(context, stroke);
      }
    }
    if (current?.kind === "draw" && current.ink) drawStroke(context, page.drawingSamples());

    for (const line of typedLines) {
      // The line being typed is shown by the box the student types into.
      if (line.id === editingRef.current?.id) continue;
      if (moving?.selection.typed.includes(line.id)) {
        context.save();
        context.translate(moving.dx, moving.dy);
        drawTyped(context, line);
        context.restore();
      } else {
        drawTyped(context, line);
      }
    }

    // Thin lines below are one screen pixel wide at any zoom.
    context.lineWidth = 1.5 / view.scale;

    if (current?.kind === "lasso" && current.corners.length >= 4) {
      context.setLineDash([5 / view.scale, 4 / view.scale]);
      context.strokeStyle = LASSO_COLOR;
      context.beginPath();
      context.moveTo(current.corners[0] as number, current.corners[1] as number);
      for (let i = 2; i < current.corners.length; i += 2) {
        context.lineTo(current.corners[i] as number, current.corners[i + 1] as number);
      }
      context.stroke();
      context.setLineDash([]);
    }

    if (showLines) {
      context.lineWidth = 1 / view.scale;
      context.setLineDash([4 / view.scale, 4 / view.scale]);
      context.strokeStyle = NUMBER_COLOR;
      context.font = `500 ${13 / view.scale}px system-ui, sans-serif`;
      context.fillStyle = NUMBER_COLOR;
      context.textAlign = "right";
      context.textBaseline = "middle";
      for (const line of linesOf(page, typedLines)) {
        const [minX, minY, maxX, maxY] = line.rect;
        context.strokeRect(minX, minY, maxX - minX, maxY - minY);
        context.fillText(String(line.number), minX - 8 / view.scale, (minY + maxY) / 2);
      }
      context.setLineDash([]);
    }

    // The eraser shows how far it reaches.
    if (tool === "eraser" && hover.current) {
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.lineWidth = 1.5;
      context.strokeStyle = NUMBER_COLOR;
      context.beginPath();
      context.arc(hover.current.x, hover.current.y, ERASER_RADIUS, 0, Math.PI * 2);
      context.stroke();
    }

    // The buttons that belong to the selection sit at its top right corner.
    const actions = actionsRef.current;
    if (actions) {
      if (box && !moving && current?.kind !== "lasso") {
        const [right, top] = view.toScreen(box[2], box[1]) as unknown as [number, number];
        actions.style.display = "flex";
        // Kept inside the paper: past its right edge the buttons could not be pressed.
        const widest = (canvasRef.current?.clientWidth ?? Number.POSITIVE_INFINITY) - actions.offsetWidth - 8;
        actions.style.left = `${Math.max(8, Math.min(right + SELECTION_MARGIN, widest))}px`;
        actions.style.top = `${Math.max(8, top - SELECTION_MARGIN)}px`;
      } else {
        actions.style.display = "none";
      }
    }

    // The typing box follows the page when it moves or zooms.
    placeEditor();
  }, [placeEditor]);

  const redraw = useCallback(() => {
    if (!frame.current) frame.current = requestAnimationFrame(draw);
  }, [draw]);

  /** The ink or the typing changed: forget the cached strokes, tell the parent, redraw. */
  const changed = useCallback(() => {
    samples.current.clear();
    latest.current.onChange();
    redraw();
  }, [redraw]);

  // The parent changed the page, the tool or the selection.
  // biome-ignore lint/correctness/useExhaustiveDependencies: these props are the reasons to redraw
  useEffect(() => {
    samples.current.clear();
    redraw();
  }, [props.revision, props.selection, props.showLines, props.page, props.typed, props.tool, redraw]);

  // Typed lines measured before their font arrived get measured again.
  useEffect(() => {
    let current = true;
    typedFontReady().then(
      () => current && redraw(),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [redraw]);

  // Keep the canvas as sharp as the screen, whatever size its box is.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const resize = () => {
      const ratio = window.devicePixelRatio || 1;
      canvas.width = Math.round(canvas.clientWidth * ratio);
      canvas.height = Math.round(canvas.clientHeight * ratio);
      redraw();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [redraw]);

  // Wheel: scroll the page, or zoom when pinching a trackpad (which arrives
  // as Ctrl + wheel). Registered by hand because React's wheel listener
  // cannot stop the browser from zooming the whole site.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const { view } = latest.current;
      const box = canvas.getBoundingClientRect();
      if (event.ctrlKey || event.metaKey) {
        view.zoomAt(event.clientX - box.left, event.clientY - box.top, Math.exp(-event.deltaY * 0.01));
      } else {
        view.pan(-event.deltaX, -event.deltaY);
      }
      redraw();
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [redraw]);

  // --- Typing ---

  // The box takes its place before the browser paints it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the line being typed is the reason to place the box again
  useLayoutEffect(placeEditor, [editing, placeEditor]);

  /**
   * Opens the typing box. Rendering and focusing happen inside the tap's own
   * event, which is what a tablet needs before it shows its keyboard.
   */
  function openEditor(next: Editing) {
    editingRef.current = next;
    flushSync(() => setEditing(next));
    const input = inputRef.current;
    if (input) {
      input.focus();
      input.setSelectionRange(next.text.length, next.text.length);
    }
    latest.current.onTyping?.(true);
    redraw();
  }

  /** Starts typing at a place on the page: in the typed line there, or on a new line. */
  function typeAt(x: number, y: number) {
    const { typed, view } = latest.current;
    const line = typedAt(measured(typed.lines), x, y, TAP_RADIUS / view.scale);
    openEditor(
      line
        ? { id: line.id, x: line.x, y: line.y, text: line.text }
        : { id: null, x, y: y - TYPED_HEIGHT / 2, text: "" },
    );
  }

  /**
   * Ends typing and keeps the line: added, changed, or removed when it was
   * left empty. Each is one step for Undo. Returns the line as it was typed,
   * or null when nothing was being typed.
   */
  function finishTyping(): Editing | null {
    const edit = editingRef.current;
    if (!edit) return null;
    editingRef.current = null;
    setEditing(null);

    const { page, typed, onTyping } = latest.current;
    const text = edit.text.trimEnd();
    const before = typed.lines;
    const existing = before.find((line) => line.id === edit.id);
    let after = before;
    if (!existing) {
      if (text.trim() !== "") after = [...before, { id: typed.newId(), x: edit.x, y: edit.y, text }];
    } else if (text.trim() === "") {
      after = before.filter((line) => line !== existing);
    } else if (text !== existing.text) {
      after = before.map((line) => (line === existing ? { ...line, text } : line));
    }

    if (after !== before) {
      typed.lines = after;
      typed.record(page, before);
      changed();
    } else {
      redraw();
    }
    onTyping?.(false);
    return edit;
  }

  /** Whether a line starting at page position `x` with this text ends inside the paper on screen. */
  function fitsOnScreen(x: number, text: string): boolean {
    const { view } = latest.current;
    const [left] = view.toScreen(x, 0) as unknown as [number, number];
    const width = canvasRef.current?.clientWidth ?? Number.POSITIVE_INFINITY;
    return left + typedWidth(text) * view.scale <= width - WRAP_MARGIN;
  }

  function onInputChange(event: ReactChangeEvent<HTMLInputElement>) {
    const input = event.target;
    let next: Editing = { ...(editingRef.current ?? { id: null, x: 0, y: 0 }), text: input.value };

    // Wrap only while the student types at the end of the line, and not in
    // the middle of composing a character with an input method.
    const composing = (event.nativeEvent as InputEvent).isComposing;
    if (!composing && input.selectionStart === input.value.length) {
      // More than once for a pasted paragraph. Each wrapped line is kept as
      // if Return had been pressed, so each is one step for Undo.
      for (let lines = 0; lines < 50; lines++) {
        const at = wrapPoint(next.text, (head) => fitsOnScreen(next.x, head));
        if (at === null) break;
        const rest = next.text.slice(at + 1);
        editingRef.current = { ...next, text: next.text.slice(0, at) };
        finishTyping();
        next = { id: null, x: next.x, y: next.y + TYPED_STEP, text: rest };
        latest.current.onTyping?.(true);
      }
    }
    editingRef.current = next;
    setEditing(next);
  }

  function onInputKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    // Return that confirms a word in an input method is not a new line.
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      const done = finishTyping();
      if (done) openEditor({ id: null, x: done.x, y: done.y + TYPED_STEP, text: "" });
    } else if (event.key === "Escape") {
      event.preventDefault();
      finishTyping();
    }
  }

  // --- Pointers ---

  function position(event: { clientX: number; clientY: number }) {
    const box = (canvasRef.current as HTMLCanvasElement).getBoundingClientRect();
    // The canvas keeps receiving a pointer it has captured even after the
    // pointer leaves it, so that fast writing loses no samples. Without this
    // limit a drag past the edge would put ink where nobody can see it; with
    // it, the stroke runs along the edge until the pointer comes back.
    const screenX = Math.min(Math.max(event.clientX - box.left, 0), box.width);
    const screenY = Math.min(Math.max(event.clientY - box.top, 0), box.height);
    const [x, y] = latest.current.view.toPage(screenX, screenY) as unknown as [number, number];
    return { screenX, screenY, x, y };
  }

  /** Erases the ink and the typed lines under the eraser. */
  function eraseAt(current: Extract<Action, { kind: "erase" }>, x: number, y: number) {
    const { page, typed, view } = latest.current;
    const radius = ERASER_RADIUS / view.scale;
    const ink = page.eraseAt(x, y, radius);
    const under = typedNear(measured(typed.lines), x, y, radius);
    if (under.length > 0) {
      typed.lines = typed.lines.filter((line) => !under.some((each) => each.id === line.id));
    }
    current.inkErased += ink;
    if (ink > 0 || under.length > 0) {
      current.erased = true;
      changed();
    }
  }

  function onPointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    const { page, typed, view, tool, typeOnly, selection, onSelect, onPointerKind } = latest.current;
    onPointerKind?.(event.pointerType);
    event.currentTarget.setPointerCapture(event.pointerId);
    const at = position(event);

    if (event.pointerType === "touch") {
      // A finger while the pen is writing is a resting palm.
      if (activePointer.current !== null) return;
      touches.current.set(event.pointerId, { x: at.screenX, y: at.screenY });
      const [first, second] = [...touches.current.values()];
      if (first && second) {
        action.current = {
          kind: "pinch",
          lastDistance: Math.hypot(first.x - second.x, first.y - second.y),
          lastX: (first.x + second.x) / 2,
          lastY: (first.y + second.y) / 2,
        };
      } else {
        action.current = { kind: "pan", lastX: at.screenX, lastY: at.screenY };
      }
      return;
    }

    if (event.button !== 0 || activePointer.current !== null) return;
    activePointer.current = event.pointerId;

    if (tool === "pen") {
      if (!typeOnly) page.beginStroke(at.x, at.y, event.pressure || 0.5);
      action.current = {
        kind: "draw",
        ink: !typeOnly,
        taps: Boolean(typeOnly) || event.pointerType === "mouse",
        // The box loses focus, and so ends, only after this event.
        wasTyping: editingRef.current !== null,
        downX: at.screenX,
        downY: at.screenY,
        far: false,
      };
    } else if (tool === "eraser") {
      page.beginErase();
      const current: Action = { kind: "erase", typedBefore: typed.lines, inkErased: 0, erased: false };
      action.current = current;
      eraseAt(current, at.x, at.y);
    } else {
      const typedLines = measured(typed.lines);
      const radius = TAP_RADIUS / view.scale;
      const stroke = page.strokeAt(at.x, at.y, radius);
      const text = stroke > 0 ? undefined : typedAt(typedLines, at.x, at.y, radius);
      const inSelection =
        stroke > 0
          ? selection.strokes.includes(stroke)
          : text !== undefined && selection.typed.includes(text.id);
      const box = boundsOf(page, typedLines, selection);
      const margin = SELECTION_MARGIN / view.scale;
      const onSelection =
        box !== null &&
        at.x >= box[0] - margin &&
        at.x <= box[2] + margin &&
        at.y >= box[1] - margin &&
        at.y <= box[3] + margin;

      let picked: Selection | null = null;
      if ((stroke > 0 || text) && !inSelection) {
        // Ink or typing outside the selection: its whole line becomes the selection.
        const line = linesOf(page, typedLines).find((each) =>
          stroke > 0 ? each.strokeIds.includes(stroke) : each.typedIds.includes(text?.id ?? 0),
        );
        picked = line
          ? { strokes: line.strokeIds, typed: line.typedIds }
          : { strokes: stroke > 0 ? [stroke] : [], typed: text ? [text.id] : [] };
        onSelect(picked);
      } else if (stroke > 0 || text || onSelection) {
        picked = selection;
      }

      if (picked) {
        action.current = { kind: "move", selection: picked, fromX: at.x, fromY: at.y, dx: 0, dy: 0 };
      } else {
        if (!isEmptySelection(selection)) onSelect(NOTHING_SELECTED);
        action.current = { kind: "lasso", corners: [at.x, at.y] };
      }
    }
    redraw();
  }

  function onPointerMove(event: ReactPointerEvent<HTMLCanvasElement>) {
    const { page, view, tool } = latest.current;
    const current = action.current;

    if (event.pointerType !== "touch") {
      const at = position(event);
      hover.current = { x: at.screenX, y: at.screenY };
      if (tool === "eraser" && !current) redraw();
    }
    if (!current) return;

    if (event.pointerType === "touch") {
      if (!touches.current.has(event.pointerId)) return;
      const at = position(event);
      touches.current.set(event.pointerId, { x: at.screenX, y: at.screenY });
      const [first, second] = [...touches.current.values()];
      if (current.kind === "pinch" && first && second) {
        const distance = Math.hypot(first.x - second.x, first.y - second.y);
        const middleX = (first.x + second.x) / 2;
        const middleY = (first.y + second.y) / 2;
        view.pan(middleX - current.lastX, middleY - current.lastY);
        if (current.lastDistance > 0) view.zoomAt(middleX, middleY, distance / current.lastDistance);
        action.current = { kind: "pinch", lastDistance: distance, lastX: middleX, lastY: middleY };
      } else if (current.kind === "pan") {
        view.pan(at.screenX - current.lastX, at.screenY - current.lastY);
        action.current = { kind: "pan", lastX: at.screenX, lastY: at.screenY };
      }
      redraw();
      return;
    }

    if (event.pointerId !== activePointer.current) return;
    // A screen refresh can hold several pen samples; using all of them is
    // what keeps fast writing smooth.
    const events = event.nativeEvent.getCoalescedEvents?.() ?? [];
    const points = (events.length > 0 ? events : [event.nativeEvent]).map((each) => ({
      ...position(each),
      pressure: each.pressure || 0.5,
    }));

    if (current.kind === "draw") {
      for (const point of points) {
        if (Math.hypot(point.screenX - current.downX, point.screenY - current.downY) > TAP_SLOP) {
          current.far = true;
        }
      }
      if (current.ink) {
        page.extendStroke(new Float32Array(points.flatMap((point) => [point.x, point.y, point.pressure])));
      }
    } else if (current.kind === "erase") {
      for (const point of points) eraseAt(current, point.x, point.y);
    } else if (current.kind === "lasso") {
      for (const point of points) current.corners.push(point.x, point.y);
    } else if (current.kind === "move") {
      const last = points[points.length - 1];
      if (last) {
        current.dx = last.x - current.fromX;
        current.dy = last.y - current.fromY;
      }
    }
    redraw();
  }

  function finish(event: ReactPointerEvent<HTMLCanvasElement>, cancelled: boolean) {
    const { page, typed, onSelect } = latest.current;

    if (event.pointerType === "touch") {
      touches.current.delete(event.pointerId);
      const [remaining] = [...touches.current.values()];
      // Lifting one of two fingers goes back to moving the page with the other.
      action.current = remaining ? { kind: "pan", lastX: remaining.x, lastY: remaining.y } : null;
      return;
    }
    if (event.pointerId !== activePointer.current) return;
    activePointer.current = null;
    const current = action.current;
    action.current = null;

    if (current?.kind === "draw") {
      const tapped = current.taps && !current.far && !cancelled;
      if (current.ink) {
        // A mouse click leaves no dot: it is how typing starts and ends.
        if (cancelled || tapped) page.cancelStroke();
        else if (page.endStroke() > 0) changed();
      }
      // The tap that ended a line of typing does not start another.
      if (tapped && !current.wasTyping) {
        const at = position(event);
        typeAt(at.x, at.y);
      }
    } else if (current?.kind === "erase") {
      // The ink and the typed lines one drag removed are one step for Undo.
      page.endErase();
      if (typed.lines !== current.typedBefore) {
        typed.record(page, current.typedBefore, current.inkErased > 0);
      }
      // Told again now that the step is in the history, so Undo is offered.
      if (current.erased) {
        changed();
        latest.current.onErased?.();
      }
    } else if (current?.kind === "lasso" && !cancelled) {
      // A tap on empty paper leaves a "loop" of one or two points: nothing is picked.
      onSelect({
        strokes: Array.from(page.strokesInLasso(new Float32Array(current.corners))),
        typed: typedInLoop(measured(typed.lines), current.corners),
      });
    } else if (current?.kind === "move" && !cancelled) {
      const { dx, dy, selection: moved } = current;
      const inkMoved = page.moveStrokes(new Uint32Array(moved.strokes), dx, dy);
      let typedMoved = false;
      if (moved.typed.length > 0 && (dx !== 0 || dy !== 0)) {
        const before = typed.lines;
        typed.lines = before.map((line) =>
          moved.typed.includes(line.id) ? { ...line, x: line.x + dx, y: line.y + dy } : line,
        );
        // Ink and typing dragged together come back together.
        typed.record(page, before, inkMoved);
        typedMoved = true;
      }
      if (inkMoved || typedMoved) changed();
    }
    redraw();
  }

  function onPointerLeave() {
    hover.current = null;
    if (latest.current.tool === "eraser") redraw();
  }

  // The eraser draws its own ring; the pen gets a crosshair, which marks the exact spot.
  const cursor =
    props.tool === "eraser"
      ? "none"
      : props.tool === "pen"
        ? props.typeOnly
          ? "text"
          : "crosshair"
        : "default";

  return (
    <div style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden" }}>
      <canvas
        ref={canvasRef}
        // The page handles every touch itself: the browser must not scroll or zoom.
        style={{ display: "block", width: "100%", height: "100%", touchAction: "none", cursor }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(event) => finish(event, false)}
        onPointerCancel={(event) => finish(event, true)}
        onPointerLeave={onPointerLeave}
      />
      {editing && (
        <input
          ref={inputRef}
          className="typed-line"
          aria-label={props.typingLabel}
          value={editing.text}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          autoComplete="off"
          onChange={onInputChange}
          onKeyDown={onInputKeyDown}
          onBlur={finishTyping}
        />
      )}
      <div ref={actionsRef} style={{ position: "absolute", display: "none", gap: 8 }}>
        {props.selectionActions}
      </div>
    </div>
  );
}

/** The rectangle around what is selected, as [minX, minY, maxX, maxY]. */
function boundsOf(
  page: InkPage,
  typedLines: TypedLine[],
  selection: Selection,
): [number, number, number, number] | null {
  let box: [number, number, number, number] | null = null;
  const include = (x: number, y: number) => {
    box = box
      ? [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)]
      : [x, y, x, y];
  };
  for (const id of selection.strokes) {
    const stroke = page.strokeSamples(id);
    for (let i = 0; i + 2 < stroke.length; i += 3) include(stroke[i] as number, stroke[i + 1] as number);
  }
  for (const line of typedLines) {
    if (!selection.typed.includes(line.id)) continue;
    include(line.x, line.y);
    include(line.x + line.width, line.y + line.height);
  }
  return box;
}
