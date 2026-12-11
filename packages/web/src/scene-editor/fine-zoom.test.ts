import { describe, expect, it } from "vitest"
import { canFineTune, EDGE_PAN_WINDOWS_PER_S, EDGE_ZONE_PX, edgePanMs, FINE_WINDOW_MS, fineView, LINE_FINE_WINDOW_MS, panView, viewFraction, viewMsAt } from "./fine-zoom"

describe("fine-tuning", () => {
  it("only zooms on videos long enough to need it", () => {
    expect(canFineTune(30_000)).toBe(false)
    expect(canFineTune(120_000)).toBe(true)
  })

  it("zooms to a fixed window centred on the edge", () => {
    for (const at of [90_000, 300_000, 589_000]) {
      const view = fineView(at, 600_000)
      expect(view.toMs - view.fromMs).toBe(FINE_WINDOW_MS)
      expect(viewFraction(at, view)).toBeCloseTo(0.5, 9)
    }
  })

  it("zooms closer in the line editor, and scrolls in step with the smaller window", () => {
    const view = fineView(42_000, 600_000, LINE_FINE_WINDOW_MS)
    expect(view).toEqual({ fromMs: 42_000 - LINE_FINE_WINDOW_MS / 2, toMs: 42_000 + LINE_FINE_WINDOW_MS / 2 })
    expect(edgePanMs(0, 800, 1000, LINE_FINE_WINDOW_MS)).toBe(-EDGE_PAN_WINDOWS_PER_S * LINE_FINE_WINDOW_MS)
  })

  it("stops the window at the video's ends, off-centre there", () => {
    expect(fineView(3_000, 600_000)).toEqual({ fromMs: 0, toMs: FINE_WINDOW_MS })
    expect(fineView(599_000, 600_000)).toEqual({ fromMs: 600_000 - FINE_WINDOW_MS, toMs: 600_000 })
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
    expect(edgePanMs(0, 800, 1000)).toBe(-(EDGE_PAN_WINDOWS_PER_S * FINE_WINDOW_MS))
    expect(edgePanMs(800, 800, 1000)).toBe((EDGE_PAN_WINDOWS_PER_S * FINE_WINDOW_MS))
    expect(edgePanMs(800 + EDGE_ZONE_PX, 800, 1000)).toBe(2 * (EDGE_PAN_WINDOWS_PER_S * FINE_WINDOW_MS))
    expect(edgePanMs(10_000, 800, 1000)).toBe(3 * (EDGE_PAN_WINDOWS_PER_S * FINE_WINDOW_MS))
    expect(edgePanMs(0, 800, 500)).toBe(-(EDGE_PAN_WINDOWS_PER_S * FINE_WINDOW_MS) / 2)
  })

  it("never scrolls the window off the video", () => {
    expect(panView({ fromMs: 5_000, toMs: 25_000 }, -10_000, 600_000)).toEqual({ fromMs: 0, toMs: 20_000 })
    expect(panView({ fromMs: 575_000, toMs: 595_000 }, 10_000, 600_000)).toEqual({ fromMs: 580_000, toMs: 600_000 })
  })

})
