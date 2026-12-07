import { describe, expect, it } from "vitest"
import {
  countedScores,
  countProgress,
  FINAL_BEATS,
  finalStage,
  rankBy,
  scoresBefore,
  tickMarks,
  topScorers,
  winnersOf,
} from "./results-timeline"

describe("countProgress", () => {
  it("waits for the delay, eases up, then holds at 1", () => {
    expect(countProgress(0, 500, 1000)).toBe(0)
    expect(countProgress(500, 500, 1000)).toBe(0)
    const mid = countProgress(1000, 500, 1000)
    expect(mid).toBeGreaterThan(0.5)
    expect(mid).toBeLessThan(1)
    expect(countProgress(1500, 500, 1000)).toBe(1)
    expect(countProgress(99_999, 500, 1000)).toBe(1)
  })
})

describe("countedScores", () => {
  it("moves each player from their old score to their new one", () => {
    expect(countedScores({ a: 100, b: 0 }, { a: 600, b: 375 }, 0)).toEqual({ a: 100, b: 0 })
    expect(countedScores({ a: 100, b: 0 }, { a: 600, b: 375 }, 0.5)).toEqual({ a: 350, b: 188 })
    expect(countedScores({ a: 100, b: 0 }, { a: 600, b: 375 }, 1)).toEqual({ a: 600, b: 375 })
  })

  it("keeps players who are only on one side", () => {
    expect(countedScores({ a: 10 }, { b: 20 }, 1)).toEqual({ a: 10, b: 20 })
  })
})

describe("scoresBefore", () => {
  it("takes the round's points off the totals", () => {
    expect(scoresBefore({ a: 875, b: 500, c: 0 }, { a: 375, b: 500 })).toEqual({ a: 500, b: 0, c: 0 })
  })
})

describe("rankBy", () => {
  it("ranks best first, sharing ranks on ties and keeping the given order", () => {
    expect(rankBy({ a: 100, b: 500, c: 100 }, ["a", "b", "c"])).toEqual([
      { playerId: "b", score: 500, rank: 1 },
      { playerId: "a", score: 100, rank: 2 },
      { playerId: "c", score: 100, rank: 2 },
    ])
  })

  it("lists players without a score at 0", () => {
    expect(rankBy({}, ["a", "b"]).map((r) => r.score)).toEqual([0, 0])
  })

  it("flips rows as a player overtakes mid count", () => {
    const from = { a: 500, b: 250 }
    const to = { a: 500, b: 875 }
    const order = ["a", "b"]
    expect(rankBy(countedScores(from, to, 0), order)[0].playerId).toBe("a")
    expect(rankBy(countedScores(from, to, 1), order)[0].playerId).toBe("b")
  })
})

describe("finalStage", () => {
  it("goes drumroll, marquee, board", () => {
    expect(finalStage(0)).toBe("drumroll")
    expect(finalStage(FINAL_BEATS.drumrollMs)).toBe("marquee")
    expect(finalStage(FINAL_BEATS.drumrollMs + FINAL_BEATS.marqueeMs)).toBe("board")
  })
})

describe("tickMarks", () => {
  it("spreads ticks from the start of the count to its end", () => {
    expect(tickMarks(1000, 500, 1000, 3)).toEqual([1500, 2000, 2500])
  })
})

describe("topScorers", () => {
  const row = (playerId: string, score: number) => ({ playerId, score })

  it("is the player with the best score", () => {
    expect(topScorers([row("a", 300), row("b", 500), row("c", 100)])).toEqual(new Set(["b"]))
  })

  it("is everyone tied on the best score", () => {
    expect(topScorers([row("a", 500), row("b", 500), row("c", 100)])).toEqual(new Set(["a", "b"]))
  })

  it("is nobody when the best score is 0", () => {
    expect(topScorers([row("a", 0), row("b", 0)]).size).toBe(0)
  })

  it("is nobody on an empty board", () => {
    expect(topScorers([]).size).toBe(0)
  })
})

describe("winnersOf", () => {
  it("is everyone on the top score", () => {
    expect(winnersOf({ a: 875, b: 875, c: 500 }, ["a", "b", "c"])).toEqual(["a", "b"])
  })

  it("is nobody when nobody scored", () => {
    expect(winnersOf({ a: 0 }, ["a", "b"])).toEqual([])
  })
})
