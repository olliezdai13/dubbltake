import { describe, expect, it } from "vitest"
import type { SceneClip, SceneRole } from "@dubbltake/shared"
import { clipLabel, describeExportProblems, findExportProblems, hasExportProblems } from "./export-problems"

const DURATION = 55_880
const roles: SceneRole[] = [
  { id: "r_captain", name: "Captain" },
  { id: "r_cook", name: "Cook" },
]

function clip(id: string, startMs: number, endMs: number, line = "", roleId = "r_captain"): SceneClip {
  return { id, roleId, startMs, endMs, line }
}

function check(clips: SceneClip[], title = "Scene", sceneRoles = roles) {
  return findExportProblems({ title, roles: sceneRoles, clips, durationMs: DURATION })
}

describe("findExportProblems", () => {
  it("finds nothing wrong with a valid scene", () => {
    const problems = check([clip("c_1", 0, 1_000), clip("c_2", 54_000, DURATION)])
    expect(problems).toEqual({ scene: [], clips: [] })
    expect(hasExportProblems(problems)).toBe(false)
  })

  it("flags a clip that ends after the scene", () => {
    const problems = check([clip("c_1", 54_000, 56_150)])
    expect(problems.clips).toEqual([{ clipId: "c_1", field: "time", text: "ends at 56.15 s, after the scene ends at 55.88 s" }])
    expect(hasExportProblems(problems)).toBe(true)
  })

  it("flags a clip that doesn't end after it starts", () => {
    expect(check([clip("c_1", 2_000, 2_000)]).clips).toEqual([
      { clipId: "c_1", field: "time", text: "ends at 2.00 s, which is not after its start at 2.00 s" },
    ])
  })

  it("flags a clip whose role is gone", () => {
    expect(check([clip("c_1", 0, 1_000, "", "r_missing")]).clips).toEqual([{ clipId: "c_1", field: "role", text: "has no role" }])
  })

  it("flags a missing title and unnamed roles", () => {
    expect(check([], "  ", [{ id: "r_1", name: " " }]).scene).toEqual([
      "The scene needs a title.",
      "Role 1 needs a name.",
    ])
  })
})

describe("describeExportProblems", () => {
  it("names clips by number, role and line, as the table shows them", () => {
    const clips = [
      ...Array.from({ length: 13 }, (_, i) => clip(`c_${i}`, i * 1_000, i * 1_000 + 500)),
      clip("c_last", 55_000, 56_150, "Crikey! Oh, what a mess we're in"),
    ]
    expect(describeExportProblems(check(clips), clips, roles)).toEqual([
      'Line 14 (Captain: "Crikey! Oh, what a m...") ends at 56.15 s, after the scene ends at 55.88 s.',
    ])
  })

  it("puts scene problems first", () => {
    const clips = [clip("c_1", 3_000, 1_000)]
    expect(describeExportProblems(check(clips, ""), clips, roles)).toEqual([
      "The scene needs a title.",
      "Line 1 (Captain) ends at 1.00 s, which is not after its start at 3.00 s.",
    ])
  })
})

describe("clipLabel", () => {
  it("shows short lines whole", () => {
    expect(clipLabel(clip("c", 0, 1, "Ahoy!", "r_cook"), 0, roles)).toBe('Line 1 (Cook: "Ahoy!")')
  })

  it("leaves out what the clip doesn't have", () => {
    expect(clipLabel(clip("c", 0, 1, "", "r_missing"), 4, roles)).toBe("Line 5")
    expect(clipLabel(clip("c", 0, 1, "Ahoy!", "r_missing"), 4, roles)).toBe('Line 5 ("Ahoy!")')
  })
})
