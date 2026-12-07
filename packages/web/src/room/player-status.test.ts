import { describe, expect, it } from "vitest"
import { createInitialState, DEFAULT_AVATAR, type GameState, type Player, type SelectedScene } from "@dubbltake/shared"
import { playerStatus } from "./player-status"

const scene: SelectedScene = {
  sceneHash: "s1",
  title: "Scene",
  durationMs: 10_000,
  roles: [
    { id: "r1", name: "Captain", clipIds: ["c1", "c2"] },
    { id: "r2", name: "Mate", clipIds: ["c3"] },
  ],
  lineMs: { c1: 1000, c2: 1000, c3: 1000 },
}

function player(id: string, scenes: Player["scenes"] = {}): Player {
  return { id, name: id, avatar: DEFAULT_AVATAR, isHost: id === "a", connected: true, keyHash: null, scenes }
}

function game(change: Partial<GameState>): GameState {
  const state = createInitialState()
  return { ...state, players: [player("a"), player("b"), player("c")], settings: { ...state.settings, scenes: [scene] }, ...change }
}

describe("playerStatus", () => {
  it("shows scene downloads in the lobby", () => {
    const state = game({
      players: [player("a", { s1: { state: "ready" } }), player("b", { s1: { state: "downloading", percent: 40 } }), player("c", { s1: { state: "failed" } })],
    })
    expect(playerStatus(state, "a")).toEqual({ done: true })
    expect(playerStatus(state, "b")).toEqual({ text: "40%" })
    expect(playerStatus(state, "c")).toEqual({ text: "Failed" })
  })

  it("shows nothing in the lobby before any scene is picked", () => {
    const state = game({})
    expect(playerStatus({ ...state, settings: { ...state.settings, scenes: [] } }, "a")).toEqual({})
  })

  it("shows skip votes while watching", () => {
    const state = game({ phase: "watching", watch: { startsAt: 0, endsAt: 1, skipVotes: ["b"] } })
    expect(playerStatus(state, "b")).toEqual({ text: "Skip", done: true })
    expect(playerStatus(state, "a")).toEqual({})
  })

  it("shows who has locked in their role vote", () => {
    const state = game({ phase: "role-selection", roleVote: { ballots: { a: { roleIds: ["r1"], done: true }, b: { roleIds: [], done: false } }, closed: false } })
    expect(playerStatus(state, "a")).toEqual({ text: "Locked in", done: true })
    expect(playerStatus(state, "b")).toEqual({})
  })

  it("shows dubbing progress, done dubbers and spectators", () => {
    const state = game({
      phase: "dubbing",
      cast: [
        { roleId: "r1", playerId: "a" },
        { roleId: "r2", playerId: "b" },
      ],
      spectators: ["c"],
      dubbing: { done: ["b"] },
      dubs: { c1: { playerId: "a", sha256: "x", bytes: 1, sceneStartMs: 0, takeCount: 1, complete: true } },
    })
    expect(playerStatus(state, "a")).toEqual({ text: "1/2" })
    expect(playerStatus(state, "b")).toEqual({ text: "Done", done: true })
    expect(playerStatus(state, "c")).toEqual({ text: "Watching" })
  })

  it("shows who has voted, skipping included", () => {
    const state = game({ phase: "voting", vote: { candidates: [], ballots: { a: "b", b: null } } })
    expect(playerStatus(state, "a")).toEqual({ text: "Voted", done: true })
    expect(playerStatus(state, "b")).toEqual({ text: "Voted", done: true })
    expect(playerStatus(state, "c")).toEqual({})
  })

  it("shows who is ready on the final results", () => {
    const state = game({ phase: "final-results", final: { trophies: [], ready: ["c"] } })
    expect(playerStatus(state, "c")).toEqual({ text: "Ready", done: true })
    expect(playerStatus(state, "a")).toEqual({})
  })

  it("shows nothing for an unknown player", () => {
    expect(playerStatus(game({}), "zz")).toEqual({})
  })
})
