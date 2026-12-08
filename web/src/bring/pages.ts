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
import { ruled } from "./ruler";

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

function toJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("The page could not be encoded."))),
      "image/jpeg",
      JPEG_QUALITY,
    );
  });
}

/** Page `number`, counted from 1 across all the sources, ready to send. */
export async function bringPage(sources: readonly Source[], number: number): Promise<BroughtPage> {
  let before = 0;
  for (const source of sources) {
    if (number <= before + source.pages) {
      const canvas = await source.draw(number - before - 1);
      return {
        page: await toJpeg(canvas),
        ruled: await toJpeg(ruled(canvas)),
        width: canvas.width,
        height: canvas.height,
      };
    }
    before += source.pages;
  }
  throw new Error(`There is no page ${number}.`);
}
