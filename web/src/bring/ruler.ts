/**
 * Draws the ruler the model reads positions from: a strip on the left of a
 * page numbered from 0 at the top to 100 at the bottom, with a tick at every
 * mark and a faint line across the page at every fifth
 * (worker/src/app/cut.ts, companion/cutting.md).
 *
 * Asked for positions on a bare page, a model has to estimate them; with a
 * ruler it reads them off, the same way a page of working carries a number
 * beside every line. The sizes and colours here are the ones cutting was
 * measured with (evals/cut/pages.py); change both together.
 */

const STRIP = 60;
const LINE = "rgb(224, 170, 214)";
const INK = "rgb(150, 30, 120)";
const LABEL_PX = 20;

export function ruled(page: HTMLCanvasElement): HTMLCanvasElement {
  const sheet = document.createElement("canvas");
  sheet.width = page.width + STRIP;
  sheet.height = page.height;
  const context = sheet.getContext("2d");
  if (!context) throw new Error("This browser cannot draw to a canvas.");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, sheet.width, sheet.height);
  context.drawImage(page, STRIP, 0);

  context.strokeStyle = LINE;
  context.lineWidth = 1;
  context.fillStyle = INK;
  context.font = `${LABEL_PX}px sans-serif`;
  context.textBaseline = "middle";
  for (let mark = 0; mark <= 100; mark++) {
    // Half a pixel in, so a one-pixel line is one pixel and not a blur over two.
    const y = Math.min(page.height - 1, Math.round((mark / 100) * page.height)) + 0.5;
    context.beginPath();
    if (mark % 5 === 0) {
      context.moveTo(STRIP - 14, y);
      context.lineTo(sheet.width, y);
    } else {
      context.moveTo(STRIP - 6, y);
      context.lineTo(STRIP, y);
    }
    context.stroke();
    if (mark % 5 === 0) {
      // The label sits on its line, pulled inside the page at the two ends.
      const middle = Math.min(Math.max(y, LABEL_PX / 2 + 1), page.height - LABEL_PX / 2 - 1);
      context.fillText(String(mark), 4, middle);
    }
  }
  return sheet;
}
