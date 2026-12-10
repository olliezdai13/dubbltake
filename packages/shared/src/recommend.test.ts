import { describe, expect, it } from "vitest"
import {
  fitFor,
  freshnessOf,
  goodForPlayers,
  isGoodFit,
  isSoloSceneForGroup,
  jitterOf,
  JITTER,
  mostVoted,
  quickScenes,
  recommended,
  recommenderFor,
  RECENT_SCENES_MAX,
  withPlayed,
  type RecContext,
  type RecScene,
} from "./recommend.js"

const scene = (c: string, roles: number, durationMs = 45_000): RecScene => ({ sceneHash: c.repeat(64), roles, durationMs })
const ctx = (over: Partial<RecContext> = {}): RecContext => ({ players: 4, recent: [], seed: "QK7PZ", ...over })

describe("fitFor", () => {
  it("is 1 when everyone gets one role, costs a lot per spectator and a little per doubled role", () => {
    expect(fitFor(4, 4)).toBe(1)
    expect(fitFor(3, 4)).toBeCloseTo(0.65)
    expect(fitFor(2, 4)).toBeCloseTo(0.3)
    expect(fitFor(5, 4)).toBeCloseTo(0.9)
    expect(fitFor(1, 8)).toBe(0)
  })
})

describe("freshnessOf", () => {
  it("is 1 for a scene not played lately and lowest for the last one played", () => {
    const recent = ["a", "b", "c"].map((c) => c.repeat(64))
    expect(freshnessOf("z".repeat(64), recent)).toBe(1)
    expect(freshnessOf(recent[0], recent)).toBeCloseTo(0.3)
    expect(freshnessOf(recent[1], recent)).toBeGreaterThan(freshnessOf(recent[0], recent))
    expect(freshnessOf(recent[2], recent)).toBeLessThan(1)
  })
})

describe("jitterOf", () => {
  it("stays within the jitter and the same for the same seed", () => {
    const j = jitterOf("a".repeat(64), "seed")
    expect(Math.abs(j)).toBeLessThanOrEqual(JITTER)
    expect(jitterOf("a".repeat(64), "seed")).toBe(j)
  })
})

describe("shelves", () => {
  const exact = scene("a", 4)
  const oneShort = scene("b", 3)
  const tooFew = scene("c", 2)
  const quick = scene("d", 4, 20_000)
  const long = scene("e", 4, 90_000)

  it("Good for N players keeps good fits, best first, with recently played ones lower", () => {
    const shelf = goodForPlayers([tooFew, oneShort, exact, long], ctx({ recent: [exact.sceneHash] }))
    expect(shelf).not.toContain(tooFew)
    expect(shelf.indexOf(long)).toBeLessThan(shelf.indexOf(exact))
  })

  it("Good for 1 player keeps every scene, best fit first", () => {
    const big = scene("f", 6)
    const two = scene("g", 2)
    const shelf = goodForPlayers([big, exact, two], ctx({ players: 1 }))
    expect(shelf).toHaveLength(3)
    expect(shelf[0]).toBe(two)
    expect(shelf[2]).toBe(big)
    expect(isGoodFit(6, 1)).toBe(true)
  })

  it("Good for N players backfills to a minimum shelf size when few scenes clear GOOD_FIT_MIN", () => {
    const six = scene("f", 6)
    const five = scene("g", 5)
    const two = scene("h", 2)
    const atSeven = goodForPlayers([two, five, six, exact], ctx({ players: 7 }))
    expect(atSeven).toHaveLength(3)
    expect(atSeven.slice(0, 2)).toEqual([six, five])
    const atEight = goodForPlayers([two, five, six, exact], ctx({ players: 8 }))
    expect(atEight).toHaveLength(3)
    expect(atEight[0]).toBe(six)
  })

  it("Short, quick scenes keeps a minute or less", () => {
    expect(quickScenes([quick, long, exact], ctx())).toEqual(expect.arrayContaining([quick, exact]))
    expect(quickScenes([quick, long], ctx())).not.toContain(long)
  })

  it("Players' votes puts the most voted first and leaves out scenes with none", () => {
    const votes = { [oneShort.sceneHash]: ["p1", "p2"], [exact.sceneHash]: ["p3"] }
    expect(mostVoted([exact, oneShort, tooFew], votes, ctx())).toEqual([oneShort, exact])
  })

  it("Recommended keeps every scene", () => {
    expect(recommended([tooFew, exact, oneShort], ctx())).toHaveLength(3)
  })

  it("falls back to the active recommender for an unknown id", () => {
    expect(recommenderFor("nope").id).toBe(recommenderFor().id)
    expect(recommenderFor("fit-only").id).toBe("fit-only")
  })
})

describe("solo scenes", () => {
  const solo = scene("s", 1, 20_000)
  const duo = scene("t", 2, 20_000)
  const trio = scene("u", 3, 20_000)

  it("are never recommended to a room of two or more", () => {
    for (const players of [2, 3, 4, 8]) {
      expect(isSoloSceneForGroup(1, players)).toBe(true)
      expect(fitFor(1, players)).toBe(0)
      expect(isGoodFit(1, players)).toBe(false)
      expect(goodForPlayers([solo, duo, trio], ctx({ players }))).not.toContain(solo)
      expect(quickScenes([solo, duo], ctx({ players }))).not.toContain(solo)
    }
    // Even when the backfill is short of scenes to show.
    expect(goodForPlayers([solo, scene("v", 6)], ctx({ players: 2 }))).toEqual([scene("v", 6)])
  })

  it("come last in the Recommended order for a group, but stay listed", () => {
    const order = recommended([solo, scene("w", 7), duo], ctx({ players: 2 }))
    expect(order).toHaveLength(3)
    expect(order.at(-1)).toBe(solo)
  })

  it("are a fine pick on your own", () => {
    expect(isSoloSceneForGroup(1, 1)).toBe(false)
    expect(fitFor(1, 1)).toBe(1)
    expect(goodForPlayers([solo, duo], ctx({ players: 1 }))[0]).toBe(solo)
    expect(quickScenes([solo], ctx({ players: 1 }))).toEqual([solo])
  })
})

describe("withPlayed", () => {
  it("puts the newest first, without repeats, and keeps the last RECENT_SCENES_MAX", () => {
    let recent: string[] = []
    for (let i = 0; i < RECENT_SCENES_MAX + 3; i++) recent = withPlayed(recent, `s${i}`)
    recent = withPlayed(recent, "s10")
    expect(recent[0]).toBe("s10")
    expect(recent).toHaveLength(RECENT_SCENES_MAX)
    expect(new Set(recent).size).toBe(recent.length)
  })
})
