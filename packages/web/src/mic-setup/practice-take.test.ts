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

  it("starts straight away: the head, then talking, then stopping", () => {
    expect(PRACTICE_VIEW.start).toBe(0)
    expect(practiceCue(0.2)).toBe("wait")
    expect(practiceCue(PRACTICE_MARK.start)).toBe("talk")
    expect(practiceCue(PRACTICE_MARK.end + 0.1)).toBe("stop")
  })

  it("puts the line's marks inside the timeline, after the head", () => {
    expect(viewPercent(PRACTICE_VIEW.start)).toBe(0)
    expect(viewPercent(PRACTICE_MARK.start)).toBeCloseTo(12.5)
    expect(viewPercent(PRACTICE_MARK.end)).toBeCloseTo(87.5)
  })
})
