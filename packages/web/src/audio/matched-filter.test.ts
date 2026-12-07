import { describe, expect, it } from "vitest"
import { clickOffsets } from "./click-echo"
import { fft } from "./fft"
import { matchEnvelope, matchOffsets } from "./matched-filter"
import { CALIBRATION_CLICKS, CALIBRATION_WINDOW, calibrationOffsetMs } from "./sync-offset"
import { chimeTemplates, writeChimes } from "./sync-sounds"

const RATE = 48000
/** Where the first chime plays, in seconds into the recording. */
const LEAD = 0.2
const EXPECTED = CALIBRATION_CLICKS.map((at) => LEAD + at)

/** Repeatable noise, from -1 to 1. */
function noise(seed: number): () => number {
  let state = seed
  return () => ((state = (state * 16807) % 2147483647) / 2147483647) * 2 - 1
}

interface Room {
  /** How late the chimes arrive, in seconds. */
  delay: number
  /** How loud they arrive, against how they were played. */
  level?: number
  /** A small speaker: a gentle low-pass. */
  dull?: boolean
  /** An echo off a wall, this many seconds after. */
  echoSec?: number
  hiss?: number
  /** Someone talking (a low, buzzy voice) through each chime's window. */
  talking?: boolean
  /** Leave the chimes out: only the room. */
  silent?: boolean
}

/** What the mic hears when the five chimes play into `room`. */
function hearBack(room: Room): Float32Array {
  const played = new Float32Array(RATE * 2)
  if (!room.silent) writeChimes(played, RATE, EXPECTED)
  const heard = new Float32Array(played.length)
  const shift = room.delay * RATE
  let smooth = 0
  for (let i = 0; i < heard.length; i++) {
    // A delay that needn't be a whole number of samples.
    const at = i - shift
    const whole = Math.floor(at)
    const part = at - whole
    const x = whole >= 0 && whole + 1 < played.length ? played[whole] * (1 - part) + played[whole + 1] * part : 0
    smooth = room.dull ? smooth + 0.5 * (x - smooth) : x
    heard[i] = (room.level ?? 0.3) * smooth
  }
  if (room.echoSec) {
    const echo = Math.round(room.echoSec * RATE)
    for (let i = heard.length - 1; i >= echo; i--) heard[i] += 0.35 * heard[i - echo]
  }
  if (room.talking) {
    const buzz = noise(7)
    for (const at of EXPECTED) {
      // From just before where the chime should land until well after: a loud voice at about 140 Hz with its harmonics.
      for (let i = Math.round((at - 0.03) * RATE); i < Math.round((at + 0.2) * RATE); i++) {
        const t = i / RATE
        let voice = 0
        for (let h = 1; h <= 6; h++) voice += Math.sin(2 * Math.PI * 140 * h * t) / h
        heard[i] += 0.12 * voice + 0.01 * buzz()
      }
    }
  }
  const hiss = noise(1)
  for (let i = 0; i < heard.length; i++) heard[i] += (room.hiss ?? 0.002) * hiss()
  return heard
}

const templates = chimeTemplates(RATE, EXPECTED.length)
const matched = (heard: Float32Array) => matchOffsets(heard, RATE, 0, EXPECTED, templates, CALIBRATION_WINDOW)
const byLoudness = (heard: Float32Array) => clickOffsets(heard, RATE, 0, EXPECTED, CALIBRATION_WINDOW)

describe("fft", () => {
  it("matches a plain Fourier transform, and the inverse gives the input back", () => {
    const random = noise(3)
    const n = 16
    const input = Array.from({ length: n }, () => [random(), random()] as const)
    const re = Float64Array.from(input, ([r]) => r)
    const im = Float64Array.from(input, ([, i]) => i)
    fft(re, im)
    for (let k = 0; k < n; k++) {
      let sumRe = 0
      let sumIm = 0
      input.forEach(([r, i], t) => {
        const angle = (-2 * Math.PI * k * t) / n
        sumRe += r * Math.cos(angle) - i * Math.sin(angle)
        sumIm += r * Math.sin(angle) + i * Math.cos(angle)
      })
      expect(re[k]).toBeCloseTo(sumRe, 9)
      expect(im[k]).toBeCloseTo(sumIm, 9)
    }
    fft(re, im, true)
    input.forEach(([r, i], t) => {
      expect(re[t]).toBeCloseTo(r, 9)
      expect(im[t]).toBeCloseTo(i, 9)
    })
  })
})

describe("matchEnvelope", () => {
  it("is the envelope of sliding the template along, position by position", () => {
    const random = noise(5)
    const recording = Float32Array.from({ length: 300 }, () => random())
    const template = { inPhase: Float32Array.from({ length: 20 }, () => random()), quadrature: Float32Array.from({ length: 20 }, () => random()) }
    const envelope = matchEnvelope(recording, template, 40, 250)
    expect(envelope.length).toBe(210)
    envelope.forEach((value, k) => {
      let i = 0
      let q = 0
      for (let n = 0; n < 20; n++) {
        i += template.inPhase[n] * recording[40 + k + n]
        q += template.quadrature[n] * recording[40 + k + n]
      }
      expect(value).toBeCloseTo(Math.hypot(i, q), 4)
    })
  })
})

describe("matchOffsets", () => {
  it("times each chime to a fraction of a sample", () => {
    for (const delay of [0.0123, 0.03716, 0.1104]) {
      for (const late of matched(hearBack({ delay }))) expect(Math.abs((late ?? 1) - delay)).toBeLessThan(0.00005)
    }
  })

  it("times them through a dull speaker in an echoey room", () => {
    const delay = 0.037
    const ms = calibrationOffsetMs(matched(hearBack({ delay, dull: true, echoSec: 0.011 })))
    expect(Math.abs((ms ?? 0) - delay * 1000)).toBeLessThanOrEqual(1)
  })

  it("finds chimes too quiet for a loudness threshold", () => {
    const heard = hearBack({ delay: 0.05, level: 0.004, hiss: 0.003 })
    expect(byLoudness(heard).every((late) => late === null || Math.abs(late - 0.05) > 0.001)).toBe(true)
    expect(calibrationOffsetMs(matched(heard))).toBe(50)
  })

  it("isn't fooled by someone talking over them", () => {
    const heard = hearBack({ delay: 0.05, talking: true })
    // A loudness threshold catches the voice instead, early.
    expect(calibrationOffsetMs(byLoudness(heard))).not.toBe(50)
    expect(calibrationOffsetMs(matched(heard))).toBe(50)
  })

  it("finds nothing where no chime played", () => {
    expect(matched(hearBack({ delay: 0.05, silent: true, talking: true }))).toEqual([null, null, null, null, null])
  })
})
