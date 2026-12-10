import { describe, expect, it } from "vitest"
import { planTake } from "../audio/recording-window"
import { TEST_LINE, TEST_MARK, TEST_SCENE_SEC, TEST_VIEW, TEST_WINDOW, micTestCue, viewPercent } from "./setup-mic-test"

describe("mic test", () => {
  it("records 4 seconds, head to tail, like a take in the game", () => {
    const plan = planTake(TEST_LINE, TEST_SCENE_SEC, TEST_WINDOW)
    expect(plan.range).toEqual({ start: 0, end: TEST_VIEW.end })
    expect(plan.silentSec).toBe(0)
    expect(plan.takeStart).toBe(TEST_VIEW.start)
    expect(TEST_VIEW.end - TEST_VIEW.start).toBe(4)
  })

  it("starts straight away: the head, then talking, then stopping", () => {
    expect(TEST_VIEW.start).toBe(0)
    expect(micTestCue(0.2)).toBe("wait")
    expect(micTestCue(TEST_MARK.start)).toBe("talk")
    expect(micTestCue(TEST_MARK.end + 0.1)).toBe("stop")
  })

  it("puts the line's marks inside the timeline, after the head", () => {
    expect(viewPercent(TEST_VIEW.start)).toBe(0)
    expect(viewPercent(TEST_MARK.start)).toBeCloseTo(12.5)
    expect(viewPercent(TEST_MARK.end)).toBeCloseTo(87.5)
  })
})
