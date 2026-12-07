import { describe, expect, it } from "vitest"
import { SCRIPT_MAX_PX, SCRIPT_MIN_PX, SCRIPT_MIN_PX_NARROW, SCRIPT_NARROW_BOX_PX, contentFits, fitFontSize, scriptMinPx } from "./script-fit"

/**
 * A stand-in for the script box: `chars` characters wrapped into a box of
 * `width` x `height` px, each glyph `0.6em` wide and each row `1.3em` tall.
 */
function boxFits(chars: number, width = 700, height = 80) {
  return (px: number) => {
    const perRow = Math.max(1, Math.floor(width / (px * 0.6)))
    const rows = Math.ceil(chars / perRow)
    return rows * px * 1.3 <= height
  }
}

describe("fitFontSize", () => {
  it("draws a short line at full size", () => {
    expect(fitFontSize(boxFits(30))).toBe(SCRIPT_MAX_PX)
  })

  it("shrinks a long line until the whole of it fits", () => {
    const fits = boxFits(220)
    const px = fitFontSize(fits)
    expect(px).toBeLessThan(SCRIPT_MAX_PX)
    expect(fits(px)).toBe(true)
    // And no bigger: one more pixel would overflow.
    expect(fits(px + 1)).toBe(false)
  })

  it("finds the biggest size that fits, the same as trying every size", () => {
    for (let chars = 0; chars <= 1200; chars += 7) {
      const fits = boxFits(chars, 520, 80)
      let expected = SCRIPT_MIN_PX
      for (let px = SCRIPT_MAX_PX; px >= SCRIPT_MIN_PX; px--) {
        if (fits(px)) {
          expected = px
          break
        }
      }
      expect(fitFontSize(fits)).toBe(expected)
    }
  })

  it("only ever gets smaller as the line gets longer", () => {
    let last = Infinity
    for (let chars = 0; chars <= 600; chars += 5) {
      const px = fitFontSize(boxFits(chars))
      expect(px).toBeLessThanOrEqual(last)
      last = px
    }
  })

  it("stops at the floor for a line too long to fit at any size", () => {
    expect(fitFontSize(() => false)).toBe(SCRIPT_MIN_PX)
  })

  it("lays the line out only a handful of times", () => {
    let calls = 0
    fitFontSize((px) => {
      calls++
      return px <= 13
    })
    expect(calls).toBeLessThanOrEqual(6)
  })

  it("honours a custom range", () => {
    expect(fitFontSize((px) => px <= 18, 24, 12)).toBe(18)
    expect(fitFontSize(() => true, 12, 12)).toBe(12)
  })
})

describe("contentFits", () => {
  it("fits when the content is no bigger than the box", () => {
    expect(contentFits({ scrollHeight: 80, clientHeight: 80, scrollWidth: 700, clientWidth: 700 })).toBe(true)
  })

  it("doesn't fit when it overflows either way", () => {
    expect(contentFits({ scrollHeight: 81, clientHeight: 80, scrollWidth: 700, clientWidth: 700 })).toBe(false)
    expect(contentFits({ scrollHeight: 80, clientHeight: 80, scrollWidth: 701, clientWidth: 700 })).toBe(false)
  })
})

describe("scriptMinPx", () => {
  it("keeps a readable floor in a phone's narrow box", () => {
    expect(scriptMinPx(330)).toBe(SCRIPT_MIN_PX_NARROW)
    expect(scriptMinPx(SCRIPT_NARROW_BOX_PX - 1)).toBe(SCRIPT_MIN_PX_NARROW)
  })

  it("leaves desktop boxes their usual floor", () => {
    expect(scriptMinPx(SCRIPT_NARROW_BOX_PX)).toBe(SCRIPT_MIN_PX)
    expect(scriptMinPx(760)).toBe(SCRIPT_MIN_PX)
  })
})
