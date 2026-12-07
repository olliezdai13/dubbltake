import { Canceller, sha256Hex } from "@dubbltake/shared"
import { describe, expect, it } from "vitest"
import { HttpFileSource } from "./http-file-source"

const BASE = "https://scenes.example"
const file = new Uint8Array(10_000).map((_, i) => i % 251)

/** A body that arrives in chunks of `size`, or breaks after `failAfter` of them. */
function streamed(bytes: Uint8Array, size: number, failAfter = Infinity): ReadableStream<Uint8Array> {
  let sent = 0
  return new ReadableStream({
    pull(controller) {
      if (sent / size >= failAfter) return controller.error(new Error("connection dropped"))
      if (sent >= bytes.length) return controller.close()
      controller.enqueue(bytes.slice(sent, sent + size))
      sent += size
    },
  })
}

type Answer = () => Response
/** A fetch that gives each answer in turn, and notes the URLs asked for. */
function fakeFetch(...answers: Answer[]) {
  const urls: string[] = []
  const fn = ((input: RequestInfo | URL) => {
    urls.push(String(input))
    const next = answers.shift()
    return next ? Promise.resolve(next()) : Promise.reject(new TypeError("Failed to fetch"))
  }) as typeof fetch
  return { fn, urls }
}

const ok = (bytes: Uint8Array, headers: Record<string, string> = { "Content-Length": String(bytes.length) }, failAfter?: number): Answer =>
  () => new Response(streamed(bytes, 1000, failAfter), { headers })

describe("HttpFileSource", async () => {
  const sha256 = await sha256Hex(file)

  it("fetches a file by its hash, with progress up to its length", async () => {
    const { fn, urls } = fakeFetch(ok(file))
    const progress: [number, number][] = []
    const got = await new HttpFileSource(BASE, { fetch: fn }).request(sha256, {
      maxBytes: file.length,
      onProgress: (p) => progress.push([p.received, p.total]),
    })
    expect(got).toEqual(file)
    expect(urls).toEqual([`${BASE}/files/${sha256}`])
    expect(progress).toHaveLength(10)
    expect(progress.at(-1)).toEqual([10_000, 10_000])
  })

  it("works without a Content-Length, growing the total past what arrives", async () => {
    const { fn } = fakeFetch(ok(file, {}))
    const totals: number[] = []
    await new HttpFileSource(BASE, { fetch: fn }).request(sha256, { maxBytes: 20_000, onProgress: (p) => totals.push(p.total) })
    expect(totals.every((t) => t === 20_000)).toBe(true)
  })

  it("refuses a file announced as over maxBytes without reading it", async () => {
    const { fn } = fakeFetch(ok(file))
    await expect(new HttpFileSource(BASE, { fetch: fn }).request(sha256, { maxBytes: 9_999 })).rejects.toThrow("over the 9999 byte limit")
  })

  it("stops reading once more than maxBytes has arrived, whatever was announced", async () => {
    const { fn } = fakeFetch(ok(file, { "Content-Length": "100" }))
    await expect(new HttpFileSource(BASE, { fetch: fn }).request(sha256, { maxBytes: 5_000 })).rejects.toThrow("over the 5000 byte limit")
  })

  it("refuses bytes that don't match the hash, without asking again", async () => {
    const wrong = file.slice()
    wrong[0] ^= 1
    const { fn, urls } = fakeFetch(ok(wrong), ok(file))
    await expect(new HttpFileSource(BASE, { fetch: fn }).request(sha256, { maxBytes: file.length })).rejects.toThrow("doesn't match")
    expect(urls).toHaveLength(1)
  })

  it("doesn't ask again for a file that isn't there", async () => {
    const { fn, urls } = fakeFetch(() => new Response("Not found", { status: 404 }), ok(file))
    await expect(new HttpFileSource(BASE, { fetch: fn }).request(sha256, { maxBytes: file.length })).rejects.toThrow("404")
    expect(urls).toHaveLength(1)
  })

  it("tries once more after a dropped connection", async () => {
    const { fn, urls } = fakeFetch(ok(file, undefined, 3), ok(file))
    expect(await new HttpFileSource(BASE, { fetch: fn }).request(sha256, { maxBytes: file.length })).toEqual(file)
    expect(urls).toHaveLength(2)
  })

  it("gives up after a second failure", async () => {
    const { fn, urls } = fakeFetch()
    await expect(new HttpFileSource(BASE, { fetch: fn }).request(sha256, { maxBytes: file.length })).rejects.toThrow("Failed to fetch")
    expect(urls).toHaveLength(2)
  })

  it("stops a download part way when cancelled, without trying again", async () => {
    const canceller = new Canceller()
    let fetchSignal: AbortSignal | undefined
    const urls: string[] = []
    const fn = ((input: RequestInfo | URL, init?: RequestInit) => {
      urls.push(String(input))
      fetchSignal = init?.signal ?? undefined
      // A body that keeps coming until the fetch is aborted.
      const body = new ReadableStream<Uint8Array>({
        pull(controller) {
          if (fetchSignal?.aborted) return controller.error(new DOMException("Aborted", "AbortError"))
          controller.enqueue(new Uint8Array(1000))
          return new Promise((resolve) => setTimeout(resolve, 1))
        },
      })
      return Promise.resolve(new Response(body))
    }) as typeof fetch
    const download = new HttpFileSource(BASE, { fetch: fn }).request(sha256, {
      maxBytes: 1e9,
      signal: canceller.signal,
      onProgress: (p) => {
        if (p.received >= 3000) canceller.abort()
      },
    })
    await expect(download).rejects.toThrow("cancelled")
    expect(fetchSignal?.aborted).toBe(true)
    expect(urls).toHaveLength(1)
  })

  it("asks for nothing when already cancelled", async () => {
    const canceller = new Canceller()
    canceller.abort()
    const { fn, urls } = fakeFetch(ok(file))
    await expect(new HttpFileSource(BASE, { fetch: fn }).request(sha256, { maxBytes: 1e9, signal: canceller.signal })).rejects.toThrow("cancelled")
    expect(urls).toEqual([])
  })
})
