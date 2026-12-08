/**
 * Makes a question's picture out of the pages of a paper: the strips the
 * model pointed to, stacked from top to bottom
 * (worker/src/app/cut.ts; docs/milestones.md, step two).
 *
 * This is done in the browser because the backend cannot draw. The result
 * is one image, so a question cut from a paper is stored and shown to the
 * companion exactly like a question brought as a single photo.
 */

export interface Strip {
  /** The paper's own page number. */
  page: number;
  /** Ruler marks: 0 is the top of the page, 100 the bottom. */
  from: number;
  to: number;
}

const JPEG_QUALITY = 0.9;

function load(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`A page could not be loaded: ${source}`));
    image.src = source;
  });
}

/** The strips of one question as one JPEG. */
export async function questionImage(paperId: string, strips: readonly Strip[]): Promise<Blob> {
  const numbers = [...new Set(strips.map((strip) => strip.page))];
  const loaded = await Promise.all(
    numbers.map((number) => load(`/api/papers/${paperId}/pages/${number}/image`)),
  );
  const pages = new Map(numbers.map((number, index) => [number, loaded[index] as HTMLImageElement]));

  const pieces = strips.map((strip) => {
    const page = pages.get(strip.page) as HTMLImageElement;
    const top = Math.round((strip.from / 100) * page.naturalHeight);
    const bottom = Math.round((strip.to / 100) * page.naturalHeight);
    return { page, top, height: Math.max(1, bottom - top) };
  });

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(...pieces.map((piece) => piece.page.naturalWidth));
  canvas.height = pieces.reduce((sum, piece) => sum + piece.height, 0);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser cannot draw to a canvas.");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  let y = 0;
  for (const piece of pieces) {
    const width = piece.page.naturalWidth;
    context.drawImage(piece.page, 0, piece.top, width, piece.height, 0, y, width, piece.height);
    y += piece.height;
  }

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("The question could not be encoded."))),
      "image/jpeg",
      JPEG_QUALITY,
    );
  });
}

/** Puts a question's picture on the desk as a question of its own, and returns its id. */
export async function bringQuestion(image: Blob): Promise<string> {
  // The body is the picture itself, so this call does not go through the typed client.
  const response = await fetch("/api/questions", {
    method: "POST",
    headers: { "Content-Type": image.type },
    body: image,
  });
  if (response.status !== 201) throw new Error(`questions: ${response.status}`);
  return ((await response.json()) as { id: string }).id;
}
