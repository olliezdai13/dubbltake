import { describe, expect, it } from "vitest"
import type { SceneClip } from "@dubbltake/shared"
import {
  canFineTune,
  clampTrim,
  describeTrimEffect,
  EDGE_PAN_MS_PER_S,
  EDGE_ZONE_PX,
  FINE_WINDOW_MS,
  fineView,
  initialTrim,
  isWholeVideo,
  edgePanMs,
  MIN_TRIM_MS,
  panView,
  shiftTrim,
  formatRulerTime,
  RULER_LABEL_GAP_PX,
  rulerTicks,
  trimLines,
  trimThumbnailMs,
  viewFraction,
  viewMsAt,
} from "./trim-model"

const clip = (id: string, startMs: number, endMs: number): SceneClip => ({ id, roleId: "r1", startMs, endMs, line: id })

describe("initialTrim", () => {
  it("keeps the whole video, or the first part a scene may hold", () => {
    expect(initialTrim(42_000)).toEqual({ startMs: 0, endMs: 42_000 })
    expect(initialTrim(900_000, 600_000)).toEqual({ startMs: 0, endMs: 600_000 })
  })
})

describe("clampTrim", () => {
  it("keeps a trim inside the video", () => {
    expect(clampTrim({ startMs: -500, endMs: 99_000 }, 60_000)).toEqual({ startMs: 0, endMs: 60_000 })
  })

  it("never lets the edges get closer than the shortest trim, moving the edge being dragged", () => {
    expect(clampTrim({ startMs: 10_000, endMs: 10_500 }, 60_000, "end")).toEqual({ startMs: 10_000, endMs: 10_000 + MIN_TRIM_MS })
    expect(clampTrim({ startMs: 9_900, endMs: 10_000 }, 60_000, "start")).toEqual({ startMs: 10_000 - MIN_TRIM_MS, endMs: 10_000 })
    expect(clampTrim({ startMs: 59_500, endMs: 59_600 }, 60_000, "end")).toEqual({ startMs: 60_000 - MIN_TRIM_MS, endMs: 60_000 })
    expect(clampTrim({ startMs: 0, endMs: 300 }, 60_000, "start")).toEqual({ startMs: 0, endMs: MIN_TRIM_MS })
  })

  it("never lets a trim run longer than a scene may be", () => {
    expect(clampTrim({ startMs: 0, endMs: 800_000 }, 900_000, "end", 600_000)).toEqual({ startMs: 0, endMs: 600_000 })
    expect(clampTrim({ startMs: 100_000, endMs: 800_000 }, 900_000, "start", 600_000)).toEqual({ startMs: 200_000, endMs: 800_000 })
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

describe("fine-tuning", () => {
  it("only zooms on videos long enough to need it", () => {
    expect(canFineTune(30_000)).toBe(false)
    expect(canFineTune(120_000)).toBe(true)
  })

  it("zooms to a fixed window, keeping the handle at the same spot on the bar", () => {
    const duration = 600_000
    for (const at of [0, 90_000, 300_000, 599_000, duration]) {
      const view = fineView(at, duration)
      expect(view.toMs - view.fromMs).toBe(FINE_WINDOW_MS)
      expect(view.fromMs).toBeGreaterThanOrEqual(0)
      expect(view.toMs).toBeLessThanOrEqual(duration)
      expect(viewFraction(at, view)).toBeCloseTo(at / duration, 9)
    }
  })

  it("reads pointer positions in the zoomed window", () => {
    const view = { fromMs: 60_000, toMs: 80_000 }
    expect(viewMsAt(0, 800, view)).toBe(60_000)
    expect(viewMsAt(400, 800, view)).toBe(70_000)
    expect(viewMsAt(-50, 800, view)).toBe(60_000)
    expect(viewMsAt(900, 800, view)).toBe(80_000)
  })

  it("scrolls only with the pointer near or past an end, faster further out, up to a cap", () => {
    expect(edgePanMs(400, 800, 1000)).toBe(0)
    expect(edgePanMs(EDGE_ZONE_PX, 800, 1000)).toBe(0)
    expect(edgePanMs(0, 800, 1000)).toBe(-EDGE_PAN_MS_PER_S)
    expect(edgePanMs(800, 800, 1000)).toBe(EDGE_PAN_MS_PER_S)
    expect(edgePanMs(800 + EDGE_ZONE_PX, 800, 1000)).toBe(2 * EDGE_PAN_MS_PER_S)
    expect(edgePanMs(10_000, 800, 1000)).toBe(3 * EDGE_PAN_MS_PER_S)
    expect(edgePanMs(0, 800, 500)).toBe(-EDGE_PAN_MS_PER_S / 2)
  })

  it("never scrolls the window off the video", () => {
    expect(panView({ fromMs: 5_000, toMs: 25_000 }, -10_000, 600_000)).toEqual({ fromMs: 0, toMs: 20_000 })
    expect(panView({ fromMs: 575_000, toMs: 595_000 }, 10_000, 600_000)).toEqual({ fromMs: 580_000, toMs: 600_000 })
  })

})

describe("the ruler", () => {
  it("labels the whole of a long video coarsely", () => {
    const { stepMs, ticks } = rulerTicks({ fromMs: 0, toMs: 600_000 }, 800)
    expect(stepMs).toBe(60_000)
    expect(ticks.filter((t) => t.major).map((t) => t.ms)).toEqual([0, 60_000, 120_000, 180_000, 240_000, 300_000, 360_000, 420_000, 480_000, 540_000, 600_000])
  })

  it("gets finer when zoomed, with small ticks between the labelled ones", () => {
    const { stepMs, ticks } = rulerTicks({ fromMs: 61_300, toMs: 81_300 }, 800)
    expect(stepMs).toBe(2_000)
    expect(ticks[0]).toEqual({ ms: 61_500, major: false })
    expect(ticks.filter((t) => t.major)[0].ms).toBe(62_000)
    expect(ticks.length).toBe(40)
  })

  it("never puts labels closer than the gap", () => {
    for (const width of [300, 640, 1200]) {
      for (const span of [20_000, 95_000, 600_000, 3_000_000]) {
        const { stepMs } = rulerTicks({ fromMs: 0, toMs: span }, width)
        expect((stepMs / span) * width).toBeGreaterThanOrEqual(RULER_LABEL_GAP_PX)
      }
    }
  })

  it("labels as precisely as the spacing needs", () => {
    expect(formatRulerTime(62_000, 2_000)).toBe("1:02")
    expect(formatRulerTime(62_500, 500)).toBe("1:02.5")
    expect(formatRulerTime(3_725_000, 300_000)).toBe("1:02:05")
  })
})
