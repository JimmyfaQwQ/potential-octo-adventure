/**
 * Turns the files a student chose into pages, one image each
 * (docs/milestones.md, step two).
 *
 * A photo is one page. A PDF is drawn here, in the browser, one page per
 * image, so that from then on it goes down the same road as photos
 * (docs/decisions.md, "把一页出成图在浏览器里做"). The backend cannot draw a
 * PDF, and the pages are needed as images anyway: the student is shown them,
 * and a question is shown as strips of them.
 *
 * Each page is sent as two images: the page as brought, and the same page
 * with a ruler down its left edge for the model (./ruler.ts).
 */
import { ruled, ruledOutside } from "./ruler";

/**
 * The longest side of a page, the same as a page of working
 * (docs/decisions.md, "一页出成一张图，长边最多 1600 像素"). Cutting was measured
 * at this size (evals/cut/pages.py).
 */
export const MAX_SIDE = 1600;
const JPEG_QUALITY = 0.88;

/** A file is neither a photo this browser can open nor a PDF it can read. */
export class CannotOpen extends Error {}

/** One chosen file, opened far enough to know how many pages it has. */
export interface Source {
  pages: number;
  /** True for a photo, false for a PDF. A photo shows a sheet on a desk and may need pulling flat; a PDF's page is the image. */
  photo: boolean;
  /** Draws page `index`, counted from 0, no larger than MAX_SIDE. */
  draw(index: number): Promise<HTMLCanvasElement>;
}

export interface BroughtPage {
  page: Blob;
  ruled: Blob;
  width: number;
  height: number;
}

function blankCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser cannot draw to a canvas.");
  // JPEG has no transparency; a see-through page gets white paper.
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  return [canvas, context];
}

function photo(file: File): Source {
  return {
    pages: 1,
    photo: true,
    async draw() {
      let bitmap: ImageBitmap;
      try {
        // "from-image" applies the rotation stored in the photo. Redrawing
        // also drops the hidden details a phone adds: where and when it was taken.
        bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      } catch {
        throw new CannotOpen();
      }
      const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
      const [canvas, context] = blankCanvas(bitmap.width * scale, bitmap.height * scale);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      return canvas;
    },
  };
}

async function pdf(file: File): Promise<Source> {
  // The PDF reader is large, so it is fetched only when a PDF is chosen.
  const [pdfjs, worker] = await Promise.all([
    import("pdfjs-dist"),
    import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  let document: Awaited<ReturnType<typeof pdfjs.getDocument>["promise"]>;
  try {
    document = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  } catch {
    // Not a PDF after all, damaged, or locked with a password.
    throw new CannotOpen();
  }
  return {
    pages: document.numPages,
    photo: false,
    async draw(index) {
      const page = await document.getPage(index + 1);
      const size = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: MAX_SIDE / Math.max(size.width, size.height) });
      const [canvas, context] = blankCanvas(viewport.width, viewport.height);
      await page.render({ canvas, canvasContext: context, viewport }).promise;
      return canvas;
    },
  };
}

function isPdf(file: File): boolean {
  return file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
}

/** Opens the chosen files, in the order chosen. Throws CannotOpen when one of them cannot be read. */
export async function openFiles(files: readonly File[]): Promise<Source[]> {
  const sources: Source[] = [];
  for (const file of files) {
    if (isPdf(file)) {
      sources.push(await pdf(file));
    } else if (file.type.startsWith("image/")) {
      sources.push(photo(file));
    } else {
      throw new CannotOpen();
    }
  }
  return sources;
}

/** True when what was chosen is one photo: that is one question, opened as it is. */
export function isOnePhoto(files: readonly File[]): boolean {
  const only = files[0];
  return files.length === 1 && only !== undefined && !isPdf(only);
}

/** A canvas as a JPEG. */
export function toJpeg(canvas: HTMLCanvasElement, quality = JPEG_QUALITY): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("The page could not be encoded."))),
      "image/jpeg",
      quality,
    );
  });
}

/** Whether page `number`, counted from 1 across all the sources, is a photo. */
export function isPhoto(sources: readonly Source[], number: number): boolean {
  let before = 0;
  for (const source of sources) {
    if (number <= before + source.pages) return source.photo;
    before += source.pages;
  }
  return false;
}

/** Page `number`, counted from 1 across all the sources, drawn as it came. */
export async function drawPage(sources: readonly Source[], number: number): Promise<HTMLCanvasElement> {
  let before = 0;
  for (const source of sources) {
    if (number <= before + source.pages) return source.draw(number - before - 1);
    before += source.pages;
  }
  throw new Error(`There is no page ${number}.`);
}

/**
 * The longest side of the copy shown to the model to ask which way up a
 * page is and where the sheet's corners are. Both can be seen without
 * reading the page, and a small image costs a fraction of a full one; the
 * questions were measured at this size (evals/corners/).
 */
const SMALL_SIDE = 640;

/** A small copy of a page, for the turning question. */
export function smallOf(page: HTMLCanvasElement): Promise<Blob> {
  const scale = Math.min(1, SMALL_SIDE / Math.max(page.width, page.height));
  const [canvas, context] = blankCanvas(page.width * scale, page.height * scale);
  context.drawImage(page, 0, 0, canvas.width, canvas.height);
  return toJpeg(canvas, 0.8);
}

/** How far a page has been turned clockwise from upright (worker/src/app/turn.ts). */
export type Turn = 0 | 90 | 180 | 270;

/** The page turned back upright, given how far it had been turned clockwise. */
export function upright(page: HTMLCanvasElement, turn: Turn): HTMLCanvasElement {
  if (turn === 0) return page;
  const sideways = turn === 90 || turn === 270;
  const [canvas, context] = blankCanvas(
    sideways ? page.height : page.width,
    sideways ? page.width : page.height,
  );
  context.translate(canvas.width / 2, canvas.height / 2);
  // Undo a clockwise turn by turning the other way.
  context.rotate((-turn * Math.PI) / 180);
  context.drawImage(page, -page.width / 2, -page.height / 2);
  return canvas;
}

/** An upright page, ready to send: itself and its ruled copy. */
export async function readyPage(page: HTMLCanvasElement): Promise<BroughtPage> {
  return {
    page: await toJpeg(page),
    ruled: await toJpeg(ruled(page)),
    width: page.width,
    height: page.height,
  };
}

/**
 * An upright photo of working, ready to send: itself and the copy the
 * companion is shown, with the rulers beside it (./ruler.ts).
 */
export async function readyWorkingPage(page: HTMLCanvasElement): Promise<BroughtPage> {
  return {
    page: await toJpeg(page),
    ruled: await toJpeg(ruledOutside(page)),
    width: page.width,
    height: page.height,
  };
}
