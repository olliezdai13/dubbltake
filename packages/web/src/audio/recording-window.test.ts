import { describe, expect, it } from "vitest"
import { DEFAULT_RECORDING_WINDOW, peakDb, planTake, takeFrames, type RecordingWindow } from "./recording-window"

const window: RecordingWindow = { leadInSec: 1.5, keepBeforeSec: 0.5, tailSec: 0.5, cueVoice: false }

describe("planTake", () => {
  it("plays the lead-in through the tail, keeping the end of the lead-in", () => {
    const plan = planTake({ startMs: 10_000, endMs: 12_000 }, 60, window)
    expect(plan.range).toEqual({ start: 8.5, end: 12.5 })
    expect(plan.silentSec).toBe(0)
    expect(plan.clipStart).toBe(10)
    expect(plan.takeStart).toBe(9.5)
    expect(plan.cue).toBeNull()
  })

  it("makes up a lead-in cut short by the start of the scene with a silent countdown", () => {
    const plan = planTake({ startMs: 500, endMs: 2_000 }, 60, window)
    expect(plan.range.start).toBe(0)
    expect(plan.silentSec).toBeCloseTo(1)
    expect(plan.takeStart).toBe(0)
  })

  it("stops the tail at the end of the scene", () => {
    expect(planTake({ startMs: 58_000, endMs: 59_800 }, 60, window).range.end).toBe(60)
  })

  it("plays the cue line over the lead-in only when asked", () => {
    expect(planTake({ startMs: 10_000, endMs: 12_000 }, 60, { ...window, cueVoice: true }).cue).toEqual({ start: 8.5, end: 10 })
    expect(planTake({ startMs: 0, endMs: 2_000 }, 60, { ...window, cueVoice: true }).cue).toBeNull()
  })

  it("has sensible defaults", () => {
    expect(DEFAULT_RECORDING_WINDOW.leadInSec).toBeGreaterThanOrEqual(DEFAULT_RECORDING_WINDOW.keepBeforeSec)
  })
})

describe("takeFrames", () => {
  const plan = planTake({ startMs: 10_000, endMs: 12_000 }, 60, window)

  it("offsets the take by its place in the lead-in and the latency", () => {
    // Playback starts at context time 100 s; takeStart is 1 s into it; 50 ms latency.
    expect(takeFrames(plan, 100, 0.05, 1000)).toEqual({ fromFrame: 101_050, frameCount: 3000 })
  })

  it("ends early when the recording was cut short", () => {
    expect(takeFrames(plan, 100, 0, 1000, 11).frameCount).toBe(1500)
  })

  it("never runs past the tail", () => {
    expect(takeFrames(plan, 100, 0, 1000, 99).frameCount).toBe(3000)
  })

  it("is empty when cut short before the kept part of the lead-in", () => {
    expect(takeFrames(plan, 100, 0, 1000, 9).frameCount).toBeLessThanOrEqual(0)
  })
})

describe("peakDb", () => {
  it("measures the loudest sample", () => {
    expect(peakDb(new Float32Array([0.1, -0.5, 0.25]))).toBeCloseTo(-6.02, 1)
  })

  it("stays finite for silence", () => {
    expect(peakDb(new Float32Array(4))).toBeCloseTo(-120)
  })
})
