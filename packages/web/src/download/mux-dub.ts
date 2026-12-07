/**
 * Puts a mixed soundtrack under a scene's video, as an MP4, with mediabunny.
 * The file is H.264 plus AAC, the pair every player plays (Windows' built-in
 * players can't play Opus in an MP4). The scene's video is re-encoded with
 * the dubbltake.io wordmark drawn on it, at the scene's own size and data
 * rate (GAME_DUB_VIDEO), or copied as it is if this browser can't encode
 * H.264. Its own audio is dropped, and the mix encoded with
 * WebCodecs, or a WASM AAC encoder where the browser has none. Loaded only
 * when a dub is rendered, as mediabunny is large.
 *
 * Needs no page: it runs in a worker (dub-render.worker.ts) as well as on
 * the page, with the mix as plain channels and the badge from a LogoSource.
 */

import {
  AudioSample,
  AudioSampleSource,
  BufferSource,
  BufferTarget,
  canEncodeAudio,
  canEncodeVideo,
  Conversion,
  Input,
  MP4,
  Mp4OutputFormat,
  Output,
  Quality,
  type ConversionVideoOptions,
  type InputVideoTrack,
  type MetadataTags,
} from "mediabunny"
import { P2P_DELIVERY, sceneMatchTarget, VIDEO_QUALITIES, type DeliveryLimit, type VideoQuality } from "@dubbltake/shared"
import { logoPainter, type LogoSource } from "./dub-logo"

const AUDIO_BITRATE = 160_000
/** The mix goes to the encoder in pieces this long, so progress moves and no huge copy is made. */
const CHUNK_SEC = 1

/**
 * Makes sure AAC can be encoded: the browser's own encoder if it has one
 * (mediabunny corrects its start delay, so the mix stays in sync with the
 * picture), else a WASM build of FFmpeg's, fetched only then.
 */
export async function prepareAudioEncoder(numberOfChannels: number, sampleRate: number): Promise<void> {
  if (await canEncodeAudio("aac", { numberOfChannels, sampleRate, bitrate: AUDIO_BITRATE })) return
  const { registerAacEncoder } = await import("@mediabunny/aac-encoder")
  registerAacEncoder()
}

/** What size and data rate the dub's picture is encoded at: the scene's own, within a cap (video-quality.ts). */
export interface DubVideoSize {
  cap: VideoQuality
  limit: DeliveryLimit
}

/** Downloaded dubs: like the scene, never more than High within the P2P limit. */
export const GAME_DUB_VIDEO: DubVideoSize = { cap: VIDEO_QUALITIES.high, limit: P2P_DELIVERY }

export interface DubVideoOptions {
  /** Defaults to GAME_DUB_VIDEO. */
  size?: DubVideoSize
  hardwareAcceleration?: "no-preference" | "prefer-hardware" | "prefer-software"
}

/** A mixed soundtrack as plain samples, which a worker can be handed (an AudioBuffer can't be). */
export interface MixedAudio {
  /** One array per channel, all the same length. */
  channels: Float32Array[]
  sampleRate: number
}

export interface MuxDubInput {
  /** The scene's video, an MP4. */
  video: Uint8Array
  /** Goes in place of the video's own sound. */
  audio: MixedAudio
  tags: MetadataTags
  /** Where the badge comes from, asked for once the output size is known. */
  logo: LogoSource
  /** The share done, 0 to 1. */
  onProgress?: (done: number) => void
  signal?: AbortSignal
  options?: DubVideoOptions
}

/** The scene's video with the mix in place of its own sound, and the badge on every frame. */
export async function muxDub({ video, audio, tags, logo, onProgress = () => {}, signal, options = {} }: MuxDubInput): Promise<Blob> {
  const input = new Input({ source: new BufferSource(video), formats: [MP4] })
  const target = new BufferTarget()
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target })
  let conversion: Conversion | null = null
  try {
    // Composable: the conversion only drives the video track, and the audio track is added here.
    const pictureOptions = (track: InputVideoTrack) => videoOptions(track, options, logo)
    conversion = await Conversion.init({ input, output, composable: true, video: pictureOptions, audio: { discard: true }, showWarnings: false })
    if (!conversion.utilizedTracks.some((track) => track.isVideoTrack())) throw new Error("Couldn't read the scene's video.")
    const audioSource = new AudioSampleSource({ codec: "aac", bitrate: AUDIO_BITRATE })
    output.addAudioTrack(audioSource)
    output.setMetadataTags(tags)
    await output.start()

    let videoDone = 0
    let audioDone = 0
    const report = () => onProgress(Math.min(videoDone, audioDone))
    // Marks the first frame out, then every tenth of the way.
    let nextMark = 0
    conversion.onProgress = (done) => {
      while (nextMark < 10 && done >= nextMark / 10 && done > 0) {
        nextMark++
      }
      videoDone = done
      report()
    }
    const abort = () => void conversion?.cancel()
    signal?.addEventListener("abort", abort)
    try {
      await Promise.all([
        conversion.execute(),
        (async () => {
          for await (const done of addAudio(audioSource, audio)) {
            signal?.throwIfAborted()
            audioDone = done
            report()
          }
          audioSource.close()
        })(),
      ])
    } finally {
      signal?.removeEventListener("abort", abort)
    }
    signal?.throwIfAborted()
    await output.finalize()
  } catch (e) {
    if (conversion && conversion.state !== "done" && conversion.state !== "canceled") await conversion.cancel().catch(() => {})
    if (output.state !== "finalized" && output.state !== "canceled") await output.cancel().catch(() => {})
    throw e
  } finally {
    input.dispose()
  }
  if (!target.buffer) throw new Error("The video file came out empty.")
  return new Blob([target.buffer], { type: "video/mp4" })
}

/**
 * The video track's options: re-encoded as H.264 with the wordmark on each
 * frame, or copied untouched (no logo) if this browser can't encode H.264,
 * so the download still works.
 */
async function videoOptions(track: InputVideoTrack, options: DubVideoOptions, logo: LogoSource): Promise<ConversionVideoOptions> {
  const size = options.size ?? GAME_DUB_VIDEO
  const stats = await track.computePacketStats()
  const source = { width: await track.getDisplayWidth(), height: await track.getDisplayHeight(), fps: stats.averagePacketRate, bitrate: stats.averageBitrate }
  const { width, height, fps: frameRate, bitrate } = sceneMatchTarget(source, size.cap, size.limit)
  const quality = new Quality({ bitrate })
  const hardwareAcceleration = options.hardwareAcceleration ?? "no-preference"
  if (!(await canEncodeVideo("avc", { width, height, quality, hardwareAcceleration }))) return {}
  const placed = await logo(width, height)
  // The painter draws each frame at the output size, so scaling down costs nothing extra.
  const paint = logoPainter(width, height, placed)
  return {
    codec: "avc",
    quality,
    hardwareAcceleration,
    ...(frameRate ? { frameRate } : {}),
    processedWidth: width,
    processedHeight: height,
    process: (sample) => paint(sample),
  }
}

/** Feeds `audio` to the encoder a chunk at a time, yielding the share added so far. */
async function* addAudio(source: AudioSampleSource, audio: MixedAudio): AsyncGenerator<number> {
  const chunk = Math.round(CHUNK_SEC * audio.sampleRate)
  const { channels } = audio
  const length = channels[0]?.length ?? 0
  for (let start = 0; start < length; start += chunk) {
    const frames = Math.min(chunk, length - start)
    // f32-planar: each channel's frames, one channel after the other.
    const data = new Float32Array(frames * channels.length)
    channels.forEach((channel, c) => data.set(channel.subarray(start, start + frames), c * frames))
    const sample = new AudioSample({
      data,
      format: "f32-planar",
      numberOfChannels: channels.length,
      sampleRate: audio.sampleRate,
      timestamp: start / audio.sampleRate,
    })
    await source.add(sample)
    sample.close()
    yield (start + frames) / length
  }
}
