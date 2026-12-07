import {
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useRef,
} from "react";
import type { InkPage, InkViewport } from "../../../core/pkg/ink_core.js";
import { drawStroke, INK_COLOR, NUMBER_COLOR } from "./draw";
import { linesOf } from "./page-image";

/**
 * The scratch paper: a canvas that shows a page and turns pointer events
 * into ink.
 *
 * How input is read (docs/spec.md, "手写画布"):
 * - A pen or a mouse uses the current tool: write, erase, or select.
 * - One finger moves the page; two fingers zoom it. Fingers never write, so
 *   a palm resting on a tablet does not leave marks.
 * - A wheel or trackpad scrolls the page, and pinching (or Ctrl + wheel)
 *   zooms.
 *
 * The Select tool works on lines, the same lines the companion's numbers
 * use, because a line is what a student means by "this bit":
 * - Press on ink and drag: that line moves.
 * - Tap ink: that line is selected.
 * - Drag from empty paper: a loop, for picking part of a line or several.
 * - Tap empty paper: nothing is selected.
 *
 * The core (Rust) owns the page and its history. This component only
 * collects events, asks the core to change the page, and redraws.
 */

export type Tool = "pen" | "eraser" | "select";

export interface InkSurfaceProps {
  page: InkPage;
  view: InkViewport;
  tool: Tool;
  /** The ids of the selected strokes. The parent owns the selection. */
  selection: number[];
  onSelect: (ids: number[]) => void;
  /** Called after the page's ink changed. */
  onChange: () => void;
  /** Called with "pen", "mouse" or "touch" whenever a pointer goes down. */
  onPointerKind?: (kind: string) => void;
  /** Shown at the top right corner of the selection, for example a Delete button. */
  selectionActions?: ReactNode;
  /** Called on every redraw with the current view, for things that follow the page (the paper's dots). */
  onView?: (view: InkViewport) => void;
  /** For developers: outline each line and show its number. */
  showLines?: boolean;
  /** Change this to make the surface redraw after the parent changed the page (undo, load). */
  revision: number;
}

/** How close the eraser and a tap must come to a stroke, in screen pixels. */
const ERASER_RADIUS = 10;
const TAP_RADIUS = 8;
/** The space between selected ink and the edge of its highlight, in screen pixels. */
const SELECTION_MARGIN = 6;
/** The highlight behind selected ink: the tint the boards put behind a picked line. */
const SELECTION_COLOR = "#eeebfc";
const LASSO_COLOR = "#5746d9";

type Action =
  | { kind: "draw" }
  | { kind: "erase" }
  | { kind: "lasso"; corners: number[] }
  | { kind: "move"; ids: number[]; fromX: number; fromY: number; dx: number; dy: number }
  | { kind: "pan"; lastX: number; lastY: number }
  | { kind: "pinch"; lastDistance: number; lastX: number; lastY: number };

export function InkSurface(props: InkSurfaceProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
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

  const draw = useCallback(() => {
    frame.current = 0;
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const { page, view, selection, showLines, tool, onView } = latest.current;
    const ratio = window.devicePixelRatio || 1;
    onView?.(view);

    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    const scale = view.scale * ratio;
    context.setTransform(scale, 0, 0, scale, view.offsetX * ratio, view.offsetY * ratio);

    const current = action.current;
    const moving = current?.kind === "move" ? current : null;
    const selected = moving ? moving.ids : selection;

    // The highlight goes under the ink.
    const box = selected.length > 0 ? boundsOf(page, selected) : null;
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
      if (moving?.ids.includes(id)) {
        context.save();
        context.translate(moving.dx, moving.dy);
        drawStroke(context, stroke);
        context.restore();
      } else {
        drawStroke(context, stroke);
      }
    }
    if (current?.kind === "draw") drawStroke(context, page.drawingSamples());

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
      for (const line of linesOf(page)) {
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
        actions.style.left = `${Math.max(8, right + SELECTION_MARGIN)}px`;
        actions.style.top = `${Math.max(8, top - SELECTION_MARGIN)}px`;
      } else {
        actions.style.display = "none";
      }
    }
  }, []);

  const redraw = useCallback(() => {
    if (!frame.current) frame.current = requestAnimationFrame(draw);
  }, [draw]);

  /** The ink changed: forget the cached strokes, tell the parent, redraw. */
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
  }, [props.revision, props.selection, props.showLines, props.page, props.tool, redraw]);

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

  function onPointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    const { page, view, tool, selection, onSelect, onPointerKind } = latest.current;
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
      page.beginStroke(at.x, at.y, event.pressure || 0.5);
      action.current = { kind: "draw" };
    } else if (tool === "eraser") {
      page.beginErase();
      if (page.eraseAt(at.x, at.y, ERASER_RADIUS / view.scale) > 0) changed();
      action.current = { kind: "erase" };
    } else {
      const touched = page.strokeAt(at.x, at.y, TAP_RADIUS / view.scale);
      const box = selection.length > 0 ? boundsOf(page, selection) : null;
      const margin = SELECTION_MARGIN / view.scale;
      const onSelection =
        box !== null &&
        at.x >= box[0] - margin &&
        at.x <= box[2] + margin &&
        at.y >= box[1] - margin &&
        at.y <= box[3] + margin;

      let ids: number[] | null = null;
      if (touched > 0 && !selection.includes(touched)) {
        // Ink outside the selection: its whole line becomes the selection.
        ids = linesOf(page).find((line) => line.strokeIds.includes(touched))?.strokeIds ?? [touched];
        onSelect(ids);
      } else if (touched > 0 || onSelection) {
        ids = selection;
      }

      if (ids) {
        action.current = { kind: "move", ids, fromX: at.x, fromY: at.y, dx: 0, dy: 0 };
      } else {
        if (selection.length > 0) onSelect([]);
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
      page.extendStroke(new Float32Array(points.flatMap((point) => [point.x, point.y, point.pressure])));
    } else if (current.kind === "erase") {
      let erased = 0;
      for (const point of points) erased += page.eraseAt(point.x, point.y, ERASER_RADIUS / view.scale);
      if (erased > 0) changed();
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
    const { page, onSelect } = latest.current;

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
      if (cancelled) page.cancelStroke();
      else if (page.endStroke() > 0) changed();
    } else if (current?.kind === "erase") {
      page.endErase();
    } else if (current?.kind === "lasso" && !cancelled) {
      // A tap on empty paper leaves a "loop" of one or two points: nothing is picked.
      onSelect(Array.from(page.strokesInLasso(new Float32Array(current.corners))));
    } else if (current?.kind === "move" && !cancelled) {
      if (page.moveStrokes(new Uint32Array(current.ids), current.dx, current.dy)) changed();
    }
    redraw();
  }

  function onPointerLeave() {
    hover.current = null;
    if (latest.current.tool === "eraser") redraw();
  }

  // The eraser draws its own ring; the pen gets a crosshair, which marks the exact spot.
  const cursor = props.tool === "eraser" ? "none" : props.tool === "pen" ? "crosshair" : "default";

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
      <div ref={actionsRef} style={{ position: "absolute", display: "none", gap: 8 }}>
        {props.selectionActions}
      </div>
    </div>
  );
}

/** The rectangle around some strokes, as [minX, minY, maxX, maxY]. */
function boundsOf(page: InkPage, ids: number[]): [number, number, number, number] | null {
  let box: [number, number, number, number] | null = null;
  for (const id of ids) {
    const stroke = page.strokeSamples(id);
    for (let i = 0; i + 2 < stroke.length; i += 3) {
      const x = stroke[i] as number;
      const y = stroke[i + 1] as number;
      box = box
        ? [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)]
        : [x, y, x, y];
    }
  }
  return box;
}
