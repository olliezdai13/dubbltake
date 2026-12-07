/**
 * Anywhere that can hand over a file by its SHA-256: the host over the P2P file
 * link (FileLink), or the starter scenes host over HTTP (the web app's
 * HttpFileSource).
 */

import type { RequestOptions } from "./file-transfer.js"

export interface FileSource {
  /**
   * Resolves only with bytes that match sha256, and rejects past
   * options.maxBytes. Checking the hash is the source's job, so a caller can
   * trust whatever comes back, and a fallback can tell a bad copy from a good one.
   */
  request(sha256: string, options: RequestOptions): Promise<Uint8Array>
}

/**
 * Asks `first`, and on any failure (missing, wrong bytes, a dropped
 * connection) asks `second`. Per file, so one missing file costs only that
 * file. Progress from `second` starts again from zero. A cancelled
 * request stays cancelled.
 */
export function fallbackSource(first: FileSource, second: FileSource): FileSource {
  return {
    request: (sha256, options) =>
      first.request(sha256, options).catch((error: unknown) => {
        if (options.signal?.aborted) throw error
        return second.request(sha256, options)
      }),
  }
}
