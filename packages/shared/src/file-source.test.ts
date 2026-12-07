import { strFromU8, strToU8 } from "fflate"
import { describe, expect, it } from "vitest"
import { Canceller } from "./abort.js"
import { fallbackSource, type FileSource } from "./file-source.js"
import type { RequestOptions } from "./file-transfer.js"

/** A source that has some files, and records what it was asked for. */
function source(files: Record<string, string>): FileSource & { asked: string[] } {
  const asked: string[] = []
  return {
    asked,
    request(sha256: string, options: RequestOptions) {
      asked.push(sha256)
      const text = files[sha256]
      if (text === undefined) return Promise.reject(new Error(`No ${sha256}`))
      const bytes = strToU8(text)
      options.onProgress?.({ received: bytes.length, total: bytes.length })
      return Promise.resolve(bytes)
    },
  }
}

const text = (bytes: Uint8Array) => strFromU8(bytes)

describe("fallbackSource", () => {
  it("uses the first source when it has the file, without asking the second", async () => {
    const first = source({ a: "from first" })
    const second = source({ a: "from second" })
    expect(text(await fallbackSource(first, second).request("a", { maxBytes: 100 }))).toBe("from first")
    expect(second.asked).toEqual([])
  })

  it("asks the second source per file when the first fails", async () => {
    const first = source({ a: "a from first" })
    const second = source({ a: "a from second", b: "b from second" })
    const both = fallbackSource(first, second)
    expect(text(await both.request("a", { maxBytes: 100 }))).toBe("a from first")
    expect(text(await both.request("b", { maxBytes: 100 }))).toBe("b from second")
    expect(second.asked).toEqual(["b"])
  })

  it("passes the same options to both, so progress comes from whichever is serving", async () => {
    const progress: number[] = []
    await fallbackSource(source({}), source({ b: "four" })).request("b", { maxBytes: 100, onProgress: (p) => progress.push(p.received) })
    expect(progress).toEqual([4])
  })

  it("rejects with the second source's error when neither has the file", async () => {
    await expect(fallbackSource(source({}), source({})).request("c", { maxBytes: 100 })).rejects.toThrow("No c")
  })

  it("doesn't ask the second source when the request was cancelled", async () => {
    const canceller = new Canceller()
    const first: FileSource = {
      request: () => {
        canceller.abort()
        return Promise.reject(new Error("Download cancelled"))
      },
    }
    const second = source({ a: "from second" })
    await expect(fallbackSource(first, second).request("a", { maxBytes: 100, signal: canceller.signal })).rejects.toThrow("cancelled")
    expect(second.asked).toEqual([])
  })
})
