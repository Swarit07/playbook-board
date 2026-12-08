/**
 * Build-time guard on chunk size: the build fails when a JavaScript chunk passes the limit, so the
 * entry growing back over it is noticed rather than shipped with a warning.
 */

/** The most a JavaScript chunk may weigh, in bytes. */
export const CHUNK_LIMIT_BYTES = 500 * 1024;

/** The part of an output file the guard reads. */
export interface OutputFile {
  type: "chunk" | "asset";
  fileName: string;
  code?: string;
}

/** One line per chunk over the limit, naming it and its size. Empty when every chunk fits. */
export function oversizedChunks(files: OutputFile[], limit = CHUNK_LIMIT_BYTES): string[] {
  return files
    .filter((file) => file.type === "chunk" && (file.code?.length ?? 0) > limit)
    .map((file) => `${file.fileName} (${String(Math.round((file.code?.length ?? 0) / 1024))} kB)`);
}
