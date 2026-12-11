import { describe, expect, it } from "vitest"
import { formatRulerTime, RULER_LABEL_GAP_PX, rulerPin, rulerTicks } from "./ruler"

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

  it("pins labels near either end of the bar", () => {
    expect(rulerPin(5, 800, 20)).toBe("start")
    expect(rulerPin(400, 800, 20)).toBeNull()
    expect(rulerPin(790, 800, 20)).toBe("end")
  })
})
