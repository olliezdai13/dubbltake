import { strFromU8, strToU8 } from "fflate"
import { describe, expect, it } from "vitest"
import { Canceller, type AbortSignalLike } from "./abort.js"
import type { FileSource } from "./file-source.js"
import { FileTransfer } from "./file-transfer.js"
import { MEDIA_KEYS, MEDIA_TYPES, SCENE_FORMAT_VERSION, type SceneManifest } from "./scene.js"
import { SceneCache, SceneFetcher } from "./scene-fetch.js"
import { createScenePackage, describeMediaFile, describeThumbnail, sha256Hex } from "./scene-package.js"
import { createChannelPair, later, type FakeByteChannel } from "./testing/fake-byte-channel.js"

const video = strToU8("pretend video ".repeat(10_000))
const voice = strToU8("pretend voice")
const noVoice = strToU8("pretend no-voice")

/** Scenes with the same media and different clip lines, so they differ only in their manifests. */
async function makeScene(line: string) {
  const thumb = strToU8("pretend thumbnail")
  const manifest: SceneManifest = {
    formatVersion: SCENE_FORMAT_VERSION,
    id: "test-scene",
    title: "Test",
    media: {
      original: await describeMediaFile("original.mp4", MEDIA_TYPES.video, video, 10_000),
      voice: await describeMediaFile("voice.opus", MEDIA_TYPES.opus, voice, 10_000),
      noVoice: await describeMediaFile("no-voice.opus", MEDIA_TYPES.opus, noVoice, 10_000),
    },
    thumbnail: await describeThumbnail(thumb, 480, 270, 0),
    roles: [{ id: "r1", name: "Hildy" }],
    clips: [{ id: "c1", roleId: "r1", startMs: 1000, endMs: 2000, line }],
  }
  return createScenePackage(manifest, [video, voice, noVoice, thumb])
}

/** A host serving `hostCache` and a client fetching into its own cache. */
function setup(hostCache: SceneCache) {
  const [hostEnd, clientEnd] = createChannelPair(256 * 1024)
  new FileTransfer(hostEnd, (sha256) => hostCache.getFile(sha256))
  const clientCache = new SceneCache()
  const fetcher = new SceneFetcher(clientCache)
  return { fetcher, link: new FileTransfer(clientEnd), clientCache, clientEnd }
}

/** The hashes a channel end has asked for, in order. */
function wanted(end: FakeByteChannel): string[] {
  return end.sentFrames
    .filter((frame) => frame[0] === 0x01)
    .map((frame) => JSON.parse(strFromU8(frame.subarray(1))) as { type: string; sha256: string })
    .filter((message) => message.type === "want")
    .map((message) => message.sha256)
}

describe("SceneFetcher", () => {
  it("fetches a scene, caches it and reports progress up to the media total", async () => {
    const scene = await makeScene("Hello")
    const hostCache = new SceneCache()
    hostCache.add(scene)
    const { fetcher, link, clientCache } = setup(hostCache)

    const progress: number[] = []
    const got = await fetcher.fetch(scene.sceneHash, link, { onProgress: (p) => progress.push(p.received / p.total) })
    expect(got.manifest).toEqual(scene.manifest)
    expect(clientCache.getScene(scene.sceneHash)).toBe(got)
    expect(progress.at(-1)).toBe(1)
    expect(progress).toEqual([...progress].sort((a, b) => a - b))
  })

  it("asks only for the manifest when the media is already cached", async () => {
    const [first, second] = [await makeScene("Hello"), await makeScene("Goodbye")]
    const hostCache = new SceneCache()
    hostCache.add(first)
    hostCache.add(second)
    const { fetcher, link, clientEnd } = setup(hostCache)

    await fetcher.fetch(first.sceneHash, link)
    const before = wanted(clientEnd).length
    await fetcher.fetch(second.sceneHash, link)
    expect(wanted(clientEnd).slice(before)).toEqual([second.sceneHash])
    // And nothing at all for a scene it already has.
    await fetcher.fetch(first.sceneHash, link)
    expect(wanted(clientEnd).length).toBe(before + 1)
  })

  it("asks for shared media once when two scenes are fetched at the same time", async () => {
    const [first, second] = [await makeScene("Hello"), await makeScene("Goodbye")]
    const hostCache = new SceneCache()
    hostCache.add(first)
    hostCache.add(second)
    const { fetcher, link, clientEnd } = setup(hostCache)

    await Promise.all([fetcher.fetch(first.sceneHash, link), fetcher.fetch(second.sceneHash, link)])
    const asked = wanted(clientEnd)
    expect(asked.length).toBe(new Set(asked).size)
    // Two manifests, then the thumbnail and media they share once each.
    expect(asked.length).toBe(2 + 4)
  })

  it("rejects a scene the host doesn't have", async () => {
    const { fetcher, link } = setup(new SceneCache())
    await expect(fetcher.fetch("c".repeat(64), link)).rejects.toThrow("doesn't have")
  })

  it("gets just a manifest, and keeps it so fetching the scene later doesn't ask again", async () => {
    const scene = await makeScene("Hello")
    const hostCache = new SceneCache()
    hostCache.add(scene)
    const { fetcher, link, clientCache, clientEnd } = setup(hostCache)

    expect(await fetcher.getManifest(scene.sceneHash, link)).toEqual(scene.manifest)
    expect(wanted(clientEnd)).toEqual([scene.sceneHash])
    expect(clientCache.getScene(scene.sceneHash)).toBeUndefined()

    await fetcher.fetch(scene.sceneHash, link)
    expect(wanted(clientEnd).filter((h) => h === scene.sceneHash)).toHaveLength(1)
  })

  it("rejects a manifest that isn't one, without keeping it", async () => {
    const bogus = strToU8(JSON.stringify({ formatVersion: 99 }))
    const sha256 = await sha256Hex(bogus)
    const cache = new SceneCache()
    const fetcher = new SceneFetcher(cache)
    await expect(fetcher.getManifest(sha256, { request: () => Promise.resolve(bogus) })).rejects.toThrow("formatVersion")
    expect(cache.getFile(sha256)).toBeUndefined()
  })

  it("takes each scene from the source it's given, sharing media already on its way", async () => {
    const [starter, custom] = [await makeScene("Hello"), await makeScene("Goodbye")]
    const hostCache = new SceneCache()
    hostCache.add(starter)
    hostCache.add(custom)
    const { fetcher, link, clientEnd } = setup(hostCache)
    const fromHttp: string[] = []
    const http: FileSource = {
      request: (sha256, options) => {
        fromHttp.push(sha256)
        return link.request(sha256, options)
      },
    }

    await Promise.all([fetcher.fetch(starter.sceneHash, http), fetcher.fetch(custom.sceneHash, link)])
    // The starter scene's manifest and media came through `http`; the custom scene asked only for its manifest.
    expect(fromHttp).toEqual([starter.sceneHash, starter.manifest.thumbnail!.sha256, ...MEDIA_KEYS.map((k) => starter.manifest.media[k].sha256)])
    expect(wanted(clientEnd)).toHaveLength(2 + 4)
  })

  it("hands over the thumbnail before asking for any media", async () => {
    const scene = await makeScene("Hello")
    const hostCache = new SceneCache()
    hostCache.add(scene)
    const { fetcher, link, clientEnd } = setup(hostCache)
    let askedWhenThumbnailCame: string[] = []
    const got = await fetcher.fetch(scene.sceneHash, link, {
      onThumbnail: (bytes) => {
        expect(bytes).toEqual(strToU8("pretend thumbnail"))
        askedWhenThumbnailCame = wanted(clientEnd)
      },
    })
    expect(askedWhenThumbnailCame).toEqual([scene.sceneHash, scene.manifest.thumbnail!.sha256])
    expect(got.sceneHash).toBe(scene.sceneHash)
  })

  describe("cancelling", () => {
    /** A source that answers manifests and thumbnails at once and holds media until told, noting which downloads were cancelled. */
    function heldSource(...scenes: Awaited<ReturnType<typeof makeScene>>[]) {
      const files = new SceneCache()
      for (const scene of scenes) files.add(scene)
      const cancelled: string[] = []
      const held = new Map<string, () => void>()
      const src: FileSource = {
        request: (sha256, { signal }) => {
          const bytes = files.getFile(sha256)!
          const media = scenes.flatMap((s) => MEDIA_KEYS.map((k) => s.manifest.media[k].sha256))
          if (!media.includes(sha256)) return Promise.resolve(bytes)
          return new Promise((resolve, reject) => {
            held.set(sha256, () => resolve(bytes))
            ;(signal as AbortSignalLike).addEventListener("abort", () => {
              cancelled.push(sha256)
              reject(new Error("aborted"))
            })
          })
        },
      }
      return { src, cancelled, release: () => [...held.values()].forEach((go) => go()) }
    }
    const flush = () => new Promise<void>((resolve) => later(resolve))

    it("rejects a cancelled fetch and cancels its downloads", async () => {
      const scene = await makeScene("Hello")
      const { src, cancelled } = heldSource(scene)
      const fetcher = new SceneFetcher(new SceneCache())
      const canceller = new Canceller()
      const fetching = fetcher.fetch(scene.sceneHash, src, { signal: canceller.signal })
      await flush()
      canceller.abort()
      await expect(fetching).rejects.toThrow("cancelled")
      expect(cancelled.sort()).toEqual(MEDIA_KEYS.map((k) => scene.manifest.media[k].sha256).sort())
    })

    it("keeps downloading media another scene still wants", async () => {
      const [first, second] = [await makeScene("Hello"), await makeScene("Goodbye")]
      const { src, cancelled, release } = heldSource(first, second)
      const fetcher = new SceneFetcher(new SceneCache())
      const canceller = new Canceller()
      const dropped = fetcher.fetch(first.sceneHash, src, { signal: canceller.signal })
      const kept = fetcher.fetch(second.sceneHash, src)
      await flush()
      canceller.abort()
      await expect(dropped).rejects.toThrow("cancelled")
      expect(cancelled).toEqual([])
      release()
      expect((await kept).sceneHash).toBe(second.sceneHash)
    })

    it("starts afresh when a cancelled scene is wanted again", async () => {
      const scene = await makeScene("Hello")
      const { src, release } = heldSource(scene)
      const fetcher = new SceneFetcher(new SceneCache())
      const canceller = new Canceller()
      const dropped = fetcher.fetch(scene.sceneHash, src, { signal: canceller.signal })
      await flush()
      canceller.abort()
      await expect(dropped).rejects.toThrow("cancelled")
      const again = fetcher.fetch(scene.sceneHash, src)
      await flush()
      release()
      expect((await again).sceneHash).toBe(scene.sceneHash)
    })
  })
})
