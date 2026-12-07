import { describe, expect, it } from "vitest"
import { concatChunks, MemoryLibraryStorage, packDubbl, readAtBytes, readZipDirectory, readZipEntry, SceneLibrary, unpackDubbl } from "@dubbltake/shared"
import { libraryScene } from "../../../shared/src/testing/library-fixtures"
import { entryNames, exportFileName, exportScenes, splitIntoParts, type ZipSink } from "./export-library"
import { sceneItems } from "./import-files"

function memorySink(into: Map<string, Uint8Array>, name: string): ZipSink {
  const chunks: Uint8Array[] = []
  return {
    write: async (c) => void chunks.push(c.slice()),
    finish: async () => void into.set(name, concatChunks(chunks)),
    discard: async () => void (chunks.length = 0),
  }
}

describe("Export all", () => {
  it("writes one zip whose .dubbl files are each scene, byte for byte", async () => {
    const library = await SceneLibrary.open(new MemoryLibraryStorage())
    const a = await libraryScene("alpha", { video: "shared" })
    const b = await libraryScene("beta", { video: "shared" })
    await library.add(a, { via: "upload" })
    await library.add(b, { via: "upload" })
    const zips = new Map<string, Uint8Array>()
    const progress: number[] = []
    await exportScenes(library, library.getScenes(), {
      sinkFor: async (name) => memorySink(zips, name),
      onProgress: (p) => progress.push(p.bytes),
      now: new Date(2026, 10, 30),
    })
    const zip = zips.get("dubbltake scenes 2026-11-30.zip")!
    // Progress ends at the zip's size.
    expect(progress.at(-1)).toBe(zip.length)
    const read = readAtBytes(zip)
    const entries = await readZipDirectory(zip.length, read)
    expect(entries.map((e) => e.name).sort()).toEqual(["Scene alpha.dubbl", "Scene beta.dubbl"])
    for (const entry of entries) {
      const bytes = await readZipEntry(entry, read, 1e9)
      const pkg = await unpackDubbl(bytes)
      expect(bytes).toEqual(packDubbl(pkg.sceneHash === a.sceneHash ? a : b))
    }
  })

  it("reads back in as the same scenes: an export imports as duplicates", async () => {
    const library = await SceneLibrary.open(new MemoryLibraryStorage())
    await library.add(await libraryScene("alpha"), { via: "upload" })
    const zips = new Map<string, Uint8Array>()
    await exportScenes(library, library.getScenes(), { sinkFor: async (name) => memorySink(zips, name) })
    const [zip] = [...zips.values()]
    const file = new File([zip as BlobPart], "backup.zip")
    const items = []
    for await (const item of sceneItems([file])) items.push(item)
    expect(items).toHaveLength(1)
    expect((await items[0].load()).sceneHash).toBe(library.getScenes()[0].sceneHash)
  })

  it("throws the partial file away when cancelled", async () => {
    const library = await SceneLibrary.open(new MemoryLibraryStorage())
    await library.add(await libraryScene("alpha"), { via: "upload" })
    const controller = new AbortController()
    controller.abort()
    let discarded = false
    const run = exportScenes(library, library.getScenes(), {
      signal: controller.signal,
      sinkFor: async () => ({ write: async () => {}, finish: async () => {}, discard: async () => void (discarded = true) }),
    })
    await expect(run).rejects.toThrow(/cancelled/)
    expect(discarded).toBe(true)
  })

  it("names entries by title, unique, and splits past the zip limit", () => {
    const scene = (title: string) => ({ manifest: { title, id: "x" } }) as never
    expect(entryNames([scene("Night"), scene("night"), scene("A/B")])).toEqual(["Night.dubbl", "night (2).dubbl", "A B.dubbl"])
    expect(splitIntoParts([{ name: "a", bytes: 60 }, { name: "b", bytes: 60 }, { name: "c", bytes: 10 }], 300)).toEqual([[0], [1, 2]])
    expect(exportFileName(new Date(2026, 0, 5), 2)).toBe("dubbltake scenes 2026-01-05 part 2.zip")
  })
})

describe("sceneItems", () => {
  it("says plainly when a zip has no scenes", async () => {
    const empty = new File([new Uint8Array([0x50, 0x4b, 0x05, 0x06, ...new Array(18).fill(0)])], "empty.zip")
    const items = []
    for await (const item of sceneItems([empty])) items.push(item)
    await expect(items[0].load()).rejects.toThrow(/no .dubbl files/)
  })
})
