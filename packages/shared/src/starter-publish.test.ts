import { strToU8 } from "fflate"
import { describe, expect, it } from "vitest"
import { MEDIA_KEYS, MEDIA_TYPES, SCENE_FORMAT_VERSION, type SceneManifest } from "./scene.js"
import { createScenePackage, describeMediaFile, describeThumbnail, type ScenePackage } from "./scene-package.js"
import { buildStarterPack } from "./starter-publish.js"

async function makeScene(id: string, { rights = true, video = `video ${id}` } = {}): Promise<ScenePackage> {
  const thumb = strToU8(`thumb ${id}`)
  const media = [strToU8(video), strToU8(`voice ${id}`), strToU8(`no voice ${id}`)]
  const manifest: SceneManifest = {
    formatVersion: SCENE_FORMAT_VERSION,
    id,
    title: `Scene ${id}`,
    media: {
      original: await describeMediaFile("original.mp4", MEDIA_TYPES.video, media[0], 30_000),
      voice: await describeMediaFile("voice.opus", MEDIA_TYPES.opus, media[1], 30_000),
      noVoice: await describeMediaFile("no-voice.opus", MEDIA_TYPES.opus, media[2], 30_000),
    },
    thumbnail: await describeThumbnail(thumb, 480, 270, 0),
    roles: [{ id: "r1", name: "Keeper" }],
    clips: [{ id: "c1", roleId: "r1", startMs: 0, endMs: 1000, line: "Ahoy" }],
  }
  if (rights) {
    manifest.rights = {
      title: "Harbour Lights",
      sourceUrl: "https://example.org",
      licence: "CC0-1.0",
      attribution: "",
      jurisdictionsChecked: ["US", "UK"],
      dateVerified: "2026-11-25",
    }
  }
  return createScenePackage(manifest, [...media, thumb])
}

describe("buildStarterPack", () => {
  it("hosts every scene's manifest and media by hash, typed, with a catalog in list order", async () => {
    const [a, b] = [await makeScene("alpha"), await makeScene("bravo")]
    const { files, catalog } = buildStarterPack([
      { pkg: b, addedAt: "2026-11-20" },
      { pkg: a, addedAt: "2026-11-25" },
    ])
    expect(catalog.scenes.map((s) => [s.id, s.addedAt])).toEqual([
      ["bravo", "2026-11-20"],
      ["alpha", "2026-11-25"],
    ])
    expect(files.size).toBe(10)
    expect(files.get(a.sceneHash)).toEqual({ bytes: a.manifestBytes, contentType: "application/json" })
    const video = a.manifest.media.original
    expect(files.get(video.sha256)?.contentType).toBe("video/mp4")
    expect(files.get(a.manifest.media.voice.sha256)?.contentType).toBe(MEDIA_TYPES.opus)
    for (const key of MEDIA_KEYS) expect(files.has(b.manifest.media[key].sha256)).toBe(true)
  })

  it("hosts a file two scenes share once", async () => {
    const [a, b] = [await makeScene("alpha", { video: "same" }), await makeScene("bravo", { video: "same" })]
    expect(buildStarterPack([{ pkg: a, addedAt: "2026-11-25" }, { pkg: b, addedAt: "2026-11-25" }]).files.size).toBe(9)
  })

  it("refuses a scene without a rights record", async () => {
    const pkg = await makeScene("alpha", { rights: false })
    expect(() => buildStarterPack([{ pkg, addedAt: "2026-11-25" }])).toThrow("no rights record")
  })

  it("refuses a scene without a thumbnail", async () => {
    const pkg = await makeScene("alpha")
    const { thumbnail: _, ...rest } = pkg.manifest
    const v2 = await createScenePackage({ ...rest, formatVersion: 2 }, [...pkg.files.values()])
    expect(() => buildStarterPack([{ pkg: v2, addedAt: "2026-11-25" }])).toThrow("no thumbnail")
  })

  it("refuses two versions of one scene", async () => {
    const [v1, v2] = [await makeScene("alpha"), await makeScene("alpha", { video: "recut" })]
    expect(() => buildStarterPack([{ pkg: v1, addedAt: "2026-11-25" }, { pkg: v2, addedAt: "2026-11-25" }])).toThrow('id "alpha"')
  })

  it("names both files when two scenes share an id", async () => {
    const [a, b] = [await makeScene("alpha"), await makeScene("alpha", { video: "another cut" })]
    expect(() =>
      buildStarterPack([
        { pkg: a, addedAt: "2026-11-25", file: "first.dubbl" },
        { pkg: b, addedAt: "2026-11-25", file: "second.dubbl" },
      ]),
    ).toThrow('first.dubbl and second.dubbl both have the id "alpha"')
  })
})
