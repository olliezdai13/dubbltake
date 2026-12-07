import { describe, expect, it } from "vitest"
import { anySending, lineState, linesByRole, linesHave, startIndex, unrecordedCount } from "./desk-lines"

describe("desk lines", () => {
  it("says where each line is at", () => {
    expect(lineState({ hasTake: false, upload: null })).toBe("empty")
    expect(lineState({ hasTake: true, upload: "encoding" })).toBe("recorded")
    expect(lineState({ hasTake: true, upload: "sent" })).toBe("sent")
    expect(lineState({ hasTake: true, upload: "failed" })).toBe("failed")
    // Sent before a re-join: the host has it, this browser doesn't.
    expect(lineState({ hasTake: true, upload: "sent" })).toBe("sent")
  })

  it("counts lines that would play silent", () => {
    expect(
      unrecordedCount([
        { hasTake: true, upload: "sent" },
        { hasTake: false, upload: null },
        { hasTake: false, upload: null },
      ]),
    ).toBe(2)
    expect(unrecordedCount([])).toBe(0)
  })

  it("knows when takes are still on their way", () => {
    expect(anySending([{ hasTake: true, upload: "sent" }])).toBe(false)
    expect(anySending([{ hasTake: true, upload: "sending" }])).toBe(true)
    expect(anySending([{ hasTake: true, upload: "encoding" }])).toBe(true)
  })

  it("groups lines by role, roles in the order they first speak", () => {
    // Scene order: Ann, Bob, Ann, Cy, Bob.
    const lines = [
      { id: "1", roleId: "ann" },
      { id: "2", roleId: "bob" },
      { id: "3", roleId: "ann" },
      { id: "4", roleId: "cy" },
      { id: "5", roleId: "bob" },
    ]
    expect(linesByRole(lines).map((l) => l.id)).toEqual(["1", "3", "2", "5", "4"])
  })

  it("leaves a single role's lines in scene order", () => {
    const lines = [
      { id: "a", roleId: "x" },
      { id: "b", roleId: "x" },
    ]
    expect(linesByRole(lines)).toEqual(lines)
    expect(linesByRole([])).toEqual([])
  })

  it("opens at the first line, in role order, with no take", () => {
    const ordered = linesByRole([
      { id: "1", roleId: "ann" },
      { id: "2", roleId: "bob" },
      { id: "3", roleId: "ann" },
    ])
    // Ann's lines are both done, so a re-join opens on Bob's.
    const done = new Set(["1", "3"])
    expect(startIndex(ordered, (l) => done.has(l.id))).toBe(2)
    expect(startIndex(ordered, () => false)).toBe(0)
    // Everything done: back to the start.
    expect(startIndex(ordered, () => true)).toBe(0)
  })

  it("words the warning", () => {
    expect(linesHave(1)).toBe("1 line has")
    expect(linesHave(3)).toBe("3 lines have")
  })
})
