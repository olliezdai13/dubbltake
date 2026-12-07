import { describe, expect, it } from "vitest"
import { logoBadgeRect, logoFontPx } from "./dub-logo"

describe("logoBadgeRect", () => {
  const sizes = [
    [646, 480],
    [968, 720],
    [1452, 1080],
    [1920, 804],
    [480, 854],
  ] as const

  it.each(sizes)("puts every edge of the badge on a 16px block in %ix%i video", (w, h) => {
    const font = logoFontPx(h)
    const r = logoBadgeRect(w, h, font * 5.3, font * 0.8, font)
    for (const v of [r.x, r.y, r.width, r.height]) expect(v % 16).toBe(0)
  })

  it.each(sizes)("keeps the badge inside %ix%i video, around the mark, at the bottom right", (w, h) => {
    const font = logoFontPx(h)
    const markWidth = font * 5.3
    const r = logoBadgeRect(w, h, markWidth, font * 0.8, font)
    expect(r.x).toBeGreaterThanOrEqual(0)
    expect(r.y).toBeGreaterThanOrEqual(0)
    expect(r.x + r.width).toBeLessThanOrEqual(w)
    expect(r.y + r.height).toBeLessThanOrEqual(h)
    expect(r.width).toBeGreaterThan(markWidth)
    expect(r.x + r.width).toBeGreaterThan(w * 0.9)
    expect(r.y + r.height).toBeGreaterThan(h * 0.9)
  })

  it("never grows past a tiny video", () => {
    const r = logoBadgeRect(40, 30, 200, 40, 14)
    expect(r.x + r.width).toBeLessThanOrEqual(40)
    expect(r.y + r.height).toBeLessThanOrEqual(30)
  })
})
