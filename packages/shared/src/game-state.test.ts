import { describe, expect, it } from "vitest"
import {
  allDubs,
  canStartGame,
  createInitialState,
  dubbingProgress,
  linesOf,
  MAX_SCENES,
  playedRounds,
  playersYetToVote,
  sceneDownloads,
  startBlocker,
  type GameState,
} from "./game-state.js"
import { MODES } from "./modes.js"
import { reduce } from "./reducer.js"
import { testDub, testPlayer, testScene } from "./testing/fixtures.js"

const clip = (id: string, roleId: string, startMs: number) => ({ id, roleId, startMs, endMs: startMs + 1000, line: "" })

describe("linesOf", () => {
  const clips = [clip("c3", "b", 5000), clip("c1", "a", 1000), clip("c2", "b", 2000), clip("c4", "c", 3000)]
  const cast = [
    { roleId: "a", playerId: "p1" },
    { roleId: "b", playerId: "p1" },
    { roleId: "c", playerId: "p2" },
  ]

  it("gives every clip of the player's roles, in scene order", () => {
    expect(linesOf(clips, cast, "p1").map((c) => c.id)).toEqual(["c1", "c2", "c3"])
  })

  it("is empty for a spectator", () => {
    expect(linesOf(clips, cast, "p3")).toEqual([])
  })
})

/** A state partway through round `roundIndex` of the given scenes. */
function inRound(overrides: Partial<GameState>): GameState {
  const initial = createInitialState()
  return { ...initial, phase: "dubbing", ...overrides, settings: { ...initial.settings, ...overrides.settings } }
}

describe("dubbingProgress", () => {
  it("counts each cast player's lines the host has a take of", () => {
    const state = inRound({
      players: [testPlayer("p1"), testPlayer("p2"), testPlayer("p3")],
      settings: { ...createInitialState().settings, scenes: [testScene({ a: ["c1", "c2"], b: ["c3"] })] },
      cast: [
        { roleId: "a", playerId: "p1" },
        { roleId: "b", playerId: "p2" },
      ],
      dubbing: { done: ["p2"] },
      dubs: { c1: testDub("p1") },
    })
    expect(dubbingProgress(state).map(({ player, ...rest }) => ({ id: player.id, ...rest }))).toEqual([
      { id: "p1", sent: 1, lines: 2, done: false },
      { id: "p2", sent: 0, lines: 1, done: true },
    ])
  })
})

describe("role vote ballots", () => {
  const voting = (ballots: Record<string, { roleIds: string[]; done: boolean }>): GameState => ({
    ...createInitialState(),
    phase: "role-selection",
    players: [testPlayer("p1"), testPlayer("p2"), testPlayer("p3", { connected: false })],
    roleVote: { ballots, closed: false },
  })
  const yetToVote = (state: GameState) => playersYetToVote(state).map((p) => p.id)

  it("waits only on connected players who haven't locked in", () => {
    expect(yetToVote(voting({}))).toEqual(["p1", "p2"])
    expect(yetToVote(voting({ p1: { roleIds: ["a"], done: false }, p2: { roleIds: [], done: true } }))).toEqual(["p1"])
  })

  it("replaces a player's whole ballot on each update", () => {
    let state = voting({})
    state = reduce(state, { type: "CAST_VOTE", playerId: "p1", ballot: { roleIds: ["a", "b"], done: false } })
    state = reduce(state, { type: "CAST_VOTE", playerId: "p1", ballot: { roleIds: ["b"], done: true } })
    expect(state.roleVote?.ballots).toEqual({ p1: { roleIds: ["b"], done: true } })
  })
})

describe("starting a game", () => {
  const sceneA = testScene({ a: ["c1"] }, { hashChar: "a" })
  const sceneB = testScene({ b: ["c2"] }, { hashChar: "b" })
  const lobby = (players: GameState["players"], scenes = [sceneA, sceneB]): GameState => ({
    ...createInitialState(),
    players,
    settings: { ...createInitialState().settings, mode: "collaborate", scenes },
  })
  const ready = { state: "ready" as const }

  it("needs a scene", () => {
    expect(startBlocker(lobby([testPlayer("h", { isHost: true }), testPlayer("p")], []))).toBe("no-scenes")
  })

  it("needs enough players for the mode, and not too many", () => {
    const host = testPlayer("h", { isHost: true, scenes: { [sceneA.sceneHash]: ready, [sceneB.sceneHash]: ready } })
    expect(startBlocker(lobby([host]))).toBe("few-players")
    const many = Array.from({ length: MODES.collaborate.maxPlayers }, (_, i) => testPlayer(`p${i}`))
    expect(startBlocker(lobby([host, ...many]))).toBe("many-players")
  })

  it("waits until every player has every scene", () => {
    const host = testPlayer("h", { isHost: true, scenes: { [sceneA.sceneHash]: ready, [sceneB.sceneHash]: ready } })
    const half = testPlayer("p", { scenes: { [sceneA.sceneHash]: ready } })
    expect(startBlocker(lobby([host, half]))).toBe("downloading")
    const all = testPlayer("p", { scenes: { [sceneA.sceneHash]: ready, [sceneB.sceneHash]: ready } })
    expect(canStartGame(lobby([host, all]))).toBe(true)
  })

  it("sums a player's downloads across scenes", () => {
    const settings = lobby([]).settings
    const player = testPlayer("p", { scenes: { [sceneA.sceneHash]: ready, [sceneB.sceneHash]: { state: "downloading", percent: 50 } } })
    expect(sceneDownloads(player, settings)).toEqual({ ready: 1, total: 2, failed: false, percent: 75 })
    const failed = testPlayer("p", { scenes: { [sceneB.sceneHash]: { state: "failed" } } })
    expect(sceneDownloads(failed, settings)).toMatchObject({ ready: 0, failed: true, percent: 0 })
  })

  it("keeps only the chosen scenes' statuses when the list changes, and the host has them all", () => {
    let state = lobby([testPlayer("h", { isHost: true }), testPlayer("p", { scenes: { [sceneA.sceneHash]: ready } })], [])
    state = reduce(state, { type: "UPDATE_SETTINGS", settings: { scenes: [sceneA, sceneB] } })
    expect(state.players[0].scenes).toEqual({ [sceneA.sceneHash]: ready, [sceneB.sceneHash]: ready })
    expect(state.players[1].scenes).toEqual({ [sceneA.sceneHash]: ready })
    state = reduce(state, { type: "UPDATE_SETTINGS", settings: { scenes: [sceneB] } })
    expect(state.players[1].scenes).toEqual({})
  })

  it("never keeps more than MAX_SCENES scenes", () => {
    const many = [..."abcdefg"].map((c) => testScene({ a: ["c1"] }, { hashChar: c }))
    const state = reduce(lobby([], []), { type: "UPDATE_SETTINGS", settings: { scenes: many } })
    expect(state.settings.scenes).toEqual(many.slice(0, MAX_SCENES))
  })
})

describe("played rounds", () => {
  const sceneA = testScene({ a: ["c1"] }, { hashChar: "a" })
  const sceneB = testScene({ a: ["c1"] }, { hashChar: "b" })
  const record = { scene: sceneA, cast: [{ roleId: "a", playerId: "p1" }], spectators: [], dubs: { c1: testDub("p1", { sha256: "1".repeat(64) }) }, votes: {}, points: {} }

  it("lists finished rounds, then the one in progress once it's cast", () => {
    const state = inRound({
      roundIndex: 1,
      rounds: [record],
      settings: { ...createInitialState().settings, scenes: [sceneA, sceneB] },
      cast: [{ roleId: "a", playerId: "p2" }],
      dubs: { c1: testDub("p2", { sha256: "2".repeat(64) }) },
    })
    expect(playedRounds(state).map((r) => r.scene.sceneHash)).toEqual([sceneA.sceneHash, sceneB.sceneHash])
    // Clips with the same id in different rounds are kept apart.
    expect(Object.keys(allDubs(state))).toEqual(["0:c1", "1:c1"])
  })

  it("doesn't list the round in progress twice once it's recorded", () => {
    const state = inRound({ phase: "round-results", roundIndex: 0, rounds: [record], settings: { ...createInitialState().settings, scenes: [sceneA] }, cast: record.cast })
    expect(playedRounds(state)).toHaveLength(1)
  })
})
