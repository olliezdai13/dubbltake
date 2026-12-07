import { describe, expect, it } from "vitest"
import { applyVoiceLevel, clampVoiceLevel, softLimit, voiceLevelCurve, VOICE_LEVEL_MAX, VOICE_LEVEL_MIN } from "./voice-level"

describe("softLimit", () => {
  it("leaves ordinary levels alone", () => {
    expect(softLimit(0.5)).toBe(0.5)
    expect(softLimit(-0.8)).toBe(-0.8)
  })

  it("never goes past full scale, and keeps the sign", () => {
    for (const x of [0.9, 1, 2, 5]) {
      expect(softLimit(x)).toBeLessThanOrEqual(1)
      expect(softLimit(x)).toBeGreaterThan(0.8)
      expect(softLimit(-x)).toBe(-softLimit(x))
    }
  })

  it("keeps louder louder", () => {
    expect(softLimit(1.5)).toBeGreaterThan(softLimit(1))
  })
})

describe("applyVoiceLevel", () => {
  it("does nothing at level 1", () => {
    const samples = new Float32Array([0.1, -0.95, 1])
    applyVoiceLevel(samples, 1)
    expect(Array.from(samples)).toEqual(Array.from(new Float32Array([0.1, -0.95, 1])))
  })

  it("scales quiet audio, and limits the peaks", () => {
    const samples = new Float32Array([0.1, -0.4])
    applyVoiceLevel(samples, 3)
    expect(samples[0]).toBeCloseTo(0.3)
    expect(samples[1]).toBeGreaterThan(-1)
    expect(samples[1]).toBeLessThan(-0.8)
  })

  it("clamps the level to its range", () => {
    expect(clampVoiceLevel(10)).toBe(VOICE_LEVEL_MAX)
    expect(clampVoiceLevel(0)).toBe(VOICE_LEVEL_MIN)
    expect(clampVoiceLevel(Number.NaN)).toBe(1)
  })
})

describe("voiceLevelCurve", () => {
  it("matches applyVoiceLevel, so the preview sounds like the take", () => {
    const curve = voiceLevelCurve(2, 5)
    const expected = new Float32Array([-1, -0.5, 0, 0.5, 1])
    applyVoiceLevel(expected, 2)
    curve.forEach((y, i) => expect(y).toBeCloseTo(expected[i]))
  })
})
