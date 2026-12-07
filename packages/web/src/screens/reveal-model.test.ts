import type { RoleCasting, SceneClip } from "@dubbltake/shared"
import { describe, expect, it } from "vitest"
import { castChips, speakingPlayers, speakingRoles } from "./reveal-model"

const clip = (id: string, roleId: string, startMs: number, endMs: number): SceneClip => ({ id, roleId, startMs, endMs, line: id })

const cast: RoleCasting[] = [
  { roleId: "captain", playerId: "sam" },
  { roleId: "cook", playerId: "kit" },
  { roleId: "parrot", playerId: "sam" },
]

const clips = [clip("c1", "captain", 0, 2000), clip("c2", "cook", 1500, 3000), clip("c3", "parrot", 4000, 5000)]

describe("castChips", () => {
  it("gives each player one chip with their roles, in scene order", () => {
    expect(castChips(cast, ["captain", "cook", "parrot"])).toEqual([
      { playerId: "sam", roleIds: ["captain", "parrot"] },
      { playerId: "kit", roleIds: ["cook"] },
    ])
  })

  it("leaves out players with no role", () => {
    expect(castChips([{ roleId: "cook", playerId: "kit" }], ["captain", "cook"])).toEqual([{ playerId: "kit", roleIds: ["cook"] }])
  })
})

describe("speakingPlayers", () => {
  it("lights the player whose line is playing", () => {
    expect([...speakingPlayers(clips, cast, 0.5)]).toEqual(["sam"])
    expect([...speakingPlayers(clips, cast, 4.2)]).toEqual(["sam"])
  })

  it("lights several players when lines overlap", () => {
    expect(speakingPlayers(clips, cast, 1.8)).toEqual(new Set(["sam", "kit"]))
  })

  it("lights nobody between lines, or after a line ends", () => {
    expect(speakingPlayers(clips, cast, 3.5).size).toBe(0)
    expect(speakingPlayers(clips, cast, 5).size).toBe(0)
  })

  it("lights nobody for a role nobody holds", () => {
    expect(speakingPlayers(clips, [{ roleId: "cook", playerId: "kit" }], 0.5).size).toBe(0)
  })
})

describe("speakingRoles", () => {
  it("lights the role whose line is playing, several when lines overlap", () => {
    expect(speakingRoles(clips, 0.5)).toEqual(new Set(["captain"]))
    expect(speakingRoles(clips, 1.8)).toEqual(new Set(["captain", "cook"]))
    expect(speakingRoles(clips, 4.2)).toEqual(new Set(["parrot"]))
  })

  it("lights nothing between lines, before the scene, or after a line ends", () => {
    expect(speakingRoles(clips, 3.5).size).toBe(0)
    expect(speakingRoles(clips, -1).size).toBe(0)
    expect(speakingRoles(clips, 5).size).toBe(0)
  })
})
