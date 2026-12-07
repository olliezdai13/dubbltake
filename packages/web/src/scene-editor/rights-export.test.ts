import { MEDIA_TYPES, unpackDubbl } from "@dubbltake/shared"
import { describe, expect, it } from "vitest"
import { exportDubbl, type LocalScene } from "./load-scene"
import { draftFrom, finishRights, type RightsDraft } from "./rights"

/** Just what exportDubbl reads: the scene's id and its three media files. */
const scene = {
  id: "harbour",
  media: {
    original: { file: "original.mp4", type: MEDIA_TYPES.video, bytes: new Uint8Array([1, 2, 3]), durationMs: 10_000 },
    voice: { file: "voice.opus", type: MEDIA_TYPES.opus, bytes: new Uint8Array([4, 5]), durationMs: 10_000 },
    noVoice: { file: "no-voice.opus", type: MEDIA_TYPES.opus, bytes: new Uint8Array([6]), durationMs: 10_000 },
  },
} as unknown as LocalScene

const edits = {
  title: "Harbour",
  roles: [{ id: "r1", name: "Keeper" }],
  clips: [{ id: "c1", roleId: "r1", startMs: 0, endMs: 1000, line: "Ahoy" }],
  thumbnail: { bytes: new Uint8Array([0xff, 0xd8, 0xff]), width: 480, height: 270, atMs: 1000 },
}

async function savedManifest(draft: RightsDraft, source = "Harbour Lights") {
  const { rights, problem } = finishRights(draft, source)
  expect(problem).toBeUndefined()
  const { bytes } = await exportDubbl(scene, { ...edits, source, rights })
  return (await unpackDubbl(bytes)).manifest
}

async function saved(draft: RightsDraft) {
  return (await savedManifest(draft)).rights
}

describe("exporting a scene's rights", () => {
  const typed: RightsDraft = {
    ...draftFrom(undefined),
    licence: "CC-BY-4.0",
    sourceUrl: "https://example.org",
    attribution: "Example Studio",
  }

  it("saves a picked licence's record", async () => {
    expect((await saved(typed))?.licence).toBe("CC-BY-4.0")
  })

  it("saves no record after the licence is set back to None, though the fields were filled", async () => {
    expect(await saved({ ...typed, licence: "" })).toBeUndefined()
  })

  it("drops the record of an opened scene when its licence is set to None", async () => {
    const opened = draftFrom(await saved(typed))
    expect(await saved({ ...opened, licence: "" })).toBeUndefined()
  })

  it("saves the Source title as the scene's source and its rights record's title", async () => {
    const manifest = await savedManifest(typed)
    expect(manifest.source).toBe("Harbour Lights")
    expect(manifest.rights?.title).toBe("Harbour Lights")
  })

  it("saves a Source title without any rights record", async () => {
    const manifest = await savedManifest({ ...typed, licence: "" })
    expect(manifest.source).toBe("Harbour Lights")
    expect(manifest.rights).toBeUndefined()
  })

  it("saves no source when the Source title is empty", async () => {
    expect(await savedManifest({ ...typed, licence: "" }, "")).not.toHaveProperty("source")
  })

  it("saves the thumbnail into the scene", async () => {
    const { bytes } = await exportDubbl(scene, edits)
    const pkg = await unpackDubbl(bytes)
    expect(pkg.manifest.formatVersion).toBe(3)
    expect(pkg.manifest.thumbnail).toMatchObject({ file: "thumbnail.jpg", type: "image/jpeg", width: 480, height: 270, atMs: 1000, bytes: 3 })
  })
})
