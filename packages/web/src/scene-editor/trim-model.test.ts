import { describe, expect, it } from "vitest"
import type { SceneClip } from "@dubbltake/shared"
import {
  clampTrim,
  describeTrimEffect,
  initialTrim,
  isWholeVideo,
  MIN_TRIM_MS,
  shiftTrim,
  trimLines,
  trimProblem,
  trimThumbnailMs,
} from "./trim-model"

const clip = (id: string, startMs: number, endMs: number): SceneClip => ({ id, roleId: "r1", startMs, endMs, line: id })

describe("initialTrim", () => {
  it("keeps the whole video, or the first part a scene may hold", () => {
    expect(initialTrim(42_000)).toEqual({ startMs: 0, endMs: 42_000 })
    expect(initialTrim(900_000, 600_000)).toEqual({ startMs: 0, endMs: 600_000 })
  })
})

describe("trimProblem", () => {
  it("accepts a trim inside the video, from the shortest to the longest", () => {
    expect(trimProblem({ startMs: 1000, endMs: 1000 + MIN_TRIM_MS }, 60_000)).toBeNull()
    expect(trimProblem({ startMs: 0, endMs: 600_000 }, 900_000, 600_000)).toBeNull()
  })

  it("refuses a trim too short, too long, reversed or outside the video", () => {
    expect(trimProblem({ startMs: 1000, endMs: 1000 + MIN_TRIM_MS - 1 }, 60_000)).toMatch(/at least 3 seconds/)
    expect(trimProblem({ startMs: 0, endMs: 600_001 }, 900_000, 600_000)).toMatch(/up to/)
    expect(trimProblem({ startMs: 5000, endMs: 1000 }, 60_000)).not.toBeNull()
    expect(trimProblem({ startMs: 50_000, endMs: 61_000 }, 60_000)).not.toBeNull()
    expect(trimProblem({ startMs: Number.NaN, endMs: 5000 }, 60_000)).not.toBeNull()
  })
})

describe("clampTrim", () => {
  it("keeps a trim inside the video", () => {
    expect(clampTrim({ startMs: -500, endMs: 99_000 }, 60_000)).toEqual({ startMs: 0, endMs: 60_000 })
  })

  it("pushes the other edge along when the edges get closer than the shortest trim", () => {
    expect(clampTrim({ startMs: 10_000, endMs: 10_500 }, 60_000, "end")).toEqual({ startMs: 10_500 - MIN_TRIM_MS, endMs: 10_500 })
    expect(clampTrim({ startMs: 9_900, endMs: 10_000 }, 60_000, "start")).toEqual({ startMs: 9_900, endMs: 9_900 + MIN_TRIM_MS })
    // Dragged past the other edge, the whole part still moves, in the drag's direction.
    expect(clampTrim({ startMs: 20_000, endMs: 10_000 }, 60_000, "start")).toEqual({ startMs: 20_000, endMs: 20_000 + MIN_TRIM_MS })
    expect(clampTrim({ startMs: 20_000, endMs: 10_000 }, 60_000, "end")).toEqual({ startMs: 10_000 - MIN_TRIM_MS, endMs: 10_000 })
  })

  it("lets the dragged edge give way at an end of the video", () => {
    expect(clampTrim({ startMs: 59_500, endMs: 60_000 }, 60_000, "start")).toEqual({ startMs: 60_000 - MIN_TRIM_MS, endMs: 60_000 })
    expect(clampTrim({ startMs: 0, endMs: 300 }, 60_000, "end")).toEqual({ startMs: 0, endMs: MIN_TRIM_MS })
  })

  it("never lets a trim run longer than a scene may be", () => {
    expect(clampTrim({ startMs: 0, endMs: 800_000 }, 900_000, "end", 600_000)).toEqual({ startMs: 200_000, endMs: 800_000 })
    expect(clampTrim({ startMs: 100_000, endMs: 800_000 }, 900_000, "start", 600_000)).toEqual({ startMs: 100_000, endMs: 700_000 })
  })

  it("moves a trim at its longest whole when an edge is dragged on, and stops at the ends of the video", () => {
    expect(clampTrim({ startMs: 100_000, endMs: 750_000 }, 900_000, "end", 600_000)).toEqual({ startMs: 150_000, endMs: 750_000 })
    expect(clampTrim({ startMs: 50_000, endMs: 700_000 }, 900_000, "start", 600_000)).toEqual({ startMs: 50_000, endMs: 650_000 })
    expect(clampTrim({ startMs: 300_000, endMs: 950_000 }, 900_000, "end", 600_000)).toEqual({ startMs: 300_000, endMs: 900_000 })
    expect(clampTrim({ startMs: -50_000, endMs: 600_000 }, 900_000, "start", 600_000)).toEqual({ startMs: 0, endMs: 600_000 })
  })

  it("keeps the shortest trim at 3 seconds", () => {
    expect(MIN_TRIM_MS).toBe(3000)
  })

  it("allows a video shorter than the shortest trim to be kept whole", () => {
    expect(clampTrim({ startMs: 0, endMs: 1500 }, 1500)).toEqual({ startMs: 0, endMs: 1500 })
  })
})

describe("shiftTrim", () => {
  it("moves the kept part as a whole, stopping at the video's ends", () => {
    expect(shiftTrim({ startMs: 10_000, endMs: 30_000 }, 5_000, 60_000)).toEqual({ startMs: 15_000, endMs: 35_000 })
    expect(shiftTrim({ startMs: 10_000, endMs: 30_000 }, -50_000, 60_000)).toEqual({ startMs: 0, endMs: 20_000 })
    expect(shiftTrim({ startMs: 10_000, endMs: 30_000 }, 50_000, 60_000)).toEqual({ startMs: 40_000, endMs: 60_000 })
  })
})

describe("isWholeVideo", () => {
  it("is true only when both edges are at the video's ends", () => {
    expect(isWholeVideo({ startMs: 0, endMs: 60_000 }, 60_000)).toBe(true)
    expect(isWholeVideo({ startMs: 20, endMs: 59_980 }, 60_000)).toBe(true)
    expect(isWholeVideo({ startMs: 1000, endMs: 60_000 }, 60_000)).toBe(false)
    expect(isWholeVideo({ startMs: 0, endMs: 50_000 }, 60_000)).toBe(false)
  })
})

describe("trimLines", () => {
  const range = { startMs: 10_000, endMs: 30_000 }

  it("moves kept lines to the new start", () => {
    const { clips, dropped, shortened } = trimLines([clip("a", 12_000, 14_000)], range)
    expect(clips).toEqual([clip("a", 2_000, 4_000)])
    expect([dropped, shortened]).toEqual([0, 0])
  })

  it("shortens lines crossing an edge and drops those outside", () => {
    const result = trimLines([clip("before", 2_000, 5_000), clip("in", 9_000, 11_000), clip("out", 29_000, 33_000), clip("after", 31_000, 32_000)], range)
    expect(result.clips).toEqual([clip("in", 0, 1_000), clip("out", 19_000, 20_000)])
    expect(result.dropped).toBe(2)
    expect(result.shortened).toBe(2)
  })

  it("drops a line left too short to dub", () => {
    expect(trimLines([clip("sliver", 9_000, 10_100)], range).clips).toEqual([])
  })
})

describe("trimThumbnailMs", () => {
  it("keeps the same frame when it's inside the trim, else uses the default", () => {
    expect(trimThumbnailMs(15_000, { startMs: 10_000, endMs: 30_000 })).toBe(5_000)
    expect(trimThumbnailMs(1_000, { startMs: 10_000, endMs: 30_000 })).toBe(1_000)
    expect(trimThumbnailMs(5_000, { startMs: 10_000, endMs: 11_500 })).toBe(750)
  })
})

describe("describeTrimEffect", () => {
  it("says what happens to the lines, or nothing", () => {
    expect(describeTrimEffect({ dropped: 0, shortened: 0 })).toBe("")
    expect(describeTrimEffect({ dropped: 1, shortened: 2 })).toBe("1 line outside it will be removed, and 2 lines crossing an edge will be shortened.")
  })
})
