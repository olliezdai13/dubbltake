import { strFromU8, strToU8, unzipSync, zipSync } from "fflate"
import { describe, expect, it, vi } from "vitest"
import { MEDIA_TYPES, SCENE_FORMAT_VERSION, type SceneManifest } from "./scene.js"
import {
  createScenePackage,
  describeMediaFile,
  describeThumbnail,
  encodeManifest,
  MANIFEST_FILE_NAME,
  openScenePackage,
  dubblSize,
  packDubbl,
  sha256Hex,
  thumbnailOf,
  unpackDubbl,
  writeDubbl,
} from "./scene-package.js"
import { concatChunks } from "./zip-archive.js"

const bytes = (text: string) => strToU8(text)

async function makeScene(clipEndMs = 2000) {
  const thumb = bytes("pretend thumbnail")
  const video = bytes("pretend video")
  const voice = bytes("pretend voice")
  const noVoice = bytes("pretend no-voice")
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
    clips: [{ id: "c1", roleId: "r1", startMs: 1000, endMs: clipEndMs, line: "Hello" }],
  }
  return createScenePackage(manifest, [video, voice, noVoice, thumb])
}

describe("sha256Hex", () => {
  it("matches the standard test vector", async () => {
    expect(await sha256Hex(bytes("abc"))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
  })
})

describe("canonical .dubbl files", () => {
  it("packs a scene to the same bytes every time, at any clock time", async () => {
    const pkg = await makeScene()
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date("2026-01-01T00:00:00Z"))
      const first = packDubbl(pkg)
      vi.setSystemTime(new Date("2031-07-09T13:45:12Z"))
      expect(packDubbl(pkg)).toEqual(first)
    } finally {
      vi.useRealTimers()
    }
  })

  it("packs a scene read back from its own .dubbl to the same bytes", async () => {
    const pkg = await makeScene()
    const packed = packDubbl(pkg)
    expect(packDubbl(await unpackDubbl(packed))).toEqual(packed)
  })

  it("knows its size from the manifest alone", async () => {
    const pkg = await makeScene()
    expect(dubblSize(pkg.manifestBytes, pkg.manifest)).toBe(packDubbl(pkg).length)
  })

  it("streams the same bytes packDubbl makes, reading files in pieces", async () => {
    const pkg = await makeScene()
    const chunks: Uint8Array[] = []
    await writeDubbl(
      pkg.manifestBytes,
      pkg.manifest,
      async function* (sha256) {
        const bytes = pkg.files.get(sha256)!
        for (let i = 0; i < bytes.length; i += 3) yield bytes.subarray(i, i + 3)
      },
      (chunk) => chunks.push(chunk.slice()),
    )
    expect(concatChunks(chunks)).toEqual(packDubbl(pkg))
  })

  it("refuses to stream a file whose length doesn't match the manifest", async () => {
    const pkg = await makeScene()
    const write = writeDubbl(
      pkg.manifestBytes,
      pkg.manifest,
      async function* () {
        yield bytes("short")
      },
      () => {},
    )
    await expect(write).rejects.toThrow(/shorter|longer/)
  })

  it("still reads .dubbl files packed the old way", async () => {
    const pkg = await makeScene()
    const entries: Record<string, Uint8Array> = { [MANIFEST_FILE_NAME]: pkg.manifestBytes }
    entries["original.mp4"] = pkg.files.get(pkg.manifest.media.original.sha256)!
    entries["voice.opus"] = pkg.files.get(pkg.manifest.media.voice.sha256)!
    entries["no-voice.opus"] = pkg.files.get(pkg.manifest.media.noVoice.sha256)!
    entries["thumbnail.jpg"] = pkg.files.get(pkg.manifest.thumbnail!.sha256)!
    const old = zipSync(entries, { level: 0 })
    const unpacked = await unpackDubbl(old)
    expect(unpacked.sceneHash).toBe(pkg.sceneHash)
    // Same scene, but the zip around it is now the canonical one.
    expect(packDubbl(unpacked)).toEqual(packDubbl(pkg))
  })
})

describe(".dubbl round trip", () => {
  it("unpacks to the same scene, hash and media", async () => {
    const pkg = await makeScene()
    const unpacked = await unpackDubbl(packDubbl(pkg))
    expect(unpacked.manifest).toEqual(pkg.manifest)
    expect(unpacked.sceneHash).toBe(pkg.sceneHash)
    expect(unpacked.manifestBytes).toEqual(pkg.manifestBytes)
    expect([...unpacked.files.keys()].sort()).toEqual([...pkg.files.keys()].sort())
  })

  it("stores media without compressing it", async () => {
    const pkg = await makeScene()
    const packed = packDubbl(pkg)
    const contentBytes = pkg.manifestBytes.length + [...pkg.files.values()].reduce((n, f) => n + f.length, 0)
    // Store mode only adds headers; deflate would have changed the content size instead.
    expect(packed.length).toBeGreaterThan(contentBytes)
    expect(strFromU8(packed, true)).toContain("pretend video")
  })
})

describe("scene and media hashes", () => {
  it("a timing edit changes the scene hash but no media hash", async () => {
    const before = await makeScene(2000)
    const after = await makeScene(2500)
    expect(after.sceneHash).not.toBe(before.sceneHash)
    expect([...after.files.keys()]).toEqual([...before.files.keys()])
  })

  it("opens from a hash-keyed cache, the way a peer transfer will", async () => {
    const pkg = await makeScene()
    const cache = new Map(pkg.files)
    const reopened = await openScenePackage(pkg.manifestBytes, (media) => cache.get(media.sha256))
    expect(reopened.sceneHash).toBe(pkg.sceneHash)
  })
})

describe("unpackDubbl rejects", () => {
  async function zipWith(changes: Record<string, Uint8Array | undefined>) {
    const pkg = await makeScene()
    const entries: Record<string, Uint8Array> = { [MANIFEST_FILE_NAME]: pkg.manifestBytes }
    for (const media of Object.values(pkg.manifest.media)) entries[media.file] = pkg.files.get(media.sha256)!
    for (const [name, value] of Object.entries(changes)) {
      if (value) entries[name] = value
      else delete entries[name]
    }
    return zipSync(entries, { level: 0 })
  }

  it("something that isn't a zip", async () => {
    await expect(unpackDubbl(bytes("hello"))).rejects.toThrow(/isn't a readable zip/)
  })

  it("a zip with no manifest", async () => {
    await expect(unpackDubbl(await zipWith({ [MANIFEST_FILE_NAME]: undefined }))).rejects.toThrow(/no manifest.json/)
  })

  it("a missing media file", async () => {
    await expect(unpackDubbl(await zipWith({ "voice.opus": undefined }))).rejects.toThrow(/Missing file voice.opus/)
  })

  it("a media file whose bytes were swapped (same length)", async () => {
    await expect(unpackDubbl(await zipWith({ "voice.opus": bytes("pretend VOICE") }))).rejects.toThrow(/doesn't match its hash/)
  })

  it("a media file of the wrong length", async () => {
    await expect(unpackDubbl(await zipWith({ "voice.opus": bytes("short") }))).rejects.toThrow(/bytes, but the manifest says/)
  })

  it("an invalid manifest", async () => {
    const bad = encodeManifest({ formatVersion: 1 } as unknown as SceneManifest)
    await expect(unpackDubbl(await zipWith({ [MANIFEST_FILE_NAME]: bad }))).rejects.toThrow(/formatVersion/)
  })

describe("thumbnails", () => {
  it("packs and unpacks the thumbnail with the scene", async () => {
    const pkg = await makeScene()
    const back = await unpackDubbl(packDubbl(pkg))
    expect(thumbnailOf(back)).toEqual(strToU8("pretend thumbnail"))
    expect(back.sceneHash).toBe(pkg.sceneHash)
  })

  it("opens a version 2 scene, which has none", async () => {
    const pkg = await makeScene()
    const { thumbnail: _, ...rest } = pkg.manifest
    const v2 = await createScenePackage({ ...rest, formatVersion: 2 }, [...pkg.files.values()])
    const back = await unpackDubbl(packDubbl(v2))
    expect(back.manifest.formatVersion).toBe(2)
    expect(thumbnailOf(back)).toBeUndefined()
  })

  it("refuses a .dubbl missing its thumbnail", async () => {
    const pkg = await makeScene()
    const entries = unzipSync(packDubbl(pkg))
    delete entries["thumbnail.jpg"]
    await expect(unpackDubbl(zipSync(entries))).rejects.toThrow(/Missing file thumbnail.jpg/)
  })
})
})
