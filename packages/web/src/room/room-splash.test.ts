import { describe, expect, it } from "vitest"
import { createInitialState, DEFAULT_AVATAR, LEAD_IN_MS, type GameState, type Player, type SelectedScene } from "@dubbltake/shared"
import { PHASE_CHANGE_SLACK_MS, phaseSplash, roundCompleteSplash, splashToShow, SPECTATE_SPLASH, VOTING_SPLASH, WRAP_SPLASH, type RoomSplash } from "./room-splash"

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
    settings: { ...state.settings, mode: "collaborate", scenes: [scene] },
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
    expect(phaseSplash(state, "c")).toEqual({ at, durationMs: LEAD_IN_MS.splash, closesPhase: true, ...SPECTATE_SPLASH })
  })

  it("waits for the role vote to close", () => {
    const open = game({ phase: "role-selection", roleVote: { ballots: {}, closed: false } })
    expect(phaseSplash(open, "a")).toBeNull()
    const closed = game({ phase: "role-selection", roleVote: { ballots: {}, closed: true }, cast })
    expect(phaseSplash(closed, "a")).toMatchObject({ at, title: "You're playing The Captain and Eve" })
  })

  it("calls voting time after the reveal, for everyone", () => {
    const state = game({ phase: "reveal", cast })
    expect(phaseSplash(state, "a")).toEqual({ at, durationMs: LEAD_IN_MS.splash, closesPhase: true, ...VOTING_SPLASH })
    expect(phaseSplash(state, null)).toEqual({ at, durationMs: LEAD_IN_MS.splash, closesPhase: true, ...VOTING_SPLASH })
  })

  it("calls a wrap as Solo dubbing wraps up, however it ended", () => {
    const solo = { ...game({}).settings, mode: "solo" as const }
    const state = game({ phase: "dubbing", cast, settings: solo, dubbing: { done: [], wrapEndsAt: END } })
    expect(phaseSplash(state, "a")).toEqual({ at: END - LEAD_IN_MS.splash, durationMs: LEAD_IN_MS.splash, closesPhase: true, ...WRAP_SPLASH })
    expect(phaseSplash({ ...state, dubbing: { done: [] } }, "a")).toBeNull()
  })

  it("calls the round complete after a Solo reveal", () => {
    const state = game({ phase: "reveal", cast, roundIndex: 1, settings: { ...game({}).settings, mode: "solo" } })
    expect(phaseSplash(state, "a")).toEqual({ at, durationMs: LEAD_IN_MS.splash, closesPhase: true, ...roundCompleteSplash(2) })
    expect(phaseSplash(state, "a")?.title).toBe("Round 2 complete!")
  })

  it("shows nothing in other phases", () => {
    expect(phaseSplash(game({ phase: "dubbing", cast }), "c")).toBeNull()
    expect(phaseSplash(game({ phase: "voting", cast }), "a")).toBeNull()
  })
})

describe("splashToShow", () => {
  const closing: RoomSplash = { at: 10_000, durationMs: 2_000, closesPhase: true, ...roundCompleteSplash(1) }
  const CLOSE = 650

  it("keeps a closing splash up past its time until the next phase arrives", () => {
    expect(splashToShow(closing, null, null, 0)).toEqual({ ...closing, durationMs: 2_000 + PHASE_CHANGE_SLACK_MS })
  })

  it("keeps it up in the next phase until the curtains have closed over it", () => {
    // The next phase began as the splash ended, a little late over the network.
    expect(splashToShow(null, closing, CLOSE, 12_040)).toEqual({ ...closing, durationMs: 2_040 + CLOSE })
  })

  it("takes it off at once when the next phase arrives with a swap", () => {
    expect(splashToShow(null, closing, null, 12_000)).toBeNull()
  })

  it("doesn't bring back a splash from long before the phase began", () => {
    expect(splashToShow(null, closing, CLOSE, 12_000 + PHASE_CHANGE_SLACK_MS + 1)).toBeNull()
  })

  it("leaves other splashes as they are", () => {
    const wrap: RoomSplash = { at: 10_000, durationMs: 2_000, ...WRAP_SPLASH }
    expect(splashToShow(wrap, null, CLOSE, 0)).toBe(wrap)
    expect(splashToShow(null, wrap, CLOSE, 12_000)).toBeNull()
  })
})
