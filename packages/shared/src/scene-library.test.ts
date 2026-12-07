import { strToU8 } from "fflate"
import { describe, expect, it } from "vitest"
import { describeImport, importScenes, type ImportItem } from "./library-import.js"
import { packDubbl, unpackDubbl, type ScenePackage } from "./scene-package.js"
import { libraryScene } from "./testing/library-fixtures.js"
import { compareModified, LIBRARY_PIECE_BYTES, MemoryLibraryStorage, planImport, SceneLibrary, type VersionChoice } from "./scene-library.js"

function clockFrom(start: string) {
  let t = Date.parse(start)
  return () => new Date((t += 60_000))
}

async function openLibrary(storage = new MemoryLibraryStorage()) {
  const library = await SceneLibrary.open(storage, { now: clockFrom("2026-11-30T10:00:00Z") })
  return { storage, library }
}

describe("SceneLibrary", () => {
  it("keeps a scene and lists it, with its numbers", async () => {
    const { library } = await openLibrary()
    const pkg = await libraryScene("alpha")
    const scene = await library.add(pkg, { via: "upload", quality: "low" })
    expect(library.getScenes()).toEqual([scene])
    expect(scene).toMatchObject({ sceneHash: pkg.sceneHash, via: "upload", quality: "low", roles: 2, lines: 2 })
    expect(library.has(pkg.sceneHash)).toBe(true)
  })

  it("stores a file two scenes share once, and frees it only when neither uses it", async () => {
    const { library, storage } = await openLibrary()
    const a = await libraryScene("alpha", { video: "same video" })
    const b = await libraryScene("beta", { video: "same video" })
    await library.add(a, { via: "upload" })
    await library.add(b, { via: "upload" })
    const video = a.manifest.media.original.sha256
    expect(storage.files.size).toBe(7)
    const both = library.usage().bytes
    await library.remove([a.sceneHash])
    expect(storage.files.has(video)).toBe(true)
    expect(library.usage().bytes).toBeLessThan(both)
    await library.remove([b.sceneHash])
    expect(storage.files.size).toBe(0)
    expect(library.usage()).toEqual({ scenes: 0, bytes: 0 })
  })

  it("gives a scene already here back unchanged", async () => {
    const { library } = await openLibrary()
    const pkg = await libraryScene("alpha")
    const first = await library.add(pkg, { via: "upload" })
    expect(await library.add(pkg, { via: "shared" })).toBe(first)
    expect(library.getScenes()).toHaveLength(1)
  })

  it("replaces other versions, keeping the first date added", async () => {
    const { library, storage } = await openLibrary()
    const old = await libraryScene("alpha", { line: "Old line" })
    const fresh = await libraryScene("alpha", { line: "New line" })
    const first = await library.add(old, { via: "upload" })
    const second = await library.add(fresh, { via: "shared", replace: [old.sceneHash] })
    expect(library.getScenes().map((s) => s.sceneHash)).toEqual([fresh.sceneHash])
    expect(second.addedAt).toBe(first.addedAt)
    expect(storage.records.has(old.sceneHash)).toBe(false)
  })

  it("loads a kept scene back losslessly: same hash, same .dubbl bytes", async () => {
    const { library } = await openLibrary()
    const pkg = await libraryScene("alpha")
    await library.add(pkg, { via: "upload" })
    const loaded = await library.loadPackage(pkg.sceneHash)
    expect(loaded.sceneHash).toBe(pkg.sceneHash)
    expect(packDubbl(loaded)).toEqual(packDubbl(pkg))
  })

  it("reads a big file in pieces", async () => {
    const { library } = await openLibrary()
    const pkg = await libraryScene("alpha", { bigVideo: LIBRARY_PIECE_BYTES * 2 + 5 })
    await library.add(pkg, { via: "upload" })
    const { sha256, bytes } = pkg.manifest.media.original
    const pieces: number[] = []
    for await (const piece of library.readPieces(sha256, bytes)) pieces.push(piece.length)
    expect(pieces).toEqual([LIBRARY_PIECE_BYTES, LIBRARY_PIECE_BYTES, 5])
  })

  it("takes back what it wrote when the browser runs out of space", async () => {
    const storage = new MemoryLibraryStorage()
    const { library } = await openLibrary(storage)
    await library.add(await libraryScene("small"), { via: "upload" })
    const before = new Set(storage.files.keys())
    storage.quota = [...storage.files.values()].reduce((n, f) => n + f.length, 0) + 30
    await expect(library.add(await libraryScene("big", { bigVideo: 1000 }), { via: "upload" })).rejects.toThrow(/out of space/)
    expect(new Set(storage.files.keys())).toEqual(before)
    expect(library.getScenes()).toHaveLength(1)
  })

  it("heals on opening: drops scenes whose files are gone, sweeps files nothing uses", async () => {
    const { library, storage } = await openLibrary()
    const a = await libraryScene("alpha")
    const b = await libraryScene("beta")
    await library.add(a, { via: "upload" })
    await library.add(b, { via: "upload" })
    storage.files.delete(a.manifest.media.voice.sha256)
    storage.files.set("f".repeat(64), strToU8("orphan"))
    const reopened = await SceneLibrary.open(storage)
    expect(reopened.opened.cleared).toBe(1)
    expect(reopened.getScenes().map((s) => s.sceneHash)).toEqual([b.sceneHash])
    expect(storage.files.has("f".repeat(64))).toBe(false)
    // Alpha's other files went with it, beta's stayed.
    expect(storage.files.has(a.manifest.media.original.sha256)).toBe(false)
    expect(storage.files.has(b.manifest.media.original.sha256)).toBe(true)
  })

  it("keeps pinned files of a scene still arriving until they're let go", async () => {
    const { library, storage } = await openLibrary()
    await library.keepFile("a".repeat(64), strToU8("part of a scene"))
    expect(library.hasFile("a".repeat(64))).toBe(true)
    await library.unpin(["a".repeat(64)])
    expect(storage.files.has("a".repeat(64))).toBe(false)
  })

  it("serves files and manifests as a file source", async () => {
    const { library } = await openLibrary()
    const pkg = await libraryScene("alpha")
    await library.add(pkg, { via: "upload" })
    expect(await library.source.request(pkg.sceneHash, { maxBytes: 1e6 })).toEqual(pkg.manifestBytes)
    await expect(library.source.request("0".repeat(64), { maxBytes: 1e6 })).rejects.toThrow()
  })
})

describe("planImport and compareModified", () => {
  it("tells duplicates, new scenes and other versions apart", async () => {
    const { library } = await openLibrary()
    const a = await libraryScene("alpha")
    await library.add(a, { via: "upload" })
    const scenes = library.getScenes()
    expect(planImport(scenes, { sceneHash: a.sceneHash, id: "alpha" })).toEqual({ kind: "duplicate" })
    expect(planImport(scenes, { sceneHash: "1".repeat(64), id: "beta" })).toEqual({ kind: "new" })
    expect(planImport(scenes, { sceneHash: "1".repeat(64), id: "alpha" })).toMatchObject({ kind: "version", others: [{ sceneHash: a.sceneHash }] })
  })

  it("says which version is newer, and nothing when it can't tell", () => {
    expect(compareModified("2026-01-01T00:00:00Z", "2026-02-01T00:00:00Z")).toBe(-1)
    expect(compareModified("2026-03-01T00:00:00Z", "2026-02-01T00:00:00Z")).toBe(1)
    expect(compareModified(undefined, "2026-02-01T00:00:00Z")).toBe(0)
  })
})

describe("importScenes", () => {
  const item = (name: string, pkg: ScenePackage | Error): ImportItem => ({
    name,
    load: async () => {
      if (pkg instanceof Error) throw pkg
      return unpackDubbl(packDubbl(pkg))
    },
  })

  it("adds new scenes, skips duplicates and reports bad files, in one summary", async () => {
    const { library } = await openLibrary()
    const a = await libraryScene("alpha")
    const b = await libraryScene("beta")
    await library.add(a, { via: "shared" })
    const summary = await importScenes(library, [item("a.dubbl", a), item("b.dubbl", b), item("c.dubbl", new Error("not a scene"))], {
      via: "upload",
      decide: async () => "keep-both",
    })
    expect(summary.added).toEqual([b.sceneHash])
    expect(summary.duplicates).toBe(1)
    expect(summary.failed).toEqual([{ name: "c.dubbl", reason: "not a scene" }])
    expect(describeImport(summary)).toBe("Added 1 scene. 1 was already in your scenes. Couldn't read c.dubbl: not a scene.")
  })

  it("asks about other versions, and does what the player picks", async () => {
    for (const [choice, kept] of [
      ["replace", 1],
      ["keep-both", 2],
      ["skip", 1],
    ] as [VersionChoice, number][]) {
      const { library } = await openLibrary()
      const old = await libraryScene("alpha", { line: "old", modifiedAt: "2026-01-01T00:00:00Z" })
      const fresh = await libraryScene("alpha", { line: "new", modifiedAt: "2026-02-01T00:00:00Z" })
      await library.add(old, { via: "upload" })
      const asked: string[] = []
      const summary = await importScenes(library, [item("new.dubbl", fresh)], {
        via: "upload",
        decide: async (incoming, others) => {
          asked.push(`${incoming.manifest.modifiedAt} vs ${others.map((o) => o.manifest.modifiedAt).join()}`)
          return choice
        },
      })
      expect(asked).toEqual(["2026-02-01T00:00:00Z vs 2026-01-01T00:00:00Z"])
      expect(library.getScenes()).toHaveLength(kept)
      expect(library.has(fresh.sceneHash)).toBe(choice !== "skip")
      expect(summary.replaced).toBe(choice === "replace" ? 1 : 0)
    }
  })

  it("re-importing an export of the library adds nothing", async () => {
    const mine = await openLibrary()
    const friend = await openLibrary()
    const one = await libraryScene("scene-one")
    await mine.library.add(one, { via: "upload" })
    // Shared with a friend, who also has two more.
    await friend.library.add(one, { via: "shared" })
    await friend.library.add(await libraryScene("scene-two"), { via: "upload" })
    await friend.library.add(await libraryScene("scene-three"), { via: "upload" })
    // They export everything, and I import it.
    const exported = await Promise.all(friend.library.getScenes().map(async (s) => packDubbl(await friend.library.loadPackage(s.sceneHash))))
    const summary = await importScenes(
      mine.library,
      exported.map((bytes, i) => ({ name: `${i}.dubbl`, load: () => unpackDubbl(bytes) })),
      { via: "upload", decide: async () => "keep-both" },
    )
    expect(summary.duplicates).toBe(1)
    expect(summary.added).toHaveLength(2)
    expect(mine.library.getScenes()).toHaveLength(3)
  })
})

describe("SceneLibrary refusing what isn't whole", () => {
  it("says which file a scene is missing, and keeps nothing", async () => {
    const storage = new MemoryLibraryStorage()
    const library = await SceneLibrary.open(storage)
    const pkg = await libraryScene("alpha")
    const files = new Map(pkg.files)
    files.delete(pkg.manifest.thumbnail!.sha256)
    await expect(library.add({ ...pkg, files }, { via: "kept" })).rejects.toThrow(/thumbnail.jpg is missing/)
    expect(storage.files.size).toBe(0)
  })
})
