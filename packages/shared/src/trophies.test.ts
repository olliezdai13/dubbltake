import { describe, expect, it } from "vitest"
import { awardTrophies, gameStats, type PlayerGameStats, type TrophyRoundRecord } from "./trophies.js"

function stats(playerId: string, s: Partial<PlayerGameStats>): PlayerGameStats {
  return { playerId, lines: 0, linesRecorded: 0, longestLineMs: 0, takes: 0, ...s }
}

describe("gameStats", () => {
  it("sums lines, recorded lines, takes and the longest recorded line across rounds", () => {
    const rounds: TrophyRoundRecord[] = [
      {
        lines: [
          { clipId: "c1", playerId: "a", durationMs: 2000 },
          { clipId: "c2", playerId: "a", durationMs: 9000 },
          { clipId: "c3", playerId: "b", durationMs: 4000 },
        ],
        // c2 unrecorded, so its 9s doesn't count as a's longest line.
        dubs: { c1: { playerId: "a", takeCount: 3 }, c3: { playerId: "b", takeCount: 1 } },
      },
      {
        lines: [
          { clipId: "c1", playerId: "b", durationMs: 5000 },
          { clipId: "c2", playerId: "a", durationMs: 3000 },
        ],
        dubs: { c1: { playerId: "b", takeCount: 2 }, c2: { playerId: "a", takeCount: 1 } },
      },
    ]
    expect(gameStats(rounds)).toEqual([
      { playerId: "a", lines: 3, linesRecorded: 2, longestLineMs: 3000, takes: 4 },
      { playerId: "b", lines: 2, linesRecorded: 2, longestLineMs: 5000, takes: 3 },
    ])
  })

  it("ignores a take by someone other than the line's player", () => {
    const round: TrophyRoundRecord = {
      lines: [{ clipId: "c1", playerId: "a", durationMs: 1000 }],
      dubs: { c1: { playerId: "b", takeCount: 1 } },
    }
    expect(gameStats([round])).toEqual([{ playerId: "a", lines: 1, linesRecorded: 0, longestLineMs: 0, takes: 0 }])
  })
})

describe("awardTrophies", () => {
  it("gives each trophy to its clear leader", () => {
    expect(
      awardTrophies([
        stats("a", { lines: 5, linesRecorded: 5, longestLineMs: 2000, takes: 9 }),
        stats("b", { lines: 3, linesRecorded: 3, longestLineMs: 8000, takes: 6 }),
        stats("c", { lines: 2, linesRecorded: 2, longestLineMs: 3000, takes: 2 }),
      ]),
    ).toEqual([
      { playerId: "a", kind: "most-lines" },
      { playerId: "b", kind: "longest-line" },
      { playerId: "c", kind: "fewest-retakes" },
    ])
  })

  it("gives nothing when nobody recorded anything", () => {
    expect(awardTrophies([stats("a", { lines: 2 }), stats("b", { lines: 2 })])).toEqual([])
    expect(awardTrophies([])).toEqual([])
  })

  it("skips a trophy whose top spot is tied", () => {
    const trophies = awardTrophies([
      stats("a", { lines: 3, linesRecorded: 3, longestLineMs: 5000, takes: 3 }),
      stats("b", { lines: 3, linesRecorded: 3, longestLineMs: 5000, takes: 3 }),
    ])
    expect(trophies).toEqual([])
  })

  it("gives a player at most one trophy, and never hands one to a runner-up", () => {
    const trophies = awardTrophies([
      stats("a", { lines: 6, linesRecorded: 6, longestLineMs: 9000, takes: 6 }),
      stats("b", { lines: 2, linesRecorded: 2, longestLineMs: 4000, takes: 5 }),
      stats("c", { lines: 2, linesRecorded: 2, longestLineMs: 3000, takes: 4 }),
    ])
    // a leads most lines, longest line and fewest retakes, so keeps only the first.
    expect(trophies).toEqual([{ playerId: "a", kind: "most-lines" }])
  })

  it("gives different leaders their own trophies", () => {
    const trophies = awardTrophies([
      stats("a", { lines: 6, linesRecorded: 6, longestLineMs: 3000, takes: 9 }),
      stats("b", { lines: 2, linesRecorded: 2, longestLineMs: 9000, takes: 5 }),
      stats("c", { lines: 2, linesRecorded: 2, longestLineMs: 4000, takes: 2 }),
    ])
    expect(trophies).toEqual([
      { playerId: "a", kind: "most-lines" },
      { playerId: "b", kind: "longest-line" },
      { playerId: "c", kind: "fewest-retakes" },
    ])
  })

  it("only counts players who recorded every line for fewest retakes", () => {
    const trophies = awardTrophies([
      stats("a", { lines: 4, linesRecorded: 4, longestLineMs: 6000, takes: 8 }),
      stats("b", { lines: 4, linesRecorded: 1, longestLineMs: 1000, takes: 1 }),
      stats("c", { lines: 2, linesRecorded: 2, longestLineMs: 7000, takes: 2 }),
    ])
    // b skipped lines, so b's single take isn't "no retakes".
    expect(trophies.find((t) => t.kind === "fewest-retakes")).toBeUndefined()
  })

  it("needs two complete players for fewest retakes", () => {
    const trophies = awardTrophies([
      stats("a", { lines: 2, linesRecorded: 2, longestLineMs: 1000, takes: 2 }),
      stats("b", { lines: 3, linesRecorded: 1, longestLineMs: 4000, takes: 1 }),
    ])
    expect(trophies).toEqual([
      { playerId: "a", kind: "most-lines" },
      { playerId: "b", kind: "longest-line" },
    ])
  })

  it("is deterministic", () => {
    const input = [
      stats("a", { lines: 3, linesRecorded: 3, longestLineMs: 2000, takes: 5 }),
      stats("b", { lines: 2, linesRecorded: 2, longestLineMs: 6000, takes: 2 }),
    ]
    expect(awardTrophies(input)).toEqual(awardTrophies(input))
  })
})
