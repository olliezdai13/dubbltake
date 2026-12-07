import { describe, expect, it } from "vitest"
import { meterPosition, nextMeter } from "./level-meter"
import { TARGET_SPEECH_DB } from "./mic-check"

describe("meterPosition", () => {
  it("puts a normal speaking voice at the middle", () => {
    expect(meterPosition(TARGET_SPEECH_DB)).toBeCloseTo(0.5)
  })

  it("runs from empty to full scale", () => {
    expect(meterPosition(-Infinity)).toBe(0)
    expect(meterPosition(-80)).toBe(0)
    expect(meterPosition(0)).toBe(1)
    expect(meterPosition(6)).toBe(1)
  })
})

describe("nextMeter", () => {
  it("rises at once", () => {
    expect(nextMeter(0.1, 0.7, 0.016)).toBe(0.7)
  })

  it("falls back smoothly, never below the level", () => {
    const after = nextMeter(0.7, 0, 0.1)
    expect(after).toBeGreaterThan(0)
    expect(after).toBeLessThan(0.7)
    expect(nextMeter(0.7, 0.65, 0.1)).toBe(0.65)
  })
})
