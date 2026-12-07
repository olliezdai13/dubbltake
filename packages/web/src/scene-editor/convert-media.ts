/**
 * Turns whatever video file the user has into the formats a scene uses:
 * H.264 video in MP4 with the original audio, and Opus-in-Ogg stems
 * encoded from the browser's voice separator. Everything runs in the
 * browser with mediabunny and WebCodecs; nothing is uploaded.
 *
 * On import, videos already in H.264 MP4 are kept byte for byte, so the
 * editor works from the best copy there is. Anything else is converted to
 * H.264 with a keyframe every second (fast seeks to line starts), no
 * bigger than the most a game may carry. The video is only made smaller on
 * export, at the quality the player picks (compressVideo).
 *
 * mediabunny is large, so it's loaded only when the editor converts a file.
 */

import { fitVideo, MEDIA_TYPES, P2P_DELIVERY, videoTarget, type VideoQuality, type VideoSource } from "@dubbltake/shared"

/** A media file ready for a scene, before it's decoded and measured. */
export interface PreparedMedia {
  /** File name inside the .dubbl package. */
  file: string
  type: string
  bytes: Uint8Array
  /** Whether it had to be re-encoded (just for the status line). */
  converted: boolean
}

export type ConvertProgress = (fraction: number) => void

const STEM_BITRATE = 128_000
/** A keyframe every second, so the game can seek to any line's start quickly. */
const KEYFRAME_INTERVAL_SEC = 1

/** The scene's video, with its original audio: kept as is if it's already H.264 MP4. */
export async function prepareVideo(file: File, onProgress: ConvertProgress): Promise<PreparedMedia> {
  const mb = await import("mediabunny")
  const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS })
  try {
    const video = await input.getPrimaryVideoTrack().catch(() => null)
    if (!video) throw new Error(`${file.name} has no video we can read. Try an MP4, MOV, MKV or WebM file.`)
    const audio = await input.getPrimaryAudioTrack()
    const mime = await input.getMimeType()
    const source = { width: await video.getDisplayWidth(), height: await video.getDisplayHeight() }
    const fitted = fitVideo(source, P2P_DELIVERY.maxHeight)
    const tooBig = fitted.width !== source.width || fitted.height !== source.height
    const keep =
      mime.startsWith("video/mp4") &&
      video.codec === "avc" &&
      (audio === null || audio.codec === "aac" || audio.codec === "opus")
    if (keep) {
      onProgress(1)
      return { file: "original.mp4", type: MEDIA_TYPES.video, bytes: new Uint8Array(await file.arrayBuffer()), converted: false }
    }

    const audioCodec = (await mb.canEncodeAudio("aac")) ? "aac" : "opus"
    const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }), target: new mb.BufferTarget() })
    const conversion = await mb.Conversion.init({
      input,
      output,
      tracks: "primary",
      video: {
        codec: "avc",
        keyFrameInterval: KEYFRAME_INTERVAL_SEC,
        ...(tooBig ? { width: fitted.width, height: fitted.height, fit: "fill" as const } : {}),
        forceTranscode: video.codec !== "avc" || tooBig,
      },
      audio: { codec: audioCodec, bitrate: STEM_BITRATE },
    })
    if (!conversion.isValid) throw new Error(`This browser can't convert ${file.name} to H.264 video.`)
    conversion.onProgress = (p) => onProgress(p)
    await conversion.execute()
    return { file: "original.mp4", type: MEDIA_TYPES.video, bytes: bufferOf(output.target), converted: true }
  } finally {
    input.dispose()
  }
}

/**
 * A scene's video for export at `quality`: re-encoded to its size and data
 * rate, or kept byte for byte if it already fits (so exporting again
 * doesn't lose quality each time). Its audio is copied as it is.
 */
export async function compressVideo(bytes: Uint8Array, quality: VideoQuality, onProgress: ConvertProgress): Promise<{ bytes: Uint8Array; compressed: boolean }> {
  const mb = await import("mediabunny")
  const input = new mb.Input({ source: new mb.BufferSource(bytes), formats: [mb.MP4] })
  try {
    const source = await describeVideo(input)
    const target = videoTarget(quality, source, P2P_DELIVERY)
    if (target.fits) {
      onProgress(1)
      return { bytes, compressed: false }
    }
    const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }), target: new mb.BufferTarget() })
    const conversion = await mb.Conversion.init({
      input,
      output,
      tracks: "primary",
      video: {
        codec: "avc",
        width: target.width,
        height: target.height,
        fit: "fill",
        quality: new mb.Quality({ bitrate: target.bitrate }),
        keyFrameInterval: KEYFRAME_INTERVAL_SEC,
        ...(target.fps ? { frameRate: target.fps } : {}),
        forceTranscode: true,
      },
    })
    if (!conversion.isValid) throw new Error("This browser can't make the video smaller.")
    conversion.onProgress = (p) => onProgress(p)
    await conversion.execute()
    return { bytes: bufferOf(output.target), compressed: true }
  } finally {
    input.dispose()
  }
}

/** A scene video's size, frame rate and bitrate, as export judges them (videoTarget). */
export async function readVideoSource(bytes: Uint8Array): Promise<VideoSource> {
  const mb = await import("mediabunny")
  const input = new mb.Input({ source: new mb.BufferSource(bytes), formats: [mb.MP4] })
  try {
    return await describeVideo(input)
  } finally {
    input.dispose()
  }
}

async function describeVideo(input: import("mediabunny").Input): Promise<VideoSource> {
  const video = await input.getPrimaryVideoTrack()
  if (!video) throw new Error("The scene's video has no picture.")
  const stats = await video.computePacketStats()
  return { width: await video.getDisplayWidth(), height: await video.getDisplayHeight(), fps: stats.averagePacketRate, bitrate: stats.averageBitrate }
}

/**
 * A stem made in the browser (by the automatic scene maker), as Opus in Ogg.
 * `audio` must be 48 kHz, Opus's own rate.
 */
export async function encodeStem(audio: AudioBuffer, name: "voice" | "no-voice"): Promise<PreparedMedia> {
  const mb = await import("mediabunny")
  const output = new mb.Output({ format: new mb.OggOutputFormat(), target: new mb.BufferTarget() })
  const source = new mb.AudioBufferSource({ codec: "opus", bitrate: STEM_BITRATE })
  output.addAudioTrack(source)
  await output.start()
  await source.add(audio)
  source.close()
  await output.finalize()
  return { file: `${name}.opus`, type: MEDIA_TYPES.opus, bytes: bufferOf(output.target), converted: true }
}

function bufferOf(target: { buffer: ArrayBuffer | null }): Uint8Array {
  if (!target.buffer) throw new Error("The conversion produced no file")
  return new Uint8Array(target.buffer)
}
