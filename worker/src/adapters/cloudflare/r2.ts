import type { FileStore } from "../../ports";

// R2 deletes at most this many keys in one call.
const DELETE_BATCH = 1000;

/** The file storage interface on Cloudflare R2. */
export function r2FileStore(bucket: R2Bucket): FileStore {
  return {
    async put(key, body, { contentType, size }) {
      // R2 refuses a stream of unknown length, so a stream is wrapped in one
      // that declares it.
      const value = body instanceof ReadableStream ? body.pipeThrough(new FixedLengthStream(size)) : body;
      await bucket.put(key, value, { httpMetadata: { contentType } });
    },

    async get(key) {
      const object = await bucket.get(key);
      if (!object) return null;
      return {
        body: object.body,
        contentType: object.httpMetadata?.contentType ?? "application/octet-stream",
        size: object.size,
      };
    },

    async delete(keys) {
      for (let start = 0; start < keys.length; start += DELETE_BATCH) {
        await bucket.delete(keys.slice(start, start + DELETE_BATCH));
      }
    },
  };
}
