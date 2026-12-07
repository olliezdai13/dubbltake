import { strToU8 } from "fflate"
import { describe, expect, it } from "vitest"
import { catalogEntry, parseCatalog, type CatalogEntry } from "./catalog.js"
import { MEDIA_TYPES, SCENE_FORMAT_VERSION, type RightsRecord, type SceneManifest } from "./scene.js"
import { createScenePackage, describeMediaFile, describeThumbnail } from "./scene-package.js"

const rights: RightsRecord = {
  title: "Harbour Lights",
  sourceUrl: "https://example.org/harbour-lights",
  licence: "CC-BY-4.0",
  attribution: "Example Studio",
  jurisdictionsChecked: ["US", "UK"],
  dateVerified: "2026-11-25",
}

async function makeScene(withRights = true) {
  const thumb = strToU8("thumb")
  const media = [strToU8("video"), strToU8("voice"), strToU8("no voice")]
  const manifest: SceneManifest = {
    formatVersion: SCENE_FORMAT_VERSION,
    id: "harbour-lights",
    title: "Harbour Lights",
    media: {
      original: await describeMediaFile("original.mp4", MEDIA_TYPES.video, media[0], 60_000),
      voice: await describeMediaFile("voice.opus", MEDIA_TYPES.opus, media[1], 60_000),
      noVoice: await describeMediaFile("no-voice.opus", MEDIA_TYPES.opus, media[2], 60_000),
    },
    thumbnail: await describeThumbnail(thumb, 480, 270, 0),
    roles: [
      { id: "r1", name: "Keeper" },
      { id: "r2", name: "Sailor" },
      { id: "r3", name: "Silent" },
    ],
    clips: [
      { id: "c1", roleId: "r1", startMs: 0, endMs: 1000, line: "Ahoy" },
      { id: "c2", roleId: "r2", startMs: 2000, endMs: 3000, line: "Ahoy there" },
      { id: "c3", roleId: "r1", startMs: 4000, endMs: 5000, line: "Fog's in" },
    ],
  }
  if (withRights) manifest.rights = rights
  return createScenePackage(manifest, [...media, thumb])
}

const entry = (overrides: Partial<Record<keyof CatalogEntry, unknown>> & Record<string, unknown> = {}) => ({
  sceneHash: "a".repeat(64),
  id: "harbour-lights",
  title: "Harbour Lights",
  durationMs: 60_000,
  roles: 2,
  lines: 3,
  bytes: 1234,
  licence: "CC-BY-4.0",
  addedAt: "2026-11-25",
  ...overrides,
})

describe("catalogEntry", () => {
  it("describes a scene from its manifest", async () => {
    const pkg = await makeScene()
    expect(catalogEntry(pkg, "2026-11-25")).toEqual({
      sceneHash: pkg.sceneHash,
      id: "harbour-lights",
      title: "Harbour Lights",
      durationMs: 60_000,
      // The role with no lines isn't counted.
      roles: 2,
      lines: 3,
      bytes: pkg.manifestBytes.length + "video".length + "voice".length + "no voice".length + "thumb".length,
      licence: "CC-BY-4.0",
      addedAt: "2026-11-25",
      thumbnailSha256: pkg.manifest.thumbnail!.sha256,
      pack: pkg.manifest.rights!.title,
    })
  })

  it("refuses a scene with no rights record", async () => {
    const pkg = await makeScene(false)
    expect(() => catalogEntry(pkg, "2026-11-25")).toThrow("no rights record")
  })

  it("refuses a date that isn't one", async () => {
    const pkg = await makeScene()
    expect(() => catalogEntry(pkg, "yesterday")).toThrow("addedAt")
  })

  it("reads back what it makes", async () => {
    const made = catalogEntry(await makeScene(), "2026-11-25")
    const json = JSON.parse(JSON.stringify({ formatVersion: 1, scenes: [made] }))
    expect(parseCatalog(json).scenes).toEqual([made])
  })
})

describe("parseCatalog", () => {
  it("keeps entries in order and ignores fields it doesn't know", () => {
    const scenes = [entry({ poster: "x" }), entry({ sceneHash: "b".repeat(64), id: "second" })]
    const parsed = parseCatalog({ formatVersion: 1, scenes, publishedBy: "someone" })
    expect(parsed.scenes.map((s) => s.id)).toEqual(["harbour-lights", "second"])
    expect(parsed.scenes[0]).not.toHaveProperty("poster")
  })

  it.each([
    ["not an object", []],
    ["another format version", { formatVersion: 2, scenes: [] }],
    ["scenes not a list", { formatVersion: 1, scenes: {} }],
  ])("refuses %s", (_, json) => {
    expect(() => parseCatalog(json)).toThrow()
  })

  it.each([
    ["a bad hash", { sceneHash: "XYZ" }],
    ["an id that isn't a slug", { id: "Harbour Lights" }],
    ["an empty title", { title: "  " }],
    ["no length", { durationMs: 0 }],
    ["a length past the scene limit", { durationMs: 11 * 60_000 }],
    ["no roles", { roles: 0 }],
    ["fewer lines than roles", { roles: 3, lines: 2 }],
    ["a fractional size", { bytes: 1.5 }],
    ["a licence this client doesn't know", { licence: "CC-BY-9.0" }],
    ["a no-derivatives licence", { licence: "CC-BY-ND-4.0" }],
    ["a non-commercial no-derivatives licence", { licence: "CC-BY-NC-ND-4.0" }],
    ["a date that isn't one", { addedAt: "last week" }],
  ])("leaves out an entry with %s", (_, overrides) => {
    const parsed = parseCatalog({ formatVersion: 1, scenes: [entry(overrides), entry({ sceneHash: "b".repeat(64) })] })
    expect(parsed.scenes.map((s) => s.sceneHash)).toEqual(["b".repeat(64)])
  })

  it("keeps an entry under a non-commercial licence", () => {
    const scenes = parseCatalog({ formatVersion: 1, scenes: [entry({ licence: "CC-BY-NC-SA-4.0" })] }).scenes
    expect(scenes.map((s) => s.licence)).toEqual(["CC-BY-NC-SA-4.0"])
  })

  it("keeps a thumbnail hash, and drops a bad one without losing the scene", () => {
    const good = parseCatalog({ formatVersion: 1, scenes: [entry({ thumbnailSha256: "c".repeat(64) })] }).scenes[0]
    expect(good.thumbnailSha256).toBe("c".repeat(64))
    const bad = parseCatalog({ formatVersion: 1, scenes: [entry({ thumbnailSha256: "../x" })] }).scenes
    expect(bad).toHaveLength(1)
    expect(bad[0]).not.toHaveProperty("thumbnailSha256")
  })

  it("keeps a pack name on one line, and drops an empty or bad one without losing the scene", () => {
    expect(parseCatalog({ formatVersion: 1, scenes: [entry({ pack: " Harbour\nLights " })] }).scenes[0].pack).toBe("Harbour Lights")
    for (const pack of ["  ", 42]) {
      const scenes = parseCatalog({ formatVersion: 1, scenes: [entry({ pack })] }).scenes
      expect(scenes).toHaveLength(1)
      expect(scenes[0]).not.toHaveProperty("pack")
    }
  })

  it("lists a scene once, the first time it appears", () => {
    const parsed = parseCatalog({ formatVersion: 1, scenes: [entry({ title: "First" }), entry({ title: "Again" })] })
    expect(parsed.scenes.map((s) => s.title)).toEqual(["First"])
  })

  it("trims titles to one line", () => {
    expect(parseCatalog({ formatVersion: 1, scenes: [entry({ title: " Harbour\nLights " })] }).scenes[0].title).toBe("Harbour Lights")
  })
})
