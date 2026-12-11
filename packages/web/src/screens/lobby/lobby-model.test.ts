import { describe, expect, it } from "vitest"
import { createInitialState, DEFAULT_AVATAR, MAX_SCENES, type GameState, type Player, type SelectedScene } from "@dubbltake/shared"
import { describeBlocker, fitSceneFiles, modeUnfitReason, moveItem, plural, sceneReadiness, sceneSummary, skippedNote } from "./lobby-model"

const scene: SelectedScene = {
  sceneHash: "s1",
  title: "Lighthouse",
  durationMs: 48_000,
  roles: [
    { id: "a", name: "Captain", clipIds: ["c1", "c2"] },
    { id: "b", name: "Ghost", clipIds: ["c3"] },
  ],
  lineMs: { c1: 1000, c2: 2000, c3: 1500 },
}

function player(id: string, scenes: Player["scenes"]): Player {
  return { id, name: id, avatar: DEFAULT_AVATAR, isHost: id === "h", connected: true, keyHash: null, scenes }
}

describe("moveItem", () => {
  it("moves an item up or down", () => {
    expect(moveItem(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"])
    expect(moveItem(["a", "b", "c"], 0, 1)).toEqual(["b", "a", "c"])
  })

  it("leaves the list alone for moves out of range", () => {
    expect(moveItem(["a", "b"], 0, -1)).toEqual(["a", "b"])
    expect(moveItem(["a", "b"], 1, 2)).toEqual(["a", "b"])
  })
})

describe("sceneSummary", () => {
  it("gives the length, roles and lines", () => {
    expect(sceneSummary(scene)).toEqual({ length: "0:48", roles: 2, lines: 3 })
  })
})

describe("fitSceneFiles", () => {
  it("keeps the files that fit, in order, and counts the rest", () => {
    expect(fitSceneFiles(["a", "b", "c"], 2)).toEqual({ take: ["a", "b"], skipped: 1 })
    expect(fitSceneFiles(["a"], 3)).toEqual({ take: ["a"], skipped: 0 })
    expect(fitSceneFiles(["a", "b"], 0)).toEqual({ take: [], skipped: 2 })
    expect(fitSceneFiles(["a"], -1)).toEqual({ take: [], skipped: 1 })
  })
})

describe("skippedNote", () => {
  it("says how many scenes were left out of the game at the cap", () => {
    expect(skippedNote(0)).toBeNull()
    expect(skippedNote(1)).toBe(`${MAX_SCENES} scenes max, so 1 scene is only in your scenes.`)
    expect(skippedNote(3)).toBe(`${MAX_SCENES} scenes max, so 3 scenes are only in your scenes.`)
  })
})

describe("plural", () => {
  it("adds an s except for one", () => {
    expect(plural(1, "role")).toBe("1 role")
    expect(plural(3, "role")).toBe("3 roles")
  })
})

describe("sceneReadiness", () => {
  it("counts who has a scene, and notices failures", () => {
    const state: GameState = {
      ...createInitialState(),
      players: [player("h", { s1: { state: "ready" } }), player("p", { s1: { state: "failed" } }), player("q", {})],
    }
    expect(sceneReadiness(state, "s1")).toEqual({ ready: 1, total: 3, failed: true })
  })
})

describe("modeUnfitReason", () => {
  it("explains why an available mode doesn't fit the room, and is null when it fits or is WIP", () => {
    expect(modeUnfitReason("solo", 1)).toBeNull()
    expect(modeUnfitReason("solo", 2)).toBe("1 player only")
    expect(modeUnfitReason("collaborate", 1)).toBe("2+ players")
    expect(modeUnfitReason("collaborate", 2)).toBeNull()
    expect(modeUnfitReason("collaborate", 8)).toBeNull()
    expect(modeUnfitReason("collaborate", 9)).toBe("8 players max")
    expect(modeUnfitReason("versus", 1)).toBeNull()
    expect(modeUnfitReason("team-versus", 2)).toBeNull()
  })
})

describe("describeBlocker", () => {
  it("names the player limits from the mode", () => {
    const initial = createInitialState()
    const state = { ...initial, settings: { ...initial.settings, mode: "collaborate" as const } }
    expect(describeBlocker("few-players", state)).toBe("Needs 2 or more players")
    expect(describeBlocker("no-scenes", state)).toBe("Add a scene to start")
  })

  it("points a host on their own to Solo, and keeps Solo to one player", () => {
    const initial = createInitialState()
    const one = { ...initial, settings: { ...initial.settings, mode: "collaborate" as const }, players: [player("a", {})] }
    expect(describeBlocker("few-players", one)).toBe("Needs 2 or more players, or pick Solo")
    const solo = { ...one, settings: { ...one.settings, mode: "solo" as const } }
    expect(describeBlocker("many-players", solo)).toBe("Solo is for 1 player")
  })
})

