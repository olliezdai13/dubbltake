import { describe, expect, it } from "vitest"
import { P2P_DELIVERY, qualityOf, sceneMatchTarget, VIDEO_QUALITIES, videoTarget } from "./video-quality.js"

const { low, medium, high } = VIDEO_QUALITIES

describe("videoTarget", () => {
  it("scales tall video down to the quality's height, keeping the aspect ratio", () => {
    const t = videoTarget(low, { width: 1920, height: 1080 }, P2P_DELIVERY)
    expect([t.width, t.height]).toEqual([854, 480])
    expect(t.bitrate).toBe(low.videoBitrate)
    expect(t.fits).toBe(false)
  })

  it("never scales up, and gives smaller video a smaller bitrate", () => {
    const t = videoTarget(medium, { width: 720, height: 480 }, P2P_DELIVERY)
    expect([t.width, t.height]).toEqual([720, 480])
    expect(t.bitrate).toBeLessThan(medium.videoBitrate)
  })

  it("fits wide and portrait video in the quality's box, so neither gets more pixels", () => {
    const wide = videoTarget(medium, { width: 1920, height: 804 }, P2P_DELIVERY)
    expect([wide.width, wide.height]).toEqual([1280, 536])
    const portrait = videoTarget(medium, { width: 1080, height: 1920 }, P2P_DELIVERY)
    expect([portrait.width, portrait.height]).toEqual([720, 1280])
  })

  it("gives High full HD within the P2P limit", () => {
    const t = videoTarget(high, { width: 1920, height: 1080 }, P2P_DELIVERY)
    expect([t.width, t.height]).toEqual([1920, 1080])
  })

  it("is held to the delivery limit even when the quality allows more", () => {
    expect(videoTarget(high, { width: 1920, height: 1080 }, { maxHeight: 720 }).height).toBe(720)
    expect(videoTarget(high, { width: 3840, height: 2160 }, P2P_DELIVERY).height).toBe(1080)
  })

  it("keeps both sides even", () => {
    const t = videoTarget(low, { width: 1001, height: 563 }, P2P_DELIVERY)
    expect(t.width % 2).toBe(0)
    expect(t.height % 2).toBe(0)
  })

  it("caps the frame rate only when the source is faster", () => {
    expect(videoTarget(low, { width: 640, height: 360, fps: 60 }, P2P_DELIVERY).fps).toBe(30)
    expect(videoTarget(low, { width: 640, height: 360, fps: 29.97 }, P2P_DELIVERY).fps).toBeUndefined()
  })

  it("says a source that already fits can be kept, so exporting again doesn't re-encode", () => {
    const fitting = { width: 854, height: 480, fps: 25, bitrate: 780_000 }
    expect(videoTarget(low, fitting, P2P_DELIVERY).fits).toBe(true)
    expect(videoTarget(low, { ...fitting, bitrate: 2_000_000 }, P2P_DELIVERY).fits).toBe(false)
    expect(videoTarget(low, { width: 854, height: 480 }, P2P_DELIVERY).fits).toBe(false)
  })
})

describe("sceneMatchTarget", () => {
  it("keeps a Low scene's size and data rate", () => {
    const t = sceneMatchTarget({ width: 854, height: 480, fps: 25, bitrate: 640_000 }, high, P2P_DELIVERY)
    expect([t.width, t.height, t.bitrate, t.fps]).toEqual([854, 480, 640_000, undefined])
  })

  it("holds an older, bigger scene to the cap", () => {
    const t = sceneMatchTarget({ width: 3840, height: 2160, fps: 60, bitrate: 20_000_000 }, high, P2P_DELIVERY)
    expect([t.width, t.height, t.bitrate, t.fps]).toEqual([1920, 1080, high.videoBitrate, 30])
  })

  it("falls back on the cap's data rate when the scene's is unknown", () => {
    expect(sceneMatchTarget({ width: 1280, height: 720 }, medium, P2P_DELIVERY).bitrate).toBe(medium.videoBitrate)
  })
})

describe("qualityOf", () => {
  it("finds the quality a video was exported at, so exporting it again keeps it", () => {
    // A wide film at Medium: 1280x536, about 0.9 Mbps.
    expect(qualityOf({ width: 1280, height: 536, fps: 24, bitrate: 906_000 }, P2P_DELIVERY)).toBe("medium")
    expect(qualityOf({ width: 854, height: 480, fps: 30, bitrate: 780_000 }, P2P_DELIVERY)).toBe("low")
    expect(qualityOf({ width: 1920, height: 1080, fps: 30, bitrate: 3_400_000 }, P2P_DELIVERY)).toBe("high")
  })

  it("picks the lowest quality that keeps a small video as it is", () => {
    expect(qualityOf({ width: 640, height: 360, fps: 30, bitrate: 400_000 }, P2P_DELIVERY)).toBe("low")
  })

  it("keeps the size of a video too busy for its quality, and goes highest for one bigger than every quality", () => {
    expect(qualityOf({ width: 1280, height: 720, fps: 30, bitrate: 5_000_000 }, P2P_DELIVERY)).toBe("medium")
    expect(qualityOf({ width: 3840, height: 2160, fps: 30, bitrate: 20_000_000 }, P2P_DELIVERY)).toBe("high")
  })

  it("calls a 4:3 SD video Low, whatever it was exported as, so the editor won't offer more", () => {
    // 640x480 exported at Medium: Medium's bitrate scaled to that size is under Low's, so it fits Low.
    expect(qualityOf({ width: 640, height: 480, fps: 30, bitrate: 500_000 }, P2P_DELIVERY)).toBe("low")
    // The same size straight from a converter, at a high bitrate.
    expect(qualityOf({ width: 640, height: 480, fps: 30, bitrate: 2_250_000 }, P2P_DELIVERY)).toBe("low")
  })

  it("judges odd-sized video by its size, not as bigger than every quality", () => {
    expect(qualityOf({ width: 853, height: 480, fps: 30, bitrate: 700_000 }, P2P_DELIVERY)).toBe("low")
    expect(qualityOf({ width: 853, height: 480, fps: 30, bitrate: 3_000_000 }, P2P_DELIVERY)).toBe("low")
    expect(qualityOf({ width: 1279, height: 719, fps: 30, bitrate: 1_000_000 }, P2P_DELIVERY)).toBe("medium")
  })
})

describe("odd-sized video", () => {
  it("is trimmed to even sides, never scaled up", () => {
    const t = videoTarget(low, { width: 853, height: 481, fps: 30, bitrate: 3_000_000 }, P2P_DELIVERY)
    expect([t.width, t.height]).toEqual([852, 480])
  })

  it("is kept as it is when it already fits, so exporting again doesn't re-encode it", () => {
    expect(videoTarget(low, { width: 853, height: 480, fps: 30, bitrate: 600_000 }, P2P_DELIVERY).fits).toBe(true)
    expect(videoTarget(medium, { width: 1279, height: 719, fps: 30, bitrate: 1_000_000 }, P2P_DELIVERY).fits).toBe(true)
  })
})
