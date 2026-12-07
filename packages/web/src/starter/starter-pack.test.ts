import { describe, expect, it } from "vitest"
import { StarterPack } from "./starter-pack"

const entry = {
  sceneHash: "a".repeat(64),
  id: "harbour-lights",
  title: "Harbour Lights",
  durationMs: 60_000,
  roles: 2,
  lines: 3,
  bytes: 1234,
  licence: "CC-BY-4.0",
  addedAt: "2026-11-25",
}

function fakeFetch(...answers: (() => Response)[]) {
  const urls: string[] = []
  const fn = ((input: RequestInfo | URL) => {
    urls.push(String(input))
    const next = answers.shift()
    return next ? Promise.resolve(next()) : Promise.reject(new TypeError("Failed to fetch"))
  }) as typeof fetch
  return { fn, urls }
}

const catalog = () => new Response(JSON.stringify({ formatVersion: 1, scenes: [entry] }))

describe("StarterPack", () => {
  it("fetches the catalog once and keeps it", async () => {
    const { fn, urls } = fakeFetch(catalog)
    const pack = new StarterPack("https://scenes.example", { fetch: fn })
    expect((await pack.getCatalog()).scenes).toEqual([entry])
    await pack.getCatalog()
    expect(urls).toEqual(["https://scenes.example/catalog/v1.json"])
  })

  it("tries again after a failure", async () => {
    const { fn, urls } = fakeFetch(() => new Response("", { status: 503 }), catalog)
    const pack = new StarterPack("https://scenes.example", { fetch: fn })
    await expect(pack.getCatalog()).rejects.toThrow("503")
    expect((await pack.getCatalog()).scenes).toHaveLength(1)
    expect(urls).toHaveLength(2)
  })

  it("refuses something that isn't a catalog", async () => {
    const { fn } = fakeFetch(() => new Response(JSON.stringify({ formatVersion: 7 })))
    await expect(new StarterPack("https://scenes.example", { fetch: fn }).getCatalog()).rejects.toThrow("formatVersion")
  })

  it("gets a scene's manifest, once", async () => {
    const rights = { title: "Harbour Lights", sourceUrl: "https://example.org", licence: "CC0-1.0", attribution: "", jurisdictionsChecked: ["US", "UK"], dateVerified: "2026-11-25" }
    const asked: string[] = []
    const manifest = new TextEncoder().encode(JSON.stringify({ formatVersion: 2, id: "harbour", title: "Harbour", media: {
      original: { file: "o.mp4", type: "video/mp4", sha256: "a".repeat(64), bytes: 1, durationMs: 10_000 },
      voice: { file: "v.opus", type: "audio/ogg; codecs=opus", sha256: "b".repeat(64), bytes: 1, durationMs: 10_000 },
      noVoice: { file: "n.opus", type: "audio/ogg; codecs=opus", sha256: "c".repeat(64), bytes: 1, durationMs: 10_000 },
    }, roles: [], clips: [], rights }))
    const source = { request: (sha256: string) => (asked.push(sha256), Promise.resolve(manifest)) }
    const pack = new StarterPack("https://scenes.example", { fetch: fakeFetch().fn, source })
    expect((await pack.getManifest("d".repeat(64))).rights).toEqual(rights)
    await pack.getManifest("d".repeat(64))
    expect(asked).toEqual(["d".repeat(64)])
  })
})
