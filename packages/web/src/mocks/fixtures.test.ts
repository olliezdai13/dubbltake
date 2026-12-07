import { describe, expect, it } from "vitest"
import {
  cleanBallot,
  cleanSettings,
  cleanTake,
  currentScene,
  MAX_NAME_LENGTH,
  parseSceneManifest,
  reduce,
  sanitizeAvatar,
  type GameState,
} from "@dubbltake/shared"
import { MOCK_FIXTURES, MOCK_GROUPS } from "./fixtures"
import { mockHash, parseMockRoute } from "./route"
import { ALL_SCENES } from "./scenes"

/** What PhaseScreen needs to show anything for the phase. */
function phaseHasItsData(state: GameState): boolean {
  switch (state.phase) {
    case "lobby":
      return true
    case "watching":
      return state.watch !== null
    case "role-selection":
      return true
    case "dubbing":
      return state.dubbing !== null
    case "reveal":
      return state.reveal !== null
    case "voting":
      return state.vote !== null
    case "round-results":
      return state.rounds.length > 0
    case "final-results":
      return state.final !== null
  }
}

function checkState(state: GameState, ownId: string) {
  const ids = new Set(state.players.map((p) => p.id))
  expect(ids.has(ownId)).toBe(true)
  expect(phaseHasItsData(state)).toBe(true)
  for (const p of state.players) {
    expect(p.name.length).toBeLessThanOrEqual(MAX_NAME_LENGTH)
    expect(sanitizeAvatar(p.avatar)).toEqual(p.avatar)
  }

  // The settings are what the host would accept from the lobby.
  expect(cleanSettings(state.settings)).toEqual(state.settings)

  // The cast, ballots and takes all point at real players, roles and lines.
  const scene = currentScene(state)
  const roleIds = scene?.roles.map((r) => r.id) ?? []
  for (const c of state.cast) {
    expect(roleIds).toContain(c.roleId)
    expect(ids.has(c.playerId)).toBe(true)
  }
  for (const id of state.spectators) expect(ids.has(id)).toBe(true)
  for (const ballot of Object.values(state.roleVote?.ballots ?? {})) expect(cleanBallot(ballot, roleIds)).toEqual(ballot)
  for (const [clipId, dub] of Object.entries(state.dubs)) {
    expect(scene?.roles.some((r) => r.clipIds.includes(clipId))).toBe(true)
    expect(cleanTake({ clipId, ...dub }, scene!.durationMs)).not.toBeNull()
  }
  for (const [voter, choice] of Object.entries(state.vote?.ballots ?? {})) {
    expect(ids.has(voter)).toBe(true)
    if (choice !== null) expect(state.vote!.candidates.some((c) => c.id === choice && !c.owners.includes(voter))).toBe(true)
  }

  // It goes over the wire as JSON, and the reducer still takes it.
  expect(JSON.parse(JSON.stringify(state))).toEqual(state)
  const message = { id: 999, senderId: ownId, senderName: "x", text: "hi", sentAt: 0 }
  expect(reduce(state, { type: "SEND_CHAT", message }).chat.at(-1)).toEqual(message)
}

describe("mock fixtures", () => {
  it("have unique ids in known groups", () => {
    const ids = MOCK_FIXTURES.map((f) => f.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const f of MOCK_FIXTURES) expect(MOCK_GROUPS).toContain(f.group)
    for (const group of MOCK_GROUPS) expect(MOCK_FIXTURES.some((f) => f.group === group)).toBe(true)
  })

  it("use valid scene manifests", () => {
    for (const scene of ALL_SCENES) expect(() => parseSceneManifest(scene.manifest)).not.toThrow()
  })

  for (const fixture of MOCK_FIXTURES) {
    it(`${fixture.id} builds a valid state`, () => {
      const setup = fixture.build()
      checkState(setup.state, setup.ownId)
      if (setup.next) checkState(setup.next.state, setup.ownId)
      const { enteredAt, endsAt } = setup.state.phaseTiming
      if (setup.state.phase !== "lobby") {
        expect(setup.at).toBeGreaterThanOrEqual(enteredAt)
        if (endsAt !== null) expect(setup.at).toBeLessThanOrEqual(endsAt)
      }
    })
  }
})

describe("mock routes", () => {
  it("round-trip", () => {
    const route = { id: "desk", bare: true, t: -1.5, live: true, as: "jo", sound: false }
    expect(parseMockRoute(mockHash(route))).toEqual(route)
    expect(parseMockRoute("#mocks")).toEqual({ id: null, bare: false, t: null, live: false, as: null, sound: false })
  })
})
