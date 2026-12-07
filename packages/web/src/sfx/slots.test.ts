import { describe, expect, it } from "vitest"
import { slotGain } from "./slots"

describe("slotGain", () => {
  it("boosts the drumroll and the countdown", () => {
    expect(slotGain("drumroll")).toBeGreaterThan(1.5)
    expect(slotGain("countdown-tick")).toBeGreaterThan(1.5)
    expect(slotGain("projector-rattle")).toBeGreaterThan(1.5)
  })

  it("leaves other slots as recorded", () => {
    expect(slotGain("click")).toBe(1)
  })

  it("multiplies the caller's own scale", () => {
    expect(slotGain("click", 0.5)).toBe(0.5)
    expect(slotGain("projector-rattle", 0.5)).toBeCloseTo(0.9)
  })
})
