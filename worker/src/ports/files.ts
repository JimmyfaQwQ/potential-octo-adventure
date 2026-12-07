/**
 * Interface 2 of 6: file storage.
 *
 * Holds what is too big for the database: question photos and saved stroke
 * data. Keys are opaque strings chosen by the app. Any S3-compatible store can
 * implement this.
 */

export interface StoredFile {
  body: ReadableStream<Uint8Array>;
  contentType: string;
  size: number;
}

export interface FileStore {
  /**
   * Stores a file, replacing any file already at `key`. `size` is required
   * because object stores (R2, S3) need the length before a stream starts.
   */
  put(
    key: string,
    body: ReadableStream<Uint8Array> | ArrayBuffer | Uint8Array,
    options: { contentType: string; size: number },
  ): Promise<void>;

  /** Returns the file, or null when nothing is stored at `key`. */
  get(key: string): Promise<StoredFile | null>;

  /** Deletes the files. Keys that do not exist are ignored. */
  delete(keys: readonly string[]): Promise<void>;
}
