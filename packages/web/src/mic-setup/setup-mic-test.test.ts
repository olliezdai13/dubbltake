import { describe, expect, it } from "vitest"
import { planTake } from "../audio/recording-window"
import { TEST_LINE, TEST_MARK, TEST_SCENE_SEC, TEST_VIEW, TEST_WINDOW, TEST_WORDS, viewPercent, wordState } from "./setup-mic-test"

describe("mic test", () => {
  it("records 4 seconds, head to tail, like a take in the game", () => {
    const plan = planTake(TEST_LINE, TEST_SCENE_SEC, TEST_WINDOW)
    expect(plan.range).toEqual({ start: 0, end: TEST_VIEW.end })
    expect(plan.silentSec).toBe(0)
    expect(plan.takeStart).toBe(TEST_VIEW.start)
    expect(TEST_VIEW.end - TEST_VIEW.start).toBe(4)
  })

  it("starts straight away, and lights each word as its beat comes", () => {
    expect(TEST_VIEW.start).toBe(0)
    const two = TEST_WORDS[1]
    expect(wordState(two, two.start - 0.1)).toBe("todo")
    expect(wordState(two, two.start)).toBe("now")
    expect(wordState(two, two.end)).toBe("done")
  })

  it("keeps the words inside the line, after the head and before the tail", () => {
    for (const w of TEST_WORDS) {
      expect(w.start).toBeGreaterThanOrEqual(TEST_MARK.start)
      expect(w.end).toBeLessThanOrEqual(TEST_MARK.end)
    }
    expect(viewPercent(TEST_VIEW.start)).toBe(0)
    expect(viewPercent(TEST_MARK.start)).toBeCloseTo(12.5)
  })
})
