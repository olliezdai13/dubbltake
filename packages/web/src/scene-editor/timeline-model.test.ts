import { describe, expect, it } from "vitest"
import type { SceneClip } from "@dubbltake/shared"
import {
  dragRange,
  formatMinSec,
  formatTime,
  fractionAt,
  hitInterval,
  layoutRows,
  MIN_INTERVAL_MS,
  moveEdge,
  msAt,
  parseTime,
  stepThumbnailMs,
  zoomWindow,
} from "./timeline-model"

const clip = (id: string, startMs: number, endMs: number): SceneClip => ({ id, roleId: "r", startMs, endMs, line: "" })

describe("msAt and fractionAt", () => {
  it("maps pixels to scene time and back, inside the scene", () => {
    expect(msAt(50, 200, 10_000)).toBe(2500)
    expect(msAt(-10, 200, 10_000)).toBe(0)
    expect(msAt(300, 200, 10_000)).toBe(10_000)
    expect(msAt(10, 0, 10_000)).toBe(0)
    expect(fractionAt(2500, 10_000)).toBe(0.25)
    expect(fractionAt(20_000, 10_000)).toBe(1)
  })
})

describe("dragRange", () => {
  it("works dragging either way", () => {
    expect(dragRange(1000, 3000, 10_000)).toEqual({ startMs: 1000, endMs: 3000 })
    expect(dragRange(3000, 1000, 10_000)).toEqual({ startMs: 1000, endMs: 3000 })
  })
  it("never makes an interval shorter than the minimum, even at the end", () => {
    expect(dragRange(1000, 1020, 10_000)).toEqual({ startMs: 1000, endMs: 1000 + MIN_INTERVAL_MS })
    expect(dragRange(9990, 10_000, 10_000)).toEqual({ startMs: 10_000 - MIN_INTERVAL_MS, endMs: 10_000 })
  })
})

describe("moveEdge", () => {
  it("moves one edge and keeps the minimum length", () => {
    const c = clip("a", 1000, 2000)
    expect(moveEdge(c, "start", 500, 10_000)).toMatchObject({ startMs: 500, endMs: 2000 })
    expect(moveEdge(c, "start", 1990, 10_000)).toMatchObject({ startMs: 2000 - MIN_INTERVAL_MS })
    expect(moveEdge(c, "end", 1010, 10_000)).toMatchObject({ endMs: 1000 + MIN_INTERVAL_MS })
    expect(moveEdge(c, "end", 99_999, 10_000)).toMatchObject({ endMs: 10_000 })
  })
})

describe("layoutRows and hitInterval", () => {
  const clips = [clip("a", 0, 3000), clip("b", 1000, 2000), clip("c", 3000, 4000), clip("d", 2500, 5000)]
  const { rows, count } = layoutRows(clips)

  it("stacks overlapping intervals into rows", () => {
    expect(rows.get("a")).toBe(0)
    expect(rows.get("b")).toBe(1)
    expect(rows.get("d")).toBe(1)
    expect(rows.get("c")).toBe(0)
    expect(count).toBe(2)
    expect(layoutRows([]).count).toBe(1)
  })

  it("hits the interval on the pressed row, or the shortest one", () => {
    expect(hitInterval(1500, clips, rows, 0, new Set())?.id).toBe("a")
    expect(hitInterval(1500, clips, rows, 1, new Set())?.id).toBe("b")
    expect(hitInterval(1500, clips, rows, null, new Set())?.id).toBe("b")
  })

  it("skips locked intervals, so a press inside one hits nothing", () => {
    expect(hitInterval(1500, clips, rows, 0, new Set(["a"]))).toBeNull()
  })
})

describe("formatMinSec", () => {
  it("shows minutes and seconds, rounded to the second, and hours from an hour", () => {
    expect(formatMinSec(0)).toBe("0:00")
    expect(formatMinSec(83_400)).toBe("1:23")
    expect(formatMinSec(83_600)).toBe("1:24")
    expect(formatMinSec(4_699_050)).toBe("1:18:19")
  })
})

describe("formatTime and parseTime", () => {
  it("formats minutes, seconds and hundredths", () => {
    expect(formatTime(7250)).toBe("0:07.25")
    expect(formatTime(62_500)).toBe("1:02.50")
  })
  it("reads seconds, or minutes and seconds", () => {
    expect(parseTime("62.5")).toBe(62_500)
    expect(parseTime("1:02.5")).toBe(62_500)
    expect(parseTime(" 7 ")).toBe(7000)
    expect(parseTime(".5")).toBe(500)
    expect(parseTime("1:75")).toBeNull()
    expect(parseTime("abc")).toBeNull()
  })
})

describe("zoomWindow", () => {
  it("pads a line by a third of its length, at least 400 ms, inside the scene", () => {
    expect(zoomWindow({ startMs: 3000, endMs: 6000 }, 10_000)).toEqual({ startMs: 2000, endMs: 7000 })
    expect(zoomWindow({ startMs: 3000, endMs: 3300 }, 10_000)).toEqual({ startMs: 2600, endMs: 3700 })
    expect(zoomWindow({ startMs: 100, endMs: 9900 }, 10_000)).toEqual({ startMs: 0, endMs: 10_000 })
  })
})

describe("stepThumbnailMs", () => {
  it("moves a frame, or a second with Shift", () => {
    expect(stepThumbnailMs(1000, 1, false, 10_000)).toBe(1033)
    expect(stepThumbnailMs(1000, -1, true, 10_000)).toBe(0)
  })

  it("stays within the scene", () => {
    expect(stepThumbnailMs(10, -1, false, 10_000)).toBe(0)
    expect(stepThumbnailMs(9_990, 1, true, 10_000)).toBe(10_000)
  })
})
