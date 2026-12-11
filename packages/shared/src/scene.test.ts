import { describe, expect, it } from "vitest"
import {
  sceneSourceTitle,
  MEDIA_TYPES,
  newSceneId,
  parseSceneManifest,
  SCENE_FORMAT_VERSION,
  SCENE_LIMITS,
  secondsToMs,
  slugify,
  uniqueSceneId,
  type MediaFile,
} from "./scene.js"

const hash = (char: string) => char.repeat(64)

const mediaFile = (file: string, type: string, sha: string, durationMs = 60_000): MediaFile => ({
  file,
  type,
  sha256: hash(sha),
  bytes: 1000,
  durationMs,
})

const media = () => ({
  original: mediaFile("original.mp4", MEDIA_TYPES.video, "a"),
  voice: mediaFile("voice.opus", MEDIA_TYPES.opus, "b"),
  noVoice: mediaFile("no-voice.opus", MEDIA_TYPES.opus, "c"),
})

const thumbnail = (overrides: Record<string, unknown> = {}) => ({
  file: "thumbnail.jpg",
  type: "image/jpeg",
  sha256: hash("d"),
  bytes: 20_000,
  width: 480,
  height: 270,
  atMs: 1000,
  ...overrides,
})

const clip = (id: string, startMs: number, endMs: number, roleId = "r1") => ({ id, roleId, startMs, endMs, line: "" })

const manifest = (overrides: Record<string, unknown> = {}) => ({
  formatVersion: SCENE_FORMAT_VERSION,
  id: "test-scene",
  title: "Test",
  media: media(),
  thumbnail: thumbnail(),
  roles: [
    { id: "r1", name: "Hildy" },
    { id: "r2", name: "Walter" },
  ],
  clips: [],
  ...overrides,
})

describe("parseSceneManifest", () => {
  it("accepts a valid manifest and sorts its clips", () => {
    const parsed = parseSceneManifest(manifest({ clips: [clip("b", 5000, 6000), clip("a", 1000, 2000, "r2")] }))
    expect(parsed.clips.map((c) => c.id)).toEqual(["a", "b"])
  })

  it("allows overlapping clips and roles with no clips", () => {
    const parsed = parseSceneManifest(manifest({ clips: [clip("a", 0, 3000), clip("b", 2500, 4000)] }))
    expect(parsed.clips).toHaveLength(2)
    expect(parsed.roles).toHaveLength(2)
  })

  it("defaults a missing line to an empty string", () => {
    const parsed = parseSceneManifest(manifest({ clips: [{ id: "a", roleId: "r1", startMs: 0, endMs: 1 }] }))
    expect(parsed.clips[0].line).toBe("")
  })

  it("ignores unknown fields, so newer scenes with optional extras still load", () => {
    const parsed = parseSceneManifest(manifest({ roleVoices: {} }))
    expect(parsed).not.toHaveProperty("roleVoices")
  })

  it("keeps a valid rights record", () => {
    const rights = {
      title: "Harbour Lights",
      sourceUrl: "https://example.org",
      licence: "PD-US-UK",
      attribution: "",
      jurisdictionsChecked: ["US", "UK"],
      dateVerified: "2026-11-08",
    }
    expect(parseSceneManifest(manifest({ rights })).rights).toEqual(rights)
  })

  it("loads a scene whose licence isn't a known id, without its rights record", () => {
    const rights = {
      title: "Harbour Lights",
      sourceUrl: "https://example.org",
      licence: "Public domain (US and UK)",
      attribution: "",
      jurisdictionsChecked: ["US", "UK"],
      dateVerified: "2026-11-08",
    }
    expect(parseSceneManifest(manifest({ rights })).rights).toBeUndefined()
    expect(parseSceneManifest(manifest({ rights: { ...rights, licence: "CC-BY-ND-4.0" } })).rights).toBeUndefined()
    expect(parseSceneManifest(manifest({ rights: { ...rights, licence: "CC-BY-NC-ND-4.0" } })).rights).toBeUndefined()
  })

  it("keeps a non-commercial licence's rights record", () => {
    for (const licence of ["CC-BY-NC-4.0", "CC-BY-NC-SA-2.0"]) {
      const rights = { title: "Harbour Lights", sourceUrl: "https://example.org", licence, attribution: "Example Studio", jurisdictionsChecked: ["US", "UK"], dateVerified: "2026-11-30" }
      expect(parseSceneManifest(manifest({ rights })).rights).toEqual(rights)
    }
  })

  it("keeps a source title, tidied to one line, and drops a blank one", () => {
    expect(parseSceneManifest(manifest({ source: " Night\nFerry " })).source).toBe("Night Ferry")
    expect(parseSceneManifest(manifest({ source: "  " }))).not.toHaveProperty("source")
    expect(() => parseSceneManifest(manifest({ source: 42 }))).toThrow("source must be a string")
  })

  it("reads the film a scene is from out of its source, or an older scene's rights record", () => {
    const rights = { title: "Harbour Lights", sourceUrl: "https://example.org", licence: "PD-US-UK", attribution: "", jurisdictionsChecked: ["US"], dateVerified: "2026-11-08" }
    expect(sceneSourceTitle(parseSceneManifest(manifest({ source: "Night Ferry", rights })))).toBe("Night Ferry")
    expect(sceneSourceTitle(parseSceneManifest(manifest({ rights })))).toBe("Harbour Lights")
    expect(sceneSourceTitle(parseSceneManifest(manifest()))).toBe("")
  })

  it("keeps a version 3 scene's thumbnail", () => {
    expect(parseSceneManifest(manifest()).thumbnail).toEqual(thumbnail())
  })

  it("still reads a version 2 scene, which has no thumbnail", () => {
    const parsed = parseSceneManifest(manifest({ formatVersion: 2, thumbnail: undefined }))
    expect(parsed.formatVersion).toBe(2)
    expect(parsed.thumbnail).toBeUndefined()
  })

  it.each([
    ["not an object", null, /JSON object/],
    ["a version 3 scene without a thumbnail", manifest({ thumbnail: undefined }), /needs a thumbnail/],
    ["a thumbnail that isn't a JPEG", manifest({ thumbnail: thumbnail({ type: "image/png" }) }), /thumbnail.type/],
    ["a thumbnail too big to download", manifest({ thumbnail: thumbnail({ bytes: 300 * 1024 }) }), /larger than 200 KB/],
    ["a thumbnail wider than 480", manifest({ thumbnail: thumbnail({ width: 640 }) }), /at most 480x270/],
    ["a thumbnail from after the end", manifest({ thumbnail: thumbnail({ atMs: 61_000 }) }), /after the scene ends/],
    ["a thumbnail named like a media file", manifest({ thumbnail: thumbnail({ file: "voice.opus" }) }), /own file name/],
    ["the old v1 format", { ...manifest(), formatVersion: 1 }, /formatVersion/],
    ["an id that isn't a slug", manifest({ id: "My Scene" }), /kebab-case/],
    ["missing media", manifest({ media: undefined }), /media must be an object/],
    ["WAV stems", manifest({ media: { ...media(), voice: mediaFile("voice.wav", "audio/wav", "b") } }), /media.voice.type/],
    ["a bad hash", manifest({ media: { ...media(), original: { ...media().original, sha256: "ABC" } } }), /sha256/],
    ["a file name with a folder", manifest({ media: { ...media(), voice: mediaFile("../voice.opus", MEDIA_TYPES.opus, "b") } }), /plain file name/],
    ["two media with one file name", manifest({ media: { ...media(), voice: mediaFile("no-voice.opus", MEDIA_TYPES.opus, "b") } }), /own file name/],
    ["a stem shorter than the video", manifest({ media: { ...media(), noVoice: mediaFile("no-voice.opus", MEDIA_TYPES.opus, "c", 59_000) } }), /line up/],
    ["a scene over the length limit", manifest({ media: { original: mediaFile("o.mp4", MEDIA_TYPES.video, "a", 11 * 60_000), voice: mediaFile("v.opus", MEDIA_TYPES.opus, "b", 11 * 60_000), noVoice: mediaFile("n.opus", MEDIA_TYPES.opus, "c", 11 * 60_000) } }), /longer than/],
    ["duplicate role ids", manifest({ roles: [{ id: "r1", name: "A" }, { id: "r1", name: "B" }] }), /used twice/],
    ["a clip with an unknown role", manifest({ clips: [clip("a", 0, 1000, "nobody")] }), /not one of the scene's roles/],
    ["a clip ending before it starts", manifest({ clips: [clip("a", 2000, 1000)] }), /end after it starts/],
    ["a zero-length clip", manifest({ clips: [clip("a", 2000, 2000)] }), /end after it starts/],
    ["a clip past the end of the scene", manifest({ clips: [clip("a", 59_000, 61_000)] }), /ends after the scene/],
    ["fractional milliseconds", manifest({ clips: [clip("a", 0.5, 1000)] }), /whole number/],
    ["duplicate clip ids", manifest({ clips: [clip("a", 0, 1000), clip("a", 2000, 3000)] }), /used twice/],
  ])("rejects %s", (_name, json, error) => {
    expect(() => parseSceneManifest(json)).toThrow(error)
  })
})

describe("helpers", () => {
  it("converts seconds to whole milliseconds", () => {
    expect(secondsToMs(1.2345)).toBe(1235)
    expect(secondsToMs(0.1 + 0.2)).toBe(300)
  })

  it("makes scene ids from names", () => {
    expect(slugify("  Harbour Lights: Dockside! ")).toBe("harbour-lights-dockside")
    expect(slugify("!!!")).toBe("scene")
  })

  it("gives new scenes distinct ids, even with the same name", () => {
    const ids = new Set(Array.from({ length: 100 }, () => uniqueSceneId("Harbour Lights")))
    expect(ids.size).toBe(100)
    for (const id of ids) expect(id).toMatch(/^harbour-lights-[a-z0-9]{6}$/)
  })

  it("keeps new scene ids valid and within the length limit", () => {
    const long = uniqueSceneId("a".repeat(56) + " " + "b".repeat(20))
    expect(long.length).toBeLessThanOrEqual(SCENE_LIMITS.maxIdLength)
    expect(long).toMatch(/^a{56}-[a-z0-9]{6}$/)
    expect(uniqueSceneId("!!!")).toMatch(/^scene-[a-z0-9]{6}$/)
  })

  it("makes distinct prefixed ids", () => {
    const ids = new Set(Array.from({ length: 100 }, () => newSceneId("c")))
    expect(ids.size).toBe(100)
    for (const id of ids) expect(id).toMatch(/^c_[a-z0-9]{8}$/)
  })
})
