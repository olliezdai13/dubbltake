/**
 * Files from the starter scenes host, by hash. Each file's URL names its
 * SHA-256 and never changes, so the browser's HTTP cache keeps scenes across
 * visits for free.
 *
 * Streams the body for progress, gives up past maxBytes (by the announced
 * length when there is one, and by what has arrived either way), and checks the
 * bytes against the hash before handing them over. A dropped connection is
 * tried once more; a missing file or a wrong one isn't, since asking again
 * would get the same answer. Cancelling (the request's signal) stops the
 * download at once and rejects with an AbortError.
 */

import { abortError, onAbort, sha256Hex, type FileSource, type RequestOptions } from "@dubbltake/shared"
import { fileUrl } from "./scenes-host"

/** An answer that asking again won't change: the file isn't there, or isn't the file. */
class FinalError extends Error {}

export interface HttpFileSourceOptions {
  fetch?: typeof fetch
  hash?: (bytes: Uint8Array) => Promise<string>
}

export class HttpFileSource implements FileSource {
  private readonly base: string
  private readonly fetch: typeof fetch
  private readonly hash: (bytes: Uint8Array) => Promise<string>

  constructor(base: string, options: HttpFileSourceOptions = {}) {
    this.base = base
    this.fetch = options.fetch ?? ((input, init) => fetch(input, init))
    this.hash = options.hash ?? sha256Hex
  }

  async request(sha256: string, options: RequestOptions): Promise<Uint8Array> {
    if (options.signal?.aborted) throw abortError()
    // fetch wants a real AbortSignal; the request's may be any AbortSignalLike.
    const controller = new AbortController()
    const stopListening = onAbort(options.signal, () => controller.abort())
    try {
      try {
        return await this.attempt(sha256, options, controller.signal)
      } catch (e) {
        if (e instanceof FinalError || controller.signal.aborted) throw e
        return await this.attempt(sha256, options, controller.signal)
      }
    } catch (e) {
      throw controller.signal.aborted ? abortError() : e
    } finally {
      stopListening()
    }
  }

  private async attempt(sha256: string, { maxBytes, onProgress }: RequestOptions, signal: AbortSignal): Promise<Uint8Array> {
    // No cookies: the files are public, and the site is cross-origin isolated.
    const response = await this.fetch(fileUrl(this.base, sha256), { credentials: "omit", signal })
    if (!response.ok) throw new FinalError(`The scenes host answered ${response.status} for ${sha256}`)

    const announced = Number(response.headers.get("Content-Length"))
    if (announced > maxBytes) throw new FinalError(`File is ${announced} bytes, over the ${maxBytes} byte limit`)
    const total = announced > 0 ? announced : maxBytes

    // A compressed response announces less than arrives, so the total grows to match.
    const bytes = await readAll(response, maxBytes, (received) => onProgress?.({ received, total: Math.max(total, received) }))
    if ((await this.hash(bytes)) !== sha256) throw new FinalError(`The scenes host's copy of ${sha256} doesn't match its hash`)
    return bytes
  }
}

/** The whole body, as it arrives, stopping past maxBytes. */
async function readAll(response: Response, maxBytes: number, onProgress: (received: number) => void): Promise<Uint8Array> {
  if (!response.body) {
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (bytes.length > maxBytes) throw new FinalError(`File is over the ${maxBytes} byte limit`)
    onProgress(bytes.length)
    return bytes
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let received = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    received += value.length
    if (received > maxBytes) {
      void reader.cancel()
      throw new FinalError(`File is over the ${maxBytes} byte limit`)
    }
    chunks.push(value)
    onProgress(received)
  }
  const bytes = new Uint8Array(received)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  return bytes
}
