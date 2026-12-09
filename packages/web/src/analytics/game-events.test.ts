import { createInitialState, type GameState, type Phase } from "@dubbltake/shared"
import { describe, expect, it } from "vitest"
import { testDub, testPlayer, testScene } from "../../../shared/src/testing/fixtures"
import { gameEvents, sceneRef } from "./game-events"

const starter = { ...testScene({ hero: ["c1", "c2"], rival: ["c3"] }, { title: "Harbour Lights" }), origin: "starter" as const }
const custom = testScene({ hero: ["d1"] }, { hashChar: "b", title: "My own scene" })

function state(phase: Phase, roundIndex = 0, extra: Partial<GameState> = {}): GameState {
  const base = createInitialState()
  return {
    ...base,
    phase,
    roundIndex,
    players: [testPlayer("ann", { isHost: true }), testPlayer("bo"), testPlayer("cy", { connected: false })],
    settings: { ...base.settings, mode: "collaborate", scenes: [starter, custom] },
    ...extra,
  }
}

const names = (events: ReturnType<typeof gameEvents>) => events.map((e) => e.event)

describe("game analytics events", () => {
  it("sends nothing on the first state, or when the phase and round stay put", () => {
    expect(gameEvents(null, state("lobby"), true, 0)).toEqual([])
    expect(gameEvents(state("dubbing"), state("dubbing"), true, 0)).toEqual([])
  })

  it("starts a game, counting connected players and numbering games in the room", () => {
    const events = gameEvents(state("lobby"), state("watching"), true, 1)
    expect(events).toContainEqual({
      event: "game_started",
      props: { mode: "collaborate", player_count: 2, rounds_planned: 2, game_number: 2 },
    })
    expect(events).toContainEqual({ event: "phase_entered", props: { phase: "watching", round: 1, mode: "collaborate" } })
  })

  it("gives everyone else phase_entered only", () => {
    expect(names(gameEvents(state("lobby"), state("watching"), false, 0))).toEqual(["phase_entered"])
    expect(names(gameEvents(state("round-results", 0), state("final-results", 0), false, 0))).toEqual(["phase_entered"])
  })

  it("completes a round when the next one starts, naming starter scenes but never players' own", () => {
    const events = gameEvents(state("round-results", 0), state("watching", 1), true, 0)
    expect(events).toContainEqual({
      event: "round_completed",
      props: { mode: "collaborate", round: 1, scene: "Harbour Lights", player_count: 2 },
    })
    const last = gameEvents(state("round-results", 1), state("final-results", 1), true, 0)
    expect(last).toContainEqual({ event: "round_completed", props: { mode: "collaborate", round: 2, scene: "custom", player_count: 2 } })
    expect(last).toContainEqual({ event: "game_finished", props: { mode: "collaborate", rounds_played: 2, player_count: 2 } })
  })

  it("completes Solo rounds straight from the reveal", () => {
    const solo = (phase: Phase, round: number) => state(phase, round, { settings: { ...state("lobby").settings, mode: "solo" } })
    expect(names(gameEvents(solo("reveal", 0), solo("watching", 1), true, 0))).toContain("round_completed")
    expect(names(gameEvents(solo("reveal", 1), solo("final-results", 1), true, 0))).toEqual(["phase_entered", "round_completed", "game_finished"])
  })

  it("marks a game sent back to the lobby early as abandoned, but not one back from the final results", () => {
    expect(gameEvents(state("voting", 1), state("lobby"), true, 0)).toEqual([
      { event: "game_abandoned", props: { mode: "collaborate", round: 2, phase: "voting" } },
    ])
    expect(gameEvents(state("final-results", 1), state("lobby"), true, 0)).toEqual([])
  })

  it("sums up the round's dubbing as the reveal starts", () => {
    const cast = [
      { roleId: "hero", playerId: "ann" },
      { roleId: "rival", playerId: "bo" },
    ]
    const dubbing = state("dubbing", 0, { cast, phaseTiming: { enteredAt: 1000, startsAt: 2000, endsAt: 92_000 } })
    const reveal = state("reveal", 0, {
      cast,
      phaseTiming: { enteredAt: 62_400, startsAt: 63_000, endsAt: null },
      dubs: { c1: testDub("ann", { takeCount: 3 }), c3: testDub("bo", { takeCount: 1, complete: false }), other: testDub("ann") },
    })
    expect(gameEvents(dubbing, reveal, true, 0)).toContainEqual({
      event: "dubbing_summary",
      props: { mode: "collaborate", round: 1, scene: "Harbour Lights", players_cast: 2, lines: 3, recorded: 2, takes: 4, cut_short: 1, seconds: 60 },
    })
    expect(names(gameEvents(dubbing, reveal, false, 0))).toEqual(["phase_entered"])
  })

  it("names only starter scenes", () => {
    expect(sceneRef(starter)).toBe("Harbour Lights")
    expect(sceneRef(custom)).toBe("custom")
    expect(sceneRef(undefined)).toBe("custom")
  })
})
