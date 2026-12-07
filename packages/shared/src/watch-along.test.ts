import { describe, expect, it } from "vitest"
import { DEFAULT_AVATAR } from "./avatar.js"
import { createInitialState, type GameState, type Player } from "./game-state.js"
import { reduce } from "./reducer.js"
import { testPlayer } from "./testing/fixtures.js"
import { everyoneWantsToSkip, followWatchAlong, skipVoteCount, watchAlongTime } from "./watch-along.js"

const watch = { startsAt: 10_000, endsAt: 70_000 }
const video = (currentTime: number, paused: boolean, duration = 60) => ({ currentTime, paused, duration })

describe("followWatchAlong", () => {
  it("holds the video paused at the start before it begins", () => {
    expect(followWatchAlong(watch, 8_000, video(0, true))).toEqual({ pause: false, seekTo: null, play: false })
    expect(followWatchAlong(watch, 8_000, video(3, false))).toEqual({ pause: true, seekTo: 0, play: false })
  })

  it("starts it once the host's clock gets there, and leaves it alone while it keeps up", () => {
    expect(followWatchAlong(watch, 10_100, video(0, true))).toEqual({ pause: false, seekTo: null, play: true })
    expect(followWatchAlong(watch, 15_000, video(4.8, false))).toEqual({ pause: false, seekTo: null, play: false })
  })

  it("jumps back onto the host's timeline when it drifts too far", () => {
    expect(followWatchAlong(watch, 15_000, video(4.5, false))).toEqual({ pause: false, seekTo: 5, play: false })
    // A player who re-joins picks it up at the current point.
    expect(followWatchAlong(watch, 40_000, video(0, true))).toEqual({ pause: false, seekTo: 30, play: true })
  })

  it("stops at the end", () => {
    expect(followWatchAlong(watch, 71_000, video(60, false))).toEqual({ pause: true, seekTo: null, play: false })
  })

  it("says where to pick up from after a click", () => {
    expect(watchAlongTime(watch, 12_500)).toBe(2.5)
    expect(watchAlongTime(watch, 9_000)).toBe(0)
  })
})

describe("the vote to skip", () => {
  const player = (id: string): Player => testPlayer(id, { isHost: id === "p1" })

  /** p1 (the host), p2 and p3, watching the original. */
  function watching(): GameState {
    const state = { ...createInitialState(), players: ["p1", "p2", "p3"].map(player) }
    return reduce(state, { type: "START_WATCHING", roundIndex: 0, timing: { enteredAt: 5_000, startsAt: 10_000, endsAt: 70_000 } })
  }
  const vote = (state: GameState, playerId: string, skip = true) => reduce(state, { type: "VOTE_SKIP_WATCH", playerId, skip })

  it("starts with nobody wanting to skip", () => {
    const state = watching()
    expect(state.watch).toEqual({ startsAt: 10_000, endsAt: 70_000, skipVotes: [] })
    expect(skipVoteCount(state)).toEqual({ votes: 0, of: 3 })
    expect(everyoneWantsToSkip(state)).toBe(false)
  })

  it("counts votes, which can be taken back", () => {
    let state = vote(vote(watching(), "p2"), "p1")
    expect(state.watch?.skipVotes).toEqual(["p2", "p1"])
    expect(skipVoteCount(state)).toEqual({ votes: 2, of: 3 })
    state = vote(state, "p2", false)
    expect(state.watch?.skipVotes).toEqual(["p1"])
    // Voting twice is still one vote.
    expect(vote(state, "p1").watch?.skipVotes).toEqual(["p1"])
  })

  it("is everyone once every player has voted", () => {
    const state = vote(vote(vote(watching(), "p1"), "p2"), "p3")
    expect(everyoneWantsToSkip(state)).toBe(true)
  })

  it("counts only connected players, keeping a dropped player's vote for when they re-join", () => {
    let state = vote(watching(), "p3")
    state = reduce(state, { type: "PLAYER_LEFT", playerId: "p3" })
    expect(state.watch?.skipVotes).toEqual(["p3"])
    expect(skipVoteCount(state)).toEqual({ votes: 0, of: 2 })
    state = vote(vote(state, "p1"), "p2")
    expect(everyoneWantsToSkip(state)).toBe(true)
    state = reduce(vote(state, "p2", false), { type: "PLAYER_REJOINED", playerId: "p3", name: "p3", avatar: DEFAULT_AVATAR })
    expect(skipVoteCount(state)).toEqual({ votes: 2, of: 3 })
  })

  it("forgets the vote of a player who leaves", () => {
    let state = vote(vote(watching(), "p3"), "p1")
    state = reduce(state, { type: "LEAVE_ROOM", playerId: "p3" })
    expect(state.watch?.skipVotes).toEqual(["p1"])
    expect(skipVoteCount(state)).toEqual({ votes: 1, of: 2 })
  })

  it("is over once role selection starts, and ignores votes outside the watch-along", () => {
    const timing = { enteredAt: 0, startsAt: 0, endsAt: 100_000 }
    const state = reduce(vote(watching(), "p1"), { type: "START_ROLE_SELECTION", timing, vote: true })
    expect(state.watch).toBeNull()
    expect(vote(state, "p2")).toBe(state)
    expect(everyoneWantsToSkip(state)).toBe(false)
  })
})
