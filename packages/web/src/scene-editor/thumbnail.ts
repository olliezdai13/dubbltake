/**
 * Making a scene's thumbnail from its video: one frame, scaled down in halving
 * steps so it stays sharp, to fit THUMBNAIL's size with the video's own shape,
 * as a JPEG.
 */

import { THUMBNAIL } from "@dubbltake/shared"

export interface MadeThumbnail {
  bytes: Uint8Array
  width: number
  height: number
}

/** The thumbnail's size for a video of this size: fits within THUMBNAIL's box, never larger than the video. */
export function thumbnailSize(videoWidth: number, videoHeight: number): { width: number; height: number } {
  const scale = Math.min(1, THUMBNAIL.maxWidth / videoWidth, THUMBNAIL.maxHeight / videoHeight)
  return { width: Math.max(1, Math.round(videoWidth * scale)), height: Math.max(1, Math.round(videoHeight * scale)) }
}

/** Draws a video's current frame onto `canvas` at thumbnail size, halving the size step by step for a sharp result. */
export function drawThumbnail(video: HTMLVideoElement, canvas: HTMLCanvasElement): void {
  const target = thumbnailSize(video.videoWidth, video.videoHeight)
  let source: CanvasImageSource = video
  let w = video.videoWidth
  let h = video.videoHeight
  while (w / 2 >= target.width && h / 2 >= target.height) {
    const step = document.createElement("canvas")
    step.width = Math.round(w / 2)
    step.height = Math.round(h / 2)
    const ctx = step.getContext("2d")!
    ctx.imageSmoothingQuality = "high"
    ctx.drawImage(source, 0, 0, step.width, step.height)
    source = step
    w = step.width
    h = step.height
  }
  canvas.width = target.width
  canvas.height = target.height
  const ctx = canvas.getContext("2d")!
  ctx.imageSmoothingQuality = "high"
  ctx.drawImage(source, 0, 0, target.width, target.height)
}

/** The video's frame at `atMs` as a thumbnail, from a video element of its own, so the editor's player isn't moved. */
export async function captureThumbnail(videoUrl: string, atMs: number): Promise<MadeThumbnail> {
  const video = document.createElement("video")
  video.muted = true
  video.preload = "auto"
  video.src = videoUrl
  try {
    await once(video, "loadeddata")
    video.currentTime = Math.min(atMs / 1000, Math.max(0, video.duration - 0.05))
    await once(video, "seeked")
    const canvas = document.createElement("canvas")
    drawThumbnail(video, canvas)
    // A busy frame can come out large: step the quality down until it fits.
    for (const quality of [0.82, 0.7, 0.55, 0.4]) {
      const bytes = await encodeJpeg(canvas, quality)
      if (bytes.length <= THUMBNAIL.maxBytes) return { bytes, width: canvas.width, height: canvas.height }
    }
    throw new Error("The thumbnail came out too large")
  } finally {
    video.removeAttribute("src")
    video.load()
  }
}

function once(target: HTMLVideoElement, event: "loadeddata" | "seeked"): Promise<void> {
  return new Promise((resolve, reject) => {
    target.addEventListener(event, () => resolve(), { once: true })
    target.addEventListener("error", () => reject(new Error("Couldn't read the video for the thumbnail")), { once: true })
  })
}

function encodeJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? blob.arrayBuffer().then((b) => resolve(new Uint8Array(b)), reject) : reject(new Error("Couldn't make the thumbnail"))),
      THUMBNAIL.type,
      quality,
    ),
  )
}
