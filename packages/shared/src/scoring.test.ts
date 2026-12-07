import { describe, expect, it } from "vitest"
import { addScores, pointsForPlace, scoreRound, standings } from "./scoring.js"

describe("scoreRound", () => {
  it("scores placings 500, 375, 250, 125, then 75", () => {
    expect(scoreRound({ a: 6, b: 5, c: 4, d: 3, e: 2, f: 1 })).toEqual({ a: 500, b: 375, c: 250, d: 125, e: 75, f: 75 })
  })

  it("gives tied players the higher placing and skips the next", () => {
    expect(scoreRound({ a: 3, b: 3, c: 1 })).toEqual({ a: 500, b: 500, c: 250 })
    expect(scoreRound({ a: 3, b: 2, c: 2, d: 1 })).toEqual({ a: 500, b: 375, c: 375, d: 125 })
  })

  it("scores 0 for no votes, even when nobody got any", () => {
    expect(scoreRound({ a: 2, b: 0 })).toEqual({ a: 500, b: 0 })
    expect(scoreRound({ a: 0, b: 0 })).toEqual({ a: 0, b: 0 })
    expect(scoreRound({})).toEqual({})
  })

  it("scores two players who vote for each other the same", () => {
    expect(scoreRound({ a: 1, b: 1 })).toEqual({ a: 500, b: 500 })
  })
})

describe("pointsForPlace", () => {
  it("is 75 from 5th place down", () => {
    expect(pointsForPlace(1)).toBe(500)
    expect(pointsForPlace(4)).toBe(125)
    expect(pointsForPlace(5)).toBe(75)
    expect(pointsForPlace(12)).toBe(75)
  })
})

describe("addScores", () => {
  it("adds a round to the totals without changing them", () => {
    const totals = { a: 500, b: 250 }
    expect(addScores(totals, { a: 375, c: 500 })).toEqual({ a: 875, b: 250, c: 500 })
    expect(totals).toEqual({ a: 500, b: 250 })
  })
})

describe("standings", () => {
  it("ranks best first, with ties sharing a rank in player order", () => {
    expect(standings({ a: 250, b: 500, c: 500, d: 125 }, ["a", "c", "b", "d"])).toEqual([
      { playerId: "c", score: 500, rank: 1 },
      { playerId: "b", score: 500, rank: 1 },
      { playerId: "a", score: 250, rank: 3 },
      { playerId: "d", score: 125, rank: 4 },
    ])
  })

  it("lists players with no score at 0, and scored players missing from the order last", () => {
    expect(standings({ gone: 500 }, ["a", "b"])).toEqual([
      { playerId: "gone", score: 500, rank: 1 },
      { playerId: "a", score: 0, rank: 2 },
      { playerId: "b", score: 0, rank: 2 },
    ])
  })
})
