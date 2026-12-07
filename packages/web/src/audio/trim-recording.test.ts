import { describe, expect, it } from "vitest"
import { applyEdgeFades, trimRecording } from "./trim-recording"

const chunk = (startFrame: number, ...values: number[]) => ({ startFrame, samples: new Float32Array(values) })

describe("trimRecording", () => {
  it("joins the frames in range across chunks", () => {
    const out = trimRecording([chunk(10, 1, 2, 3), chunk(13, 4, 5, 6)], 11, 4)
    expect(Array.from(out)).toEqual([2, 3, 4, 5])
  })

  it("leaves uncovered frames silent", () => {
    const out = trimRecording([chunk(10, 1, 2), chunk(14, 5)], 9, 7)
    expect(Array.from(out)).toEqual([0, 1, 2, 0, 0, 5, 0])
  })

  it("ignores chunks outside the range", () => {
    const out = trimRecording([chunk(0, 9, 9), chunk(100, 9)], 10, 2)
    expect(Array.from(out)).toEqual([0, 0])
  })
})

describe("applyEdgeFades", () => {
  it("ramps both ends and leaves the middle alone", () => {
    const samples = new Float32Array([1, 1, 1, 1, 1, 1])
    applyEdgeFades(samples, 2)
    expect(Array.from(samples)).toEqual([0, 0.5, 1, 1, 0.5, 0])
  })

  it("never fades more than half the take from each end", () => {
    const samples = new Float32Array([1, 1, 1])
    applyEdgeFades(samples, 10)
    expect(Array.from(samples)).toEqual([0, 1, 0])
  })
})
