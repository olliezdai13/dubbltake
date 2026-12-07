import { describe, expect, it } from "vitest"
import { clickOffsets } from "./click-echo"
import { writeBeats } from "./sync-sounds"
import { calibrationOffsetMs, CLAP_BEATS, DEFAULT_SYNC_OFFSET_MS, loadSyncOffsetMs, saveSyncOffsetMs, CLAP_COUNT_IN, CLAP_MEASURED, CLAP_WINDOW, clapOffsetMs } from "./sync-offset"

describe("calibrationOffsetMs", () => {
  it("is how late the clicks typically land", () => {
    expect(calibrationOffsetMs([0.0301, 0.0298, 0.0305, 0.0299, 0.03])).toBe(30)
  })

  it("can be negative, for takes that land early", () => {
    expect(calibrationOffsetMs([-0.012, -0.011, -0.012])).toBe(-12)
  })

  it("puts up with a stray click or two", () => {
    expect(calibrationOffsetMs([0.057, null, 0.056, 0.2, 0.057])).toBe(57)
  })

  it("needs the first click heard, so a long delay isn't taken for a short one", () => {
    expect(calibrationOffsetMs([null, 0.01, 0.01, 0.01, 0.01])).toBeNull()
  })

  it("needs enough clicks heard", () => {
    expect(calibrationOffsetMs([0.03, null, null, 0.03, null])).toBeNull()
  })

  it("rejects clicks landing all over the place", () => {
    expect(calibrationOffsetMs([0.03, 0.09, 0.0, 0.15, 0.06])).toBeNull()
  })
})

describe("clapOffsetMs", () => {
  it("is the typical lateness of the claps, a stray one aside", () => {
    expect(clapOffsetMs([0.18, 0.2, 0.19, 0.17, 0.21, null, -0.15, 0.19])).toBe(190)
  })

  it("needs claps on most of the beats", () => {
    expect(clapOffsetMs([0.2, 0.2, 0.2, 0.2, null, null, null, null])).toBeNull()
  })

  it("throws out claps too scattered to trust", () => {
    expect(clapOffsetMs([0.0, 0.2, -0.1, 0.3, 0.1, -0.2, 0.25, 0.05])).toBeNull()
  })

  it("finds claps recorded a known delay after the beats, from a real-ish recording", () => {
    const rate = 48000
    const delay = 0.17
    // A quiet room, then a clap (a short burst of noise) on each beat after the count-in, a little off each time.
    let seed = 1
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1
    const take = new Float32Array(Math.ceil((CLAP_BEATS[CLAP_BEATS.length - 1] + 1) * rate)).map(() => 0.002 * random())
    const jitter = [0.01, -0.015, 0.02, 0, -0.01, 0.005, -0.02, 0.012]
    CLAP_MEASURED.forEach((beat, i) => {
      const from = Math.round((beat + delay + jitter[i]) * rate)
      for (let n = 0; n < 0.03 * rate; n++) take[from + n] += 0.6 * random() * Math.exp(-n / (0.008 * rate))
    })
    const late = clickOffsets(take, rate, 0, CLAP_MEASURED, CLAP_WINDOW)
    expect(Math.abs((clapOffsetMs(late) ?? 0) - delay * 1000)).toBeLessThan(10)
  })
})

describe("writeBeats", () => {
  it("writes a beat at each time, and has rung out before the next", () => {
    const rate = 8000
    const track = new Float32Array(rate * 8)
    writeBeats(track, rate, CLAP_BEATS, CLAP_COUNT_IN)
    for (const at of CLAP_BEATS) expect(Math.max(...track.subarray(Math.round(at * rate), Math.round((at + 0.01) * rate)).map(Math.abs))).toBeGreaterThan(0.1)
    // Each note has rung out well before the next.
    expect(Math.max(...track.subarray(Math.round(0.3 * rate), Math.round(0.5 * rate)).map(Math.abs))).toBeLessThan(0.02)
  })
})

describe("the saved offset", () => {
  it("is the typical one until measured, and again once forgotten", () => {
    expect(loadSyncOffsetMs()).toBe(DEFAULT_SYNC_OFFSET_MS)
    saveSyncOffsetMs(0)
    expect(loadSyncOffsetMs()).toBe(0)
    saveSyncOffsetMs(null)
    expect(loadSyncOffsetMs()).toBe(DEFAULT_SYNC_OFFSET_MS)
  })
})
