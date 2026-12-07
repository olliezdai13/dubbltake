import { describe, expect, it, vi } from "vitest"
import { MemoryLibraryStorage, packDubbl, SceneLibrary } from "@dubbltake/shared"
import { libraryScene } from "../../../shared/src/testing/library-fixtures"

vi.mock("./open-library", () => ({
  openLibrary: () => Promise.reject(new Error("tests hand in their own")),
  sceneQuality: async () => "low",
  askToKeepStorage: () => {},
}))

const { LibraryHub } = await import("./library-hub")

async function hubWith(...ids: string[]) {
  const library = await SceneLibrary.open(new MemoryLibraryStorage())
  for (const id of ids) await library.add(await libraryScene(id, { modifiedAt: "2026-01-01T00:00:00Z" }), { via: "upload" })
  const hub = new LibraryHub(async () => library)
  await new Promise<void>((resolve) => {
    const off = hub.subscribe(() => {
      if (!hub.getView().library) return
      off()
      resolve()
    })
  })
  return { hub, library }
}

const file = async (id: string, line: string) =>
  new File([packDubbl(await libraryScene(id, { line, modifiedAt: "2026-02-01T00:00:00Z" })) as BlobPart], `${id}.dubbl`)

/** Waits for the prompt, then answers it. */
async function answer(hub: InstanceType<typeof LibraryHub>, choice: "replace" | "keep-both" | "skip", forAll: boolean) {
  await vi.waitFor(() => expect(hub.getView().prompt).not.toBeNull())
  const prompt = hub.getView().prompt!
  hub.answer(choice, forAll)
  return prompt
}

describe("LibraryHub", () => {
  it("asks about another version, marking the newer, and offers Do the same only when more are coming", async () => {
    const { hub, library } = await hubWith("alpha", "beta")
    const run = hub.importFiles([await file("alpha", "new"), await file("beta", "new")])
    const first = await answer(hub, "replace", true)
    expect(first).toMatchObject({ newer: "incoming", more: 1, from: "Importing", incoming: { quality: "low" } })
    // "Do the same for the rest" answered the second one.
    const summary = await run
    expect(summary.replaced).toBe(2)
    expect(hub.getView().prompt).toBeNull()
    expect(library.getScenes().every((s) => s.manifest.modifiedAt === "2026-02-01T00:00:00Z")).toBe(true)
    expect(hub.getView().importJob?.note).toBe("Added 2 scenes. 2 older versions replaced.")
  })

  it("doesn't offer Do the same for a single file", async () => {
    const { hub } = await hubWith("alpha")
    const run = hub.importFiles([await file("alpha", "new")])
    expect((await answer(hub, "keep-both", false)).more).toBe(0)
    expect((await run).added).toHaveLength(1)
  })

  it("plans getting scenes: only other versions ask, and the answers name what they replace", async () => {
    const { hub, library } = await hubWith("alpha")
    const [mine] = library.getScenes()
    const offered = [
      { sceneHash: "1".repeat(64), id: "alpha", title: "Alpha", durationMs: 1000, roles: 2, lines: 2, bytes: 10, modifiedAt: "2025-01-01T00:00:00Z" },
      { sceneHash: "2".repeat(64), id: "gamma", title: "Gamma", durationMs: 1000, roles: 2, lines: 2, bytes: 10 },
    ]
    const plan = hub.planGet(offered, "Olive")
    const prompt = await answer(hub, "replace", false)
    expect(prompt).toMatchObject({ newer: "mine", from: "Olive", more: 0 })
    const { get, replace } = await plan
    expect(get.map((s) => s.id)).toEqual(["alpha", "gamma"])
    expect(replace).toEqual(new Map([["1".repeat(64), [mine.sceneHash]]]))
  })

  it("leaves out a scene the player chose to skip", async () => {
    const { hub } = await hubWith("alpha")
    const plan = hub.planGet([{ sceneHash: "1".repeat(64), id: "alpha", title: "Alpha", durationMs: 1000, roles: 2, lines: 2, bytes: 10 }], "Olive")
    await answer(hub, "skip", false)
    expect((await plan).get).toEqual([])
  })

  it("keeps a scene from a game quietly, and says why when it can't", async () => {
    const { hub, library } = await hubWith()
    const pkg = await libraryScene("alpha")
    await hub.keep(pkg)
    expect(library.has(pkg.sceneHash)).toBe(true)
    expect(hub.getView().importJob).toBeNull()
    await hub.keep({ ...pkg, manifest: { ...pkg.manifest, id: "another" }, sceneHash: "3".repeat(64), files: new Map() })
    expect(hub.getView().importJob?.note).toMatch(/Couldn't read Scene alpha: original.mp4 is missing/)
  })
})
