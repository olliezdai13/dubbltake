import { describe, expect, it } from "vitest"
import { createInitialState, DEFAULT_AVATAR, LEAD_IN_MS, type GameState, type Player, type SelectedScene } from "@dubbltake/shared"
import { phaseSplash, SPECTATE_SPLASH, VOTING_SPLASH } from "./room-splash"

const scene: SelectedScene = {
  sceneHash: "s1",
  title: "Scene",
  durationMs: 10_000,
  roles: [
    { id: "r1", name: "The Captain", clipIds: ["c1"] },
    { id: "r2", name: "Bob", clipIds: ["c2"] },
    { id: "r3", name: "Eve", clipIds: ["c3"] },
  ],
  lineMs: { c1: 1000, c2: 1000, c3: 1000 },
}

function player(id: string): Player {
  return { id, name: id, avatar: DEFAULT_AVATAR, isHost: id === "a", connected: true, keyHash: null, scenes: {} }
}

const END = 50_000

function game(change: Partial<GameState>): GameState {
  const state = createInitialState()
  return {
    ...state,
    players: [player("a"), player("b"), player("c")],
    settings: { ...state.settings, scenes: [scene] },
    roundIndex: 0,
    phaseTiming: { enteredAt: 40_000, startsAt: 40_350, endsAt: END },
    ...change,
  }
}

const cast = [
  { roleId: "r1", playerId: "a" },
  { roleId: "r2", playerId: "b" },
  { roleId: "r3", playerId: "a" },
]

describe("phaseSplash", () => {
  const at = END - LEAD_IN_MS.splash

  it("tells each dubber their roles once they're dealt at random, for the end of the phase", () => {
    const state = game({ phase: "role-selection", roleVote: null, cast, spectators: ["c"] })
    expect(phaseSplash(state, "a")).toMatchObject({ at, durationMs: LEAD_IN_MS.splash, title: "You're playing The Captain and Eve" })
    expect(phaseSplash(state, "b")).toMatchObject({ at, title: "You're playing Bob" })
  })

  it("gives players with no role the spectating splash at the same moment", () => {
    const state = game({ phase: "role-selection", roleVote: null, cast, spectators: ["c"] })
    expect(phaseSplash(state, "c")).toEqual({ at, durationMs: LEAD_IN_MS.splash, ...SPECTATE_SPLASH })
  })

  it("waits for the role vote to close", () => {
    const open = game({ phase: "role-selection", roleVote: { ballots: {}, closed: false } })
    expect(phaseSplash(open, "a")).toBeNull()
    const closed = game({ phase: "role-selection", roleVote: { ballots: {}, closed: true }, cast })
    expect(phaseSplash(closed, "a")).toMatchObject({ at, title: "You're playing The Captain and Eve" })
  })

  it("calls voting time after the reveal, for everyone", () => {
    const state = game({ phase: "reveal", cast })
    expect(phaseSplash(state, "a")).toEqual({ at, durationMs: LEAD_IN_MS.splash, ...VOTING_SPLASH })
    expect(phaseSplash(state, null)).toEqual({ at, durationMs: LEAD_IN_MS.splash, ...VOTING_SPLASH })
  })

  it("shows nothing in other phases", () => {
    expect(phaseSplash(game({ phase: "dubbing", cast }), "c")).toBeNull()
    expect(phaseSplash(game({ phase: "voting", cast }), "a")).toBeNull()
  })
})
