import { describe, expect, it } from "vitest"
import { detectSpeech, mixToMono } from "./detect-speech"

const RATE = 1000

/** Builds a signal from [seconds, amplitude] segments (a square wave, so RMS = amplitude). */
function signal(...segments: [number, number][]): Float32Array {
  const total = segments.reduce((n, [sec]) => n + Math.round(sec * RATE), 0)
  const out = new Float32Array(total)
  let i = 0
  for (const [sec, amp] of segments) {
    for (let n = 0; n < Math.round(sec * RATE); n++) out[i++] = n % 2 ? amp : -amp
  }
  return out
}

const noPadding = { paddingSec: 0 }

describe("detectSpeech", () => {
  it("finds separate lines split by long silences", () => {
    const lines = detectSpeech(signal([1, 0], [1, 0.5], [2, 0], [0.5, 0.5], [1, 0]), RATE, noPadding)
    expect(lines).toEqual([
      { start: 1, end: 2 },
      { start: 4, end: 4.5 },
    ])
  })

  it("merges lines split by a short pause", () => {
    const lines = detectSpeech(signal([1, 0.5], [0.3, 0], [1, 0.5]), RATE, noPadding)
    expect(lines).toEqual([{ start: 0, end: 2.3 }])
  })

  it("ignores quiet bleed below the threshold", () => {
    const lines = detectSpeech(signal([1, 0.5], [2, 0.005], [1, 0.5]), RATE, noPadding)
    expect(lines).toHaveLength(2)
  })

  it("drops blips shorter than the minimum", () => {
    const lines = detectSpeech(signal([1, 0], [0.1, 0.5], [1, 0], [1, 0.5]), RATE, noPadding)
    expect(lines).toEqual([{ start: 2.1, end: 3.1 }])
  })

  it("pads lines, clamps to the signal, and merges overlaps", () => {
    const lines = detectSpeech(signal([1, 0.5], [0.7, 0], [1, 0.5]), RATE, { paddingSec: 0.5 })
    expect(lines).toEqual([{ start: 0, end: 2.7 }])
  })

  it("returns nothing for silence or an empty signal", () => {
    expect(detectSpeech(signal([2, 0]), RATE)).toEqual([])
    expect(detectSpeech(new Float32Array(0), RATE)).toEqual([])
  })
})

describe("mixToMono", () => {
  it("averages channels", () => {
    expect(Array.from(mixToMono([new Float32Array([1, 0]), new Float32Array([0, 1])]))).toEqual([0.5, 0.5])
  })
})
