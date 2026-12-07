/**
 * How big a scene's video is, and so how big a downloaded dub is. Pure numbers,
 * so the scene editor's export and the dub render size video the same way.
 *
 * Two separate things decide the size:
 * - a quality, which the scene's maker picks on export (no higher than the
 *   video already is, which the editor starts at), and
 * - a delivery limit, the most a game may send or render: 1080p for P2P,
 *   so High is full HD. Lowering it caps every quality at once; a
 *   server-hosted mode could raise it and add bigger qualities, without
 *   anything else changing.
 */

export type VideoQualityId = "low" | "medium" | "high"

export interface VideoQuality {
  id: VideoQualityId
  label: string
  /**
   * The quality's size, as the height of a 16:9 picture: video is scaled down
   * to fit a maxHeight by (16/9 x maxHeight) box, turned to match portrait
   * video, so wide and tall video never gets more pixels than that.
   */
  maxHeight: number
  /** Video bitrate at maxHeight, in bits per second. Smaller video gets less, by its pixel count. */
  videoBitrate: number
  /** Faster video is brought down to this frame rate. */
  maxFps: number
}

/** Checked by eye and with the dub bench (#dubbench) on 2026-11-20. */
export const VIDEO_QUALITIES: Readonly<Record<VideoQualityId, VideoQuality>> = {
  low: { id: "low", label: "Low", maxHeight: 480, videoBitrate: 800_000, maxFps: 30 },
  medium: { id: "medium", label: "Medium", maxHeight: 720, videoBitrate: 1_500_000, maxFps: 30 },
  high: { id: "high", label: "High", maxHeight: 1080, videoBitrate: 3_500_000, maxFps: 30 },
}

export const VIDEO_QUALITY_IDS: readonly VideoQualityId[] = ["low", "medium", "high"]
export const DEFAULT_VIDEO_QUALITY: VideoQualityId = "low"

/** The most video a game may send between players or render, as a 16:9 height like VideoQuality.maxHeight. */
export interface DeliveryLimit {
  maxHeight: number
}

/** Peer to peer: players' own upload speeds carry every scene. High (1080p) is the most a scene maker can pick. */
export const P2P_DELIVERY: DeliveryLimit = { maxHeight: 1080 }

/** What's known about a video before it's re-encoded. */
export interface VideoSource {
  width: number
  height: number
  /** Frames per second, if known. */
  fps?: number
  /** Average video bitrate in bits per second, if known. */
  bitrate?: number
}

/** The video to encode. */
export interface VideoTarget {
  width: number
  height: number
  bitrate: number
  /** Set when the source is faster than the quality allows. */
  fps: number | undefined
  /** The source already fits (no bigger, no faster, no higher bitrate), so it can be kept as it is. */
  fits: boolean
}

/** A source this much over the target bitrate still counts as fitting, so exporting twice doesn't re-encode. */
const BITRATE_SLACK = 1.1

/**
 * The size, bitrate and frame rate to encode `source` at for `quality`,
 * within `limit`. Never scales up, keeps the aspect ratio, and keeps both
 * sides even (H.264 needs that).
 */
export function videoTarget(quality: VideoQuality, source: VideoSource, limit: DeliveryLimit): VideoTarget {
  const { width, height } = fitVideo(source, Math.min(quality.maxHeight, limit.maxHeight))
  const bitrate = bitrateFor(quality, width, height)
  const fps = source.fps !== undefined && source.fps > quality.maxFps + 0.5 ? quality.maxFps : undefined
  const fits =
    keepsSize({ width, height }, source) && fps === undefined && source.fps !== undefined && source.bitrate !== undefined && source.bitrate <= bitrate * BITRATE_SLACK
  return { width, height, bitrate, fps, fits }
}

/**
 * The quality a video already fits as it is: the lowest one whose export
 * would keep it unchanged. For an opened scene, so exporting it again
 * without touching the quality never re-encodes. If it fits none (bigger,
 * faster or busier than every quality), the one that keeps its size, or
 * else the highest, so as little as possible is lost.
 */
export function qualityOf(source: VideoSource, limit: DeliveryLimit): VideoQualityId {
  const fitting = VIDEO_QUALITY_IDS.find((id) => videoTarget(VIDEO_QUALITIES[id], source, limit).fits)
  if (fitting) return fitting
  const sameSize = VIDEO_QUALITY_IDS.find((id) => {
    const target = videoTarget(VIDEO_QUALITIES[id], source, limit)
    return keepsSize(target, source)
  })
  return sameSize ?? VIDEO_QUALITY_IDS[VIDEO_QUALITY_IDS.length - 1]
}

/**
 * `source`'s size scaled down to fit a `maxHeight` by (16/9 x maxHeight)
 * box, turned to match portrait video. Never scaled up; both sides even.
 */
export function fitVideo(source: { width: number; height: number }, maxHeight: number): { width: number; height: number } {
  const maxLong = (maxHeight * 16) / 9
  const short = Math.min(source.width, source.height)
  const long = Math.max(source.width, source.height)
  const scale = Math.min(1, maxHeight / short, maxLong / long)
  return { width: evenAtMost(source.width * scale, source.width), height: evenAtMost(source.height * scale, source.height) }
}

/**
 * A downloaded dub's video: the scene's own size and data rate, as the dub
 * re-encodes the scene only to draw the wordmark on it. Held within `cap`
 * and the delivery limit, for scenes made before qualities existed.
 */
export function sceneMatchTarget(source: VideoSource, cap: VideoQuality, limit: DeliveryLimit): VideoTarget {
  const capped = videoTarget(cap, source, limit)
  const bitrate = source.bitrate !== undefined && source.bitrate > 0 ? Math.min(Math.round(source.bitrate), capped.bitrate) : capped.bitrate
  return { ...capped, bitrate }
}

/** The quality's bitrate, scaled down by pixel count for video smaller than its box (16:9 at maxHeight). */
function bitrateFor(quality: VideoQuality, width: number, height: number): number {
  const reference = ((quality.maxHeight * 16) / 9) * quality.maxHeight
  return Math.round(quality.videoBitrate * Math.min(1, (width * height) / reference))
}

/**
 * Whether `target` is `source`'s own size, give or take the pixel H.264's
 * even sides take off an odd side (853x480 encodes as 852x480): such a
 * video isn't being made smaller, so it counts as already that size.
 */
function keepsSize(target: { width: number; height: number }, source: { width: number; height: number }): boolean {
  return Math.abs(target.width - source.width) <= 1 && Math.abs(target.height - source.height) <= 1
}

/** `n` rounded to an even number, but never above `max`, so an odd side is trimmed rather than scaled up. */
function evenAtMost(n: number, max: number): number {
  const e = even(n)
  return e > max && e > 2 ? e - 2 : e
}

function even(n: number): number {
  return Math.max(2, Math.round(n / 2) * 2)
}
