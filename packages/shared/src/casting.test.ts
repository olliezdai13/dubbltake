import { describe, expect, it } from "vitest"
import { castRound, shuffle, spectatorRotation, type CastablePlayer } from "./casting.js"

/** A deterministic stand-in for Math.random. */
function seeded(seed: number): () => number {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) % 2 ** 32
    return s / 2 ** 32
  }
}

const players = (...ids: string[]): CastablePlayer[] => ids.map((id) => ({ id, sitOuts: 0 }))
const noBallots = new Map<string, { roleIds: string[] }>()
const ballots = (entries: Record<string, string[]>) => new Map(Object.entries(entries).map(([id, roleIds]) => [id, { roleIds }]))
const holders = (cast: { roleId: string; playerId: string }[]) => Object.fromEntries(cast.map((c) => [c.roleId, c.playerId]))

describe("spectatorRotation", () => {
  it("needs nobody to sit out with enough roles", () => {
    expect(spectatorRotation(players("a", "b"), 3)).toEqual({ mustSit: [], maySit: [], more: 0 })
  })

  it("lets anyone sit out when nobody has yet", () => {
    expect(spectatorRotation(players("a", "b", "c"), 2)).toEqual({ mustSit: [], maySit: ["a", "b", "c"], more: 1 })
  })

  it("only lets those who have sat out least sit out", () => {
    const ps = [
      { id: "a", sitOuts: 1 },
      { id: "b", sitOuts: 0 },
      { id: "c", sitOuts: 0 },
      { id: "d", sitOuts: 1 },
    ]
    expect(spectatorRotation(ps, 3)).toEqual({ mustSit: [], maySit: ["b", "c"], more: 1 })
    // Three must sit out: both who never have, and one of the others.
    expect(spectatorRotation(ps, 1)).toEqual({ mustSit: ["b", "c"], maySit: ["a", "d"], more: 1 })
  })
})

describe("castRound", () => {
  it("gives every role to a player, spreading them evenly, with no ballots", () => {
    for (let seed = 0; seed < 20; seed++) {
      const { cast, spectators } = castRound(["r1", "r2", "r3", "r4", "r5"], players("a", "b"), noBallots, seeded(seed))
      expect(spectators).toEqual([])
      const counts = ["a", "b"].map((id) => cast.filter((c) => c.playerId === id).length).sort()
      expect(counts).toEqual([2, 3])
    }
  })

  it("keeps the roles in the order given", () => {
    const { cast } = castRound(["r2", "r1"], players("a", "b"), noBallots, seeded(1))
    expect(cast.map((c) => c.roleId)).toEqual(["r2", "r1"])
  })

  it("gives players the roles they voted for", () => {
    const { cast } = castRound(["r1", "r2"], players("a", "b"), ballots({ a: ["r2"], b: ["r1"] }), seeded(3))
    expect(holders(cast)).toEqual({ r1: "b", r2: "a" })
  })

  it("deals roles nobody wins to the players with the fewest roles", () => {
    for (let seed = 0; seed < 20; seed++) {
      const { cast } = castRound(["r1", "r2", "r3"], players("a", "b", "c"), ballots({ a: ["r1", "r2"] }), seeded(seed))
      // a only gets a second role if that leaves enough for b and c, who picked nothing.
      expect(new Set(cast.map((c) => c.playerId))).toEqual(new Set(["a", "b", "c"]))
    }
  })

  it("lets a player keep several picks when there are more roles than players", () => {
    const { cast } = castRound(["r1", "r2", "r3"], players("a", "b"), ballots({ a: ["r1", "r3"], b: ["r2"] }), seeded(5))
    expect(holders(cast)).toEqual({ r1: "a", r2: "b", r3: "a" })
  })

  it("picks spectators from players who didn't get a role they voted for", () => {
    for (let seed = 0; seed < 20; seed++) {
      // Both a and c want r1; whoever loses it spectates, and b keeps r2.
      const { cast, spectators } = castRound(["r1", "r2"], players("a", "b", "c"), ballots({ a: ["r1"], b: ["r2"], c: ["r1"] }), seeded(seed))
      expect(spectators).toHaveLength(1)
      expect(["a", "c"]).toContain(spectators[0])
      expect(holders(cast).r2).toBe("b")
      expect(holders(cast).r1).toBe(spectators[0] === "a" ? "c" : "a")
    }
  })

  it("prefers a player with no picks to spectate over one who got their pick", () => {
    for (let seed = 0; seed < 20; seed++) {
      const { spectators } = castRound(["r1", "r2"], players("a", "b", "c"), ballots({ a: ["r1"], b: ["r2"] }), seeded(seed))
      expect(spectators).toEqual(["c"])
    }
  })

  it("never makes a player sit out twice before everyone has once", () => {
    // 5 players, 2 roles: 3 spectate each round.
    const ps = players("a", "b", "c", "d", "e")
    const random = seeded(9)
    for (let round = 0; round < 10; round++) {
      const { cast, spectators } = castRound(["r1", "r2"], ps, ballots({ a: ["r1"], b: ["r1"] }), random)
      expect(spectators).toHaveLength(3)
      expect(new Set(cast.map((c) => c.playerId)).size).toBe(2)
      for (const p of ps) if (spectators.includes(p.id)) p.sitOuts += 1
      const counts = ps.map((p) => p.sitOuts)
      expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1)
    }
  })

  it("casts a player who has sat out more ahead of one who voted for the same role", () => {
    for (let seed = 0; seed < 20; seed++) {
      const ps = [
        { id: "a", sitOuts: 0 },
        { id: "b", sitOuts: 1 },
        { id: "c", sitOuts: 1 },
      ]
      // a must sit out (b and c already have), whatever the votes.
      const { cast, spectators } = castRound(["r1", "r2"], ps, ballots({ a: ["r1"], b: ["r1"] }), seeded(seed))
      expect(spectators).toEqual(["a"])
      expect(holders(cast)).toEqual({ r1: "b", r2: "c" })
    }
  })

  it("lists spectators in player order", () => {
    const { spectators } = castRound(["r1"], players("a", "b", "c"), noBallots, seeded(2))
    expect(spectators).toHaveLength(2)
    expect(spectators).toEqual(["a", "b", "c"].filter((id) => spectators.includes(id)))
  })

  it("ignores picks of roles that aren't in the scene", () => {
    const { cast } = castRound(["r1"], players("a"), ballots({ a: ["nope"] }), seeded(1))
    expect(cast).toEqual([{ roleId: "r1", playerId: "a" }])
  })
})

describe("shuffle", () => {
  it("returns a permutation without changing the input", () => {
    const input = [1, 2, 3, 4, 5]
    const out = shuffle(input, seeded(4))
    expect([...out].sort()).toEqual(input)
    expect(input).toEqual([1, 2, 3, 4, 5])
  })
})
