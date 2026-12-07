import { describe, expect, it } from "vitest"
import { checkVoice, micHeard, noiseFloorDb, TARGET_SPEECH_DB } from "./mic-check"
import { VOICE_LEVEL_MAX } from "./voice-level"

const RATE = 1000

/** A sine at `amplitude` for `sec`, after `quietSec` of hiss at `hiss`. */
function speechLike(amplitude: number, sec: number, quietSec = 1, hiss = 0.001): Float32Array {
  const out = new Float32Array(Math.round((quietSec + sec) * RATE))
  for (let i = 0; i < out.length; i++) {
    const noise = (i % 2 ? 1 : -1) * hiss
    out[i] = i < quietSec * RATE ? noise : noise + amplitude * Math.sin((2 * Math.PI * 97 * i) / RATE)
  }
  return out
}

describe("micHeard", () => {
  it("is false for a mic sending silence", () => {
    expect(micHeard(new Float32Array(1000))).toBe(false)
  })

  it("is true for any hiss at all", () => {
    expect(micHeard(speechLike(0, 0, 1, 0.0005))).toBe(true)
  })
})

describe("checkVoice", () => {
  const noise = noiseFloorDb(speechLike(0, 0), RATE)

  it("finds no speech when nobody spoke", () => {
    expect(checkVoice(speechLike(0, 0, 3), RATE, noise).kind).toBe("no-speech")
  })

  it("finds no speech in a moment too short to be a count", () => {
    expect(checkVoice(speechLike(0.1, 0.2), RATE, noise).kind).toBe("no-speech")
  })

  it("turns a quiet voice up to the target", () => {
    // A sine's RMS is its amplitude over root 2: -30 dB here.
    const check = checkVoice(speechLike(0.0447, 1.5), RATE, noise)
    expect(check.kind).toBe("ok")
    if (check.kind !== "ok") return
    expect(check.speechDb).toBeCloseTo(-30, 0)
    expect(check.level).toBeCloseTo(10 ** ((TARGET_SPEECH_DB + 30) / 20), 1)
    expect(check.tooQuiet).toBe(false)
  })

  it("turns a loud voice down", () => {
    const check = checkVoice(speechLike(0.5, 1.5), RATE, noise)
    expect(check.kind === "ok" && check.level).toBeLessThan(1)
  })

  it("says when the mic is too quiet for the most the level gives", () => {
    const check = checkVoice(speechLike(0.003, 1.5, 1, 0.00001), RATE, noiseFloorDb(speechLike(0, 0, 1, 0.00001), RATE))
    expect(check.kind === "ok" && check.level).toBe(VOICE_LEVEL_MAX)
    expect(check.kind === "ok" && check.tooQuiet).toBe(true)
  })

  it("says when the mic clips", () => {
    const check = checkVoice(speechLike(0.99, 1.5), RATE, noise)
    expect(check.kind === "ok" && check.clipping).toBe(true)
  })
})
