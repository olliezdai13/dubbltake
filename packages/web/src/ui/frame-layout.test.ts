import { describe, expect, it } from "vitest"
import {
  COMPACT_MAX_HEIGHT,
  isSideways,
  FRAME_MIN_WIDTH,
  FRAME_SIZES,
  FULL_LAYOUT_MIN_WIDTH,
  LEFT_DOCKED_MIN_WIDTH,
  frameLayout,
  unreadCount,
  unreadLabel,
} from "./frame-layout"

describe("frameLayout", () => {
  it("has the documented thresholds", () => {
    expect(FULL_LAYOUT_MIN_WIDTH).toBe(1240)
    expect(LEFT_DOCKED_MIN_WIDTH).toBe(992)
    expect(FRAME_MIN_WIDTH).toBe(784)
  })

  it("docks both panels on a 1280 laptop and wider", () => {
    expect(frameLayout(1280)).toEqual({ leftCollapsed: false, rightCollapsed: false, compact: false })
    expect(frameLayout(1920)).toEqual({ leftCollapsed: false, rightCollapsed: false, compact: false })
    expect(frameLayout(FULL_LAYOUT_MIN_WIDTH)).toEqual({ leftCollapsed: false, rightCollapsed: false, compact: false })
  })

  it("collapses chat first", () => {
    expect(frameLayout(FULL_LAYOUT_MIN_WIDTH - 1)).toEqual({ leftCollapsed: false, rightCollapsed: true, compact: false })
    expect(frameLayout(LEFT_DOCKED_MIN_WIDTH)).toEqual({ leftCollapsed: false, rightCollapsed: true, compact: false })
  })

  it("collapses the players panel only on an even narrower frame", () => {
    expect(frameLayout(LEFT_DOCKED_MIN_WIDTH - 1)).toEqual({ leftCollapsed: true, rightCollapsed: true, compact: false })
    expect(frameLayout(800)).toEqual({ leftCollapsed: true, rightCollapsed: true, compact: false })
    expect(frameLayout(FRAME_MIN_WIDTH)).toEqual({ leftCollapsed: true, rightCollapsed: true, compact: false })
  })

  it("goes compact below the frame minimum, as on a phone", () => {
    expect(frameLayout(FRAME_MIN_WIDTH - 1)).toEqual({ leftCollapsed: true, rightCollapsed: true, compact: true })
    expect(frameLayout(390)).toEqual({ leftCollapsed: true, rightCollapsed: true, compact: true })
    expect(frameLayout(320)).toEqual({ leftCollapsed: true, rightCollapsed: true, compact: true })
  })

  it("goes compact on a short frame too, as on a phone held sideways", () => {
    expect(frameLayout(844, 390)).toEqual({ leftCollapsed: true, rightCollapsed: true, compact: true })
    expect(frameLayout(1280, COMPACT_MAX_HEIGHT - 1).compact).toBe(true)
    expect(frameLayout(1280, COMPACT_MAX_HEIGHT)).toEqual({ leftCollapsed: false, rightCollapsed: false, compact: false })
  })

  it("never squeezes the stage below its minimum at any threshold", () => {
    const { pad, gap, left, right, rail, stageMin } = FRAME_SIZES
    for (const width of [FULL_LAYOUT_MIN_WIDTH, LEFT_DOCKED_MIN_WIDTH, FRAME_MIN_WIDTH, 1100, 1500]) {
      const { leftCollapsed, rightCollapsed } = frameLayout(width)
      const stage = width - 2 * pad - 2 * gap - (leftCollapsed ? rail : left) - (rightCollapsed ? rail : right)
      expect(stage).toBeGreaterThanOrEqual(stageMin)
    }
  })
})

describe("unreadCount", () => {
  it("counts keys that arrived after the last one seen", () => {
    expect(unreadCount([1, 2, 3, 4], 2)).toBe(2)
    expect(unreadCount([1, 2, 3], 3)).toBe(0)
    expect(unreadCount([], null)).toBe(0)
  })
  it("counts everything when nothing was seen yet", () => {
    expect(unreadCount([1, 2], null)).toBe(2)
    expect(unreadCount([1, 2], undefined)).toBe(2)
  })
  it("counts everything when the seen key was trimmed out of history", () => {
    expect(unreadCount([7, 8, 9], 3)).toBe(3)
  })
})

describe("unreadLabel", () => {
  it("shows the count, capped", () => {
    expect(unreadLabel(1)).toBe("1")
    expect(unreadLabel(9)).toBe("9")
    expect(unreadLabel(10)).toBe("9+")
    expect(unreadLabel(120, 99)).toBe("99+")
  })
})

describe("isSideways", () => {
  it("is a landscape device in a wide window", () => {
    expect(isSideways("landscape-primary", 844, 390)).toBe(true)
    expect(isSideways("landscape-secondary", 844, 390)).toBe(true)
  })

  it("stays upright when the keyboard leaves a portrait phone wider than tall", () => {
    expect(isSideways("portrait-primary", 390, 300)).toBe(false)
  })

  it("stays upright for a tall window on a landscape desktop, like a phone-sized mock", () => {
    expect(isSideways("landscape-primary", 390, 844)).toBe(false)
  })

  it("goes by the window when the rotation is unknown", () => {
    expect(isSideways(null, 844, 390)).toBe(true)
    expect(isSideways(null, 390, 844)).toBe(false)
  })
})
