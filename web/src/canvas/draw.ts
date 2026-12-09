/**
 * Drawing ink with the browser's Canvas. The same functions draw the page on
 * screen and the image that is sent to the companion, so the two cannot
 * disagree (docs/decisions.md, "给伴侣看一页").
 *
 * The core hands over a stroke as a flat array of x, y, pressure triples in
 * page units. Whoever calls these functions sets the canvas transform first.
 */

import type { TypedLine } from "./typed";

/** The student's ink (docs/design.md). Canvas cannot read CSS variables, so the values are repeated here. */
export const INK_COLOR = "#1f3a6e";
/** Line numbers are index-like, so they use the calculator and index grey. */
export const NUMBER_COLOR = "#636878";

/** The dashed rule that starts a later part of a question on the paper: the boards' divider grey. */
export const RULE_COLOR = "#c9c4b6";

/** The width of a stroke at middling pressure, in page units. */
export const PEN_WIDTH = 2.2;

type Samples = ArrayLike<number>;

/** Pressing harder draws a wider line, from about half to one and a half times the pen's width. */
function widthAt(pressure: number, penWidth: number): number {
  return penWidth * (0.55 + 0.9 * Math.min(1, Math.max(0, pressure)));
}

/**
 * Draws one stroke as straight pieces between its samples.
 *
 * The core has already thinned the samples so that this line stays within a
 * quarter of a pixel of what the pen drew: curves keep many samples, straight
 * runs keep only their ends. Rounding the corners between samples, which
 * looks tempting, would turn a ruled box into a blob.
 */
export function drawStroke(context: CanvasRenderingContext2D, samples: Samples, penWidth = PEN_WIDTH) {
  const count = Math.floor(samples.length / 3);
  if (count === 0) return;
  const x = (i: number) => samples[i * 3] as number;
  const y = (i: number) => samples[i * 3 + 1] as number;
  const pressure = (i: number) => samples[i * 3 + 2] as number;

  context.lineCap = "round";
  context.lineJoin = "round";

  if (count === 1) {
    // A tap: a dot.
    context.beginPath();
    context.arc(x(0), y(0), widthAt(pressure(0), penWidth) / 2, 0, Math.PI * 2);
    context.fill();
    return;
  }

  // One piece per pair of samples, each with its own width. Round caps make
  // the pieces meet without gaps.
  for (let i = 1; i < count; i++) {
    context.beginPath();
    context.moveTo(x(i - 1), y(i - 1));
    context.lineTo(x(i), y(i));
    context.lineWidth = widthAt((pressure(i - 1) + pressure(i)) / 2, penWidth);
    context.stroke();
  }
}

/**
 * Draws one line of typed text in its box. The caller sets the fill colour.
 *
 * The text sits on the middle of the box, which is also where the browser
 * puts it in the box the student types into, so a line does not jump when
 * typing ends.
 */
export function drawTyped(context: CanvasRenderingContext2D, line: TypedLine) {
  context.font = line.font;
  context.textAlign = "left";
  context.textBaseline = "middle";
  context.fillText(line.text, line.x, line.y + line.height / 2);
}
