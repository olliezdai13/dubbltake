import { describe, expect, it } from "vitest"
import { LEAD_IN_MS } from "@dubbltake/shared"
import {
  countdownLeadInMs,
  coverAmount,
  coverSwapped,
  coverTotalMs,
  crossedMarks,
  CURTAIN_TIMING,
  MAX_CROSSING_STEP_MS,
  FILM_LEADER_SEC,
  leaderNumber,
  progress,
  WIPE_TIMING,
} from "./clock"
import { transitionMs } from "./Stage"

describe("coverAmount", () => {
  const t = CURTAIN_TIMING
  it("is open before and after, and closed during the hold", () => {
    expect(coverAmount(-10, t)).toBe(0)
    expect(coverAmount(t.closeMs + 1, t)).toBe(1)
    expect(coverAmount(coverTotalMs(t), t)).toBe(0)
  })
  it("closes and opens smoothly", () => {
    const mid = coverAmount(t.closeMs / 2, t)
    expect(mid).toBeGreaterThan(0.3)
    expect(mid).toBeLessThan(0.7)
  })
  it("swaps the screen once fully closed", () => {
    expect(coverSwapped(t.closeMs - 1, t)).toBe(false)
    expect(coverSwapped(t.closeMs, t)).toBe(true)
  })
})

describe("timings match the engine's lead-ins (LEAD_IN_MS)", () => {
  it("covers last exactly their lead-in", () => {
    expect(coverTotalMs(CURTAIN_TIMING)).toBe(LEAD_IN_MS.curtains)
    expect(coverTotalMs(WIPE_TIMING)).toBe(LEAD_IN_MS.wipe)
    expect(transitionMs("curtains")).toBe(LEAD_IN_MS.curtains)
    expect(transitionMs("swap")).toBe(LEAD_IN_MS.swap)
  })
  it("curtains then the film leader end on the scene's first frame", () => {
    expect(countdownLeadInMs(CURTAIN_TIMING, FILM_LEADER_SEC)).toBe(LEAD_IN_MS.curtains + LEAD_IN_MS.filmLeader)
  })
})

describe("leaderNumber", () => {
  it("counts 3, 2, 1 down to the start", () => {
    expect(leaderNumber(0, 5000, 3)).toBeNull()
    expect(leaderNumber(2000, 5000, 3)).toBe(3)
    expect(leaderNumber(3001, 5000, 3)).toBe(2)
    expect(leaderNumber(4999, 5000, 3)).toBe(1)
    expect(leaderNumber(5000, 5000, 3)).toBeNull()
  })
})

describe("progress", () => {
  it("clamps to 0..1", () => {
    expect(progress(5, 10, 20)).toBe(0)
    expect(progress(15, 10, 20)).toBe(0.5)
    expect(progress(25, 10, 20)).toBe(1)
    expect(progress(10, 10, 10)).toBe(1)
  })
})

describe("crossedMarks", () => {
  it("reports marks passed in a normal frame step", () => {
    expect(crossedMarks(990, 1006, [1000, 2000])).toEqual([0])
    expect(crossedMarks(1000, 1016, [1000])).toEqual([])
  })

  it("counts a mark landing exactly on now", () => {
    expect(crossedMarks(984, 1000, [1000])).toEqual([0])
  })

  it("reports nothing for a jump, as when a hidden tab catches up", () => {
    expect(crossedMarks(0, 5000, [1000, 2000, 3000])).toEqual([])
    expect(crossedMarks(0, MAX_CROSSING_STEP_MS + 1, [100])).toEqual([])
  })

  it("still reports a step right at the limit", () => {
    expect(crossedMarks(0, MAX_CROSSING_STEP_MS, [100, 200])).toEqual([0, 1])
  })
})
