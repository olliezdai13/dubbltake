import { describe, expect, it } from "vitest"
import { planTake } from "../audio/recording-window"
import { PRACTICE_LINE, PRACTICE_MARK, PRACTICE_SCENE_SEC, PRACTICE_VIEW, PRACTICE_WINDOW, practiceCue, viewPercent } from "./practice-take"

describe("practice take", () => {
  it("records 4 seconds, head to tail, like a take in the game", () => {
    const plan = planTake(PRACTICE_LINE, PRACTICE_SCENE_SEC, PRACTICE_WINDOW)
    expect(plan.range).toEqual({ start: 0, end: PRACTICE_VIEW.end })
    expect(plan.silentSec).toBe(0)
    expect(plan.takeStart).toBe(PRACTICE_VIEW.start)
    expect(PRACTICE_VIEW.end - PRACTICE_VIEW.start).toBe(4)
  })

  it("counts 3, 2, 1, then cues talking, then stopping", () => {
    expect(practiceCue(0)).toEqual({ kind: "count", n: 3 })
    expect(practiceCue(1.2)).toEqual({ kind: "count", n: 2 })
    expect(practiceCue(2.9)).toEqual({ kind: "count", n: 1 })
    expect(practiceCue(PRACTICE_MARK.start)).toEqual({ kind: "talk" })
    expect(practiceCue(PRACTICE_MARK.end + 0.1)).toEqual({ kind: "stop" })
  })

  it("puts the line's marks inside the timeline, after the head", () => {
    expect(viewPercent(PRACTICE_VIEW.start)).toBe(0)
    expect(viewPercent(PRACTICE_MARK.start)).toBeCloseTo(12.5)
    expect(viewPercent(PRACTICE_MARK.end)).toBeCloseTo(87.5)
  })
})
