import { describe, expect, it } from "vitest"
import { createInitialState, type GameState } from "./game-state.js"
import { reduce } from "./reducer.js"
import { testPlayer, testScene } from "./testing/fixtures.js"
import { canVoteFor, choicesFor, COLLABORATE_VOTING, roundVoteProgress, tallyVotes, votersOf, type VoteCandidate } from "./voting.js"

/** p1 voices a and b, p2 voices c, p3 spectates. */
function afterReveal(overrides: Partial<GameState> = {}): GameState {
  const initial = createInitialState()
  return {
    ...initial,
    phase: "reveal",
    players: [testPlayer("p1", { name: "Ann" }), testPlayer("p2", { name: "Bo" }), testPlayer("p3", { name: "Cy" })],
    settings: { ...initial.settings, scenes: [testScene({ a: ["c1"], b: ["c2"], c: ["c3"] })] },
    cast: [
      { roleId: "a", playerId: "p1" },
      { roleId: "b", playerId: "p1" },
      { roleId: "c", playerId: "p2" },
    ],
    spectators: ["p3"],
    ...overrides,
  }
}

const candidate = (id: string): VoteCandidate => ({ id, title: id, credit: "", owners: [id] })

describe("Collaborate candidates", () => {
  it("are the round's dubbers, one each, with the roles they voiced", () => {
    expect(COLLABORATE_VOTING.candidates(afterReveal())).toEqual([
      { id: "p1", title: "Ann", credit: "A, B", owners: ["p1"] },
      { id: "p2", title: "Bo", credit: "C", owners: ["p2"] },
    ])
  })

  it("leave out spectators, and players who left", () => {
    const state = reduce(afterReveal(), { type: "LEAVE_ROOM", playerId: "p2" })
    expect(COLLABORATE_VOTING.candidates(state).map((c) => c.id)).toEqual(["p1"])
  })
})

describe("who votes for whom", () => {
  const candidates = [candidate("p1"), candidate("p2")]

  it("never lets a player vote for themselves", () => {
    expect(canVoteFor("p1", candidates[0])).toBe(false)
    expect(choicesFor("p1", candidates).map((c) => c.id)).toEqual(["p2"])
  })

  it("lets everyone with someone else to vote for vote, spectators included", () => {
    expect(votersOf(afterReveal(), candidates)).toEqual(["p1", "p2", "p3"])
    expect(votersOf(afterReveal(), [candidate("p1")])).toEqual(["p2", "p3"])
  })

  it("still has a vote with two players: each votes for the other", () => {
    const state = afterReveal({ players: [testPlayer("p1"), testPlayer("p2")], spectators: [] })
    expect(votersOf(state, candidates)).toEqual(["p1", "p2"])
  })
})

describe("roundVoteProgress", () => {
  it("waits only on connected voters who haven't voted or skipped", () => {
    let state = afterReveal({ phase: "voting", vote: { candidates: [candidate("p1"), candidate("p2")], ballots: {} } })
    expect(roundVoteProgress(state).waitingOn).toEqual(["p1", "p2", "p3"])
    state = reduce(state, { type: "CAST_ROUND_VOTE", playerId: "p1", candidateId: "p2" })
    state = reduce(state, { type: "CAST_ROUND_VOTE", playerId: "p2", candidateId: null })
    expect(roundVoteProgress(state)).toEqual({ voters: ["p1", "p2", "p3"], voted: ["p1", "p2"], waitingOn: ["p3"] })
    state = reduce(state, { type: "PLAYER_LEFT", playerId: "p3" })
    expect(roundVoteProgress(state).waitingOn).toEqual([])
  })
})

describe("tallyVotes", () => {
  it("counts votes for each candidate, ignoring skips, unknowns and votes for oneself", () => {
    const candidates = [candidate("p1"), candidate("p2")]
    expect(tallyVotes(candidates, { p1: "p2", p2: "p2", p3: "p2", p4: null, p5: "nope" })).toEqual({ p1: 0, p2: 2 })
  })
})
