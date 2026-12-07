import { describe, expect, it } from "vitest"
import type { BrowserScene } from "./browser-model"
import { buildShelves, shelfTitle } from "./shelves-model"

const scene = (c: string, source: BrowserScene["source"], roles: number, durationMs = 90_000, addedAt: string | null = null): BrowserScene => ({
  sceneHash: c.repeat(64),
  source,
  title: `Scene ${c}`,
  durationMs,
  roles,
  lines: 4,
  bytes: 1,
  pack: null,
  licence: null,
  thumbnail: null,
  thumbnailSha256: null,
  id: c,
  addedAt,
  via: null,
  sharedBy: null,
  modifiedAt: null,
  quality: null,
  owners: source === "room" ? ["p1"] : null,
})

const pub = scene("a", "public", 4)
const quick = scene("b", "public", 2, 30_000)
const mineOld = scene("c", "mine", 4, 90_000, "2026-11-01T00:00:00Z")
const mineNew = scene("d", "mine", 3, 90_000, "2026-12-01T00:00:00Z")
const theirs = scene("e", "room", 4)
const all = [pub, quick, mineOld, mineNew, theirs]
const ctx = { players: 4, recent: [], seed: "QK7PZ" }

describe("buildShelves", () => {
  it("lists the shelves in order, recommendations mixing every source", () => {
    const shelves = buildShelves({ all, votes: { [theirs.sceneHash]: ["p2"] }, ctx, inRoom: true })
    expect(shelves.map((s) => s.id)).toEqual(["votes", "fit", "quick", "yours", "others"])
    const fit = shelves.find((s) => s.id === "fit")!.scenes
    expect(fit).toEqual(expect.arrayContaining([pub, mineOld, theirs]))
    expect(fit).not.toContain(quick)
    expect(shelves.find((s) => s.id === "yours")!.scenes).toEqual([mineNew, mineOld])
    expect(shelves.find((s) => s.id === "others")!.scenes).toEqual([theirs])
  })

  it("leaves out empty shelves and Good for N outside a room, but always keeps Your custom scenes", () => {
    const shelves = buildShelves({ all: [pub], votes: {}, ctx, inRoom: false })
    expect(shelves.map((s) => s.id)).toEqual(["yours"])
    expect(buildShelves({ all: [pub], votes: {}, ctx, inRoom: true }).map((s) => s.id)).toEqual(["fit", "yours"])
  })

  it("shows Good for 1 player with all scenes when the host is alone in a room", () => {
    const big = scene("f", "public", 6)
    const shelves = buildShelves({ all: [pub, quick, big], votes: {}, ctx: { players: 1, recent: [], seed: "QK7PZ" }, inRoom: true })
    expect(shelves.map((s) => s.id)).toEqual(["fit", "quick", "yours"])
    const fit = shelves.find((s) => s.id === "fit")!
    expect(fit.title).toBe("Good for 1 player")
    expect(fit.scenes).toHaveLength(3)
  })

  it("names the fit shelf by the player count", () => {
    expect(shelfTitle("fit", 1)).toBe("Good for 1 player")
    expect(shelfTitle("fit", 5)).toBe("Good for 5 players")
  })
})
