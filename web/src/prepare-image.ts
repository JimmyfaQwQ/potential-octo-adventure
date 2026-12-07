/**
 * Gets a photo ready to send.
 *
 * A phone photo carries hidden details: where it was taken, when, on which
 * device. None of that is needed to read a physics question, so the photo is
 * redrawn before it leaves the device, which drops all of it. The picture
 * itself is what the student took: it is turned the right way up, and only
 * made smaller if it is larger than a model can use anyway.
 */

/** The longest side sent. Models scale images down well below this. */
const MAX_SIDE = 2400;
const JPEG_QUALITY = 0.92;

/** The file is not an image this browser can open (for example HEIC outside Safari, or a PDF). */
export class NotAnImage extends Error {}

export async function prepareImage(file: Blob): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    // "from-image" applies the rotation stored in the photo, so a portrait
    // photo stays portrait once that hidden detail is gone.
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new NotAnImage();
  }

  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);

  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser cannot draw to a canvas.");
  // JPEG has no transparency; a see-through screenshot gets a white page.
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("The photo could not be encoded."))),
      "image/jpeg",
      JPEG_QUALITY,
    );
  });
}
