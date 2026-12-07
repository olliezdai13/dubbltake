import { describe, expect, it } from "vitest"
import type { CatalogEntry } from "@dubbltake/shared"
import { filterScenes, formatDate, formatSize, fromCatalog, fromRoom, mergeSources, ownersLabel, viaLabel, lengthOf, sortByName, sortByNewest, sortScenes, NO_FILTERS, type BrowserScene } from "./browser-model"

const scene = (title: string, overrides: Partial<BrowserScene> = {}): BrowserScene => ({
  sceneHash: title,
  source: "public",
  title,
  durationMs: 90_000,
  roles: 3,
  lines: 20,
  bytes: 10_000_000,
  pack: null,
  licence: "CC0-1.0",
  thumbnail: null,
  thumbnailSha256: null,
  id: null,
  addedAt: null,
  via: null,
  sharedBy: null,
  modifiedAt: null,
  quality: null,
  owners: null,
  ...overrides,
})

const titles = (list: readonly BrowserScene[]) => list.map((s) => s.title)

describe("fromCatalog", () => {
  it("takes the catalog's fields and points at the thumbnail", () => {
    const entry: CatalogEntry = { sceneHash: "a".repeat(64), id: "x", title: "Fog Bank", durationMs: 1, roles: 2, lines: 3, bytes: 4, licence: "CC0-1.0", addedAt: "2026-11-25", thumbnailSha256: "b".repeat(64), pack: "Harbour Lights" }
    expect(fromCatalog(entry, (sha) => `/files/${sha}`)).toMatchObject({ source: "public", title: "Fog Bank", pack: "Harbour Lights", thumbnail: `/files/${"b".repeat(64)}` })
    expect(fromCatalog({ ...entry, thumbnailSha256: undefined, pack: undefined }, String)).toMatchObject({ pack: null, thumbnail: null })
  })
})

describe("lengthOf", () => {
  it("puts a scene in a length bucket", () => {
    expect(lengthOf(59_999)).toBe("short")
    expect(lengthOf(60_000)).toBe("medium")
    expect(lengthOf(150_000)).toBe("medium")
    expect(lengthOf(150_001)).toBe("long")
  })
})

describe("filterScenes", () => {
  const all = [
    scene("Harbour Lights", { durationMs: 40_000, roles: 2, pack: "Sea Stories" }),
    scene("Fog Bank", { durationMs: 90_000, roles: 3, pack: "Sea Stories" }),
    scene("Shipwreck Picnic", { durationMs: 200_000, roles: 6 }),
    scene("My Kitchen", { source: "mine", roles: 4 }),
    scene("Their Garage", { source: "room", roles: 4 }),
  ]
  const filter = (f: Partial<typeof NO_FILTERS>, players = 4) => titles(filterScenes(all, { ...NO_FILTERS, ...f }, players))

  it("keeps everything with no filters", () => {
    expect(filter({})).toHaveLength(5)
  })

  it("filters by public or custom (yours and other players'), length and roles, together", () => {
    expect(filter({ source: "custom" })).toEqual(["My Kitchen", "Their Garage"])
    expect(filter({ source: "public" })).toEqual(["Harbour Lights", "Fog Bank", "Shipwreck Picnic"])
    expect(filter({ length: "long" })).toEqual(["Shipwreck Picnic"])
    expect(filter({ players: 3, length: "medium", source: "public" })).toEqual(["Fog Bank"])
  })

  it("keeps scenes good for the room's players", () => {
    expect(filter({ players: "fit" }, 4)).toEqual(["Fog Bank", "Shipwreck Picnic", "My Kitchen", "Their Garage"])
    expect(filter({ players: "fit" }, 1)).toHaveLength(5)
  })

  it("searches the scene's name and its film together, by parts of words, forgiving typos", () => {
    const search = (query: string) => filter({ query })
    // The film alone finds all its scenes.
    expect(search("sea stories")).toEqual(["Harbour Lights", "Fog Bank"])
    expect(search("sea")).toEqual(["Harbour Lights", "Fog Bank"])
    // The scene's name alone finds it, in part or with a typo.
    expect(search("fog")).toEqual(["Fog Bank"])
    expect(search("habour")).toEqual(["Harbour Lights"])
    // Words from both narrow to the one scene; every word has to match one or the other.
    expect(search("fog bank stor")).toEqual(["Fog Bank"])
    expect(search("bank sea")).toEqual(["Fog Bank"])
    expect(search("fog picnic")).toEqual([])
  })
})

describe("sorting", () => {
  const ctx = { players: 3, recent: [], seed: "" }

  it("A to Z is by the scene's name, films ignored, numbers as numbers", () => {
    expect(titles(sortByName([scene("Zebra", { pack: "A Film" }), scene("apple"), scene("Middle", { source: "mine", pack: "Z Film" })]))).toEqual(["apple", "Middle", "Zebra"])
    expect(titles(sortByName([scene("Part 10"), scene("Part 9")]))).toEqual(["Part 9", "Part 10"])
  })

  it("Newest added puts this browser's newest first, then the rest A to Z", () => {
    const list = [scene("B"), scene("Old", { source: "mine", addedAt: "2026-01-01" }), scene("A"), scene("New", { source: "mine", addedAt: "2026-12-01" })]
    expect(titles(sortByNewest(list))).toEqual(["New", "Old", "A", "B"])
  })

  it("sorts by length, by roles, or by how good a pick it is", () => {
    const list = [scene("Long", { durationMs: 200_000, roles: 2 }), scene("Short", { durationMs: 20_000, roles: 5 }), scene("Fits", { roles: 3 })]
    expect(titles(sortScenes(list, "shortest", ctx))).toEqual(["Short", "Fits", "Long"])
    expect(titles(sortScenes(list, "roles", ctx))[0]).toBe("Short")
    expect(titles(sortScenes(list, "recommended", ctx))[0]).toBe("Fits")
  })
})

describe("formatSize", () => {
  it("shows megabytes, with a decimal under 10", () => {
    expect(formatSize(6_200_000)).toBe("6.2 MB")
    expect(formatSize(18_480_879)).toBe("18 MB")
  })
})

describe("library and room scenes", () => {
  it("lists someone else's scene from its listing, its picture by hash", () => {
    const shown = fromRoom({ sceneHash: "c".repeat(64), id: "harbour", title: "Harbour", durationMs: 5000, roles: 2, lines: 4, bytes: 9, thumbnailSha256: "d".repeat(64), modifiedAt: "2026-11-30T10:00:00Z", owners: ["jo"] })
    expect(shown).toMatchObject({ source: "room", thumbnail: null, thumbnailSha256: "d".repeat(64), modifiedAt: "2026-11-30T10:00:00Z", quality: null, owners: ["jo"] })
  })

  it("says whose a room scene is", () => {
    const names = new Map([
      ["olive", "Olive"],
      ["jo", "Jo"],
      ["sam", "Sam"],
    ])
    expect(ownersLabel(["olive"], names)).toBe("Olive's")
    expect(ownersLabel(["olive", "jo"], names)).toBe("Olive's and Jo's")
    expect(ownersLabel(["olive", "jo", "sam"], names)).toBe("Olive's and 2 more")
    expect(ownersLabel(["gone"], names)).toBe("Someone's")
  })

  it("shows each scene once, the first list winning", () => {
    const merged = mergeSources([scene("A", { source: "mine" })], [scene("A"), scene("B")])
    expect(merged.map((s) => [s.title, s.source])).toEqual([
      ["A", "mine"],
      ["B", "public"],
    ])
  })

  it("says how a scene came in, and when, or that it doesn't know", () => {
    expect(viaLabel({ via: "shared", sharedBy: "Olive" })).toBe("Shared by Olive")
    expect(viaLabel({ via: "kept", sharedBy: null })).toBe("Kept from a game")
    expect(formatDate(null)).toBe("Unknown")
    expect(formatDate("not a date")).toBe("Unknown")
    expect(formatSize(1_400_000_000)).toBe("1.4 GB")
  })
})
