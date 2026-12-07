import { describe, expect, it } from "vitest"
import { clickOffsets, median, writeClicks } from "./click-echo"

const RATE = 1000

/** Faint noise, as a mic hears a quiet room. */
function quietRoom(length: number): Float32Array {
  const samples = new Float32Array(length)
  for (let i = 0; i < length; i++) samples[i] = (((i * 7919) % 13) / 13 - 0.5) * 0.002
  return samples
}

describe("clickOffsets", () => {
  it("measures how late each click lands, on the scene's clock", () => {
    // The take starts at scene time 2; clicks at 2.5 and 3.5 land 40 ms and 60 ms late.
    const take = quietRoom(3000)
    writeClicks(take, RATE, [0.54, 1.56])
    const offsets = clickOffsets(take, RATE, 2, [2.5, 3.5])
    expect(offsets[0]).toBeCloseTo(0.04)
    expect(offsets[1]).toBeCloseTo(0.06)
  })

  it("measures early clicks too", () => {
    const take = quietRoom(2000)
    writeClicks(take, RATE, [0.47])
    expect(clickOffsets(take, RATE, 0, [0.5])[0]).toBeCloseTo(-0.03)
  })

  it("gives null for a click the mic didn't hear", () => {
    const take = quietRoom(3000)
    writeClicks(take, RATE, [0.5])
    expect(clickOffsets(take, RATE, 0, [0.5, 2])).toEqual([0, null])
  })

  it("gives null where the window is loud from its start", () => {
    const take = quietRoom(3000)
    for (let i = 300; i < 900; i++) take[i] = i % 2 ? -0.5 : 0.5
    expect(clickOffsets(take, RATE, 0, [0.5])).toEqual([null])
  })
})

describe("median", () => {
  it("is the middle value, or null for none", () => {
    expect(median([3, 1, 2])).toBe(2)
    expect(median([4, 1, 2, 3])).toBe(2.5)
    expect(median([])).toBeNull()
  })
})
