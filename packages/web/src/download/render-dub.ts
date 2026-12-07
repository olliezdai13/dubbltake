/**
 * Renders a round's dubbed scene to a video file, all in the browser. Nothing
 * leaves the machine.
 *
 * 1. The mix: the same layers the reveal plays (revealMix, then
 *    revealLayers), mixed faster than real time by an OfflineAudioContext.
 * 2. The file: the scene's video with the dubbltake.io wordmark on it,
 *    under the mix encoded as AAC, in an MP4 (mux-dub.ts), with the
 *    scene's credits and its thumbnail as cover art. Made in a worker
 *    (dub-render.worker.ts) so the page stays smooth and a busy page
 *    doesn't slow it, or on the page where a worker can't do it.
 */

import { revealMix, type DubRef, type RoleCasting, type ScenePackage } from "@dubbltake/shared"
import { decodeTake } from "../audio/encode-take"
import { mixOffline } from "../audio/mix-offline"
import { revealLayers } from "../audio/reveal-layers"
import { withCoverArt, type DubTags } from "./dub-credits"
import { pageLogo } from "./dub-logo"
import { canRenderInWorker, DubWorkerUnavailableError, renderInWorker } from "./dub-render-client"
import type { DubVideoOptions, MixedAudio } from "./mux-dub"

/** The scene stems are Opus, which works at 48 kHz, so the mix is made at that rate too. */
const SAMPLE_RATE = 48_000
const CHANNELS = 2

export type RenderStage = "mixing" | "encoding"

/** Where the video is made: in a worker if this browser can (the default), or on the page. */
export interface DubRenderInput {
  scene: ScenePackage
  cast: readonly RoleCasting[]
  dubs: Record<string, DubRef>
  /** A take's file by sha256, if this player has it. */
  getTake: (sha256: string) => Uint8Array | undefined
  tags: DubTags
  /** Called as it goes: the stage, and the share of the whole job done, 0 to 1. */
  onProgress?: (stage: RenderStage, done: number) => void
  signal?: AbortSignal
  /** How the picture is encoded (mux-dub.ts). Left out: the scene's own size. */
  video?: DubVideoOptions
}

export interface RenderedDub {
  file: Blob
  /** Takes the mix names that this player hasn't got (or couldn't decode). Their lines are silent in the file. */
  missingTakes: number
}

/** Thrown when this browser can't make the file at all, as opposed to a render that went wrong. */
export class DubRenderUnsupportedError extends Error {}

/**
 * Whether this browser has what a render needs at the least: an offline
 * mix, and WebAssembly for the AAC encoder when it has no WebCodecs one.
 * The picture is re-encoded with the logo where WebCodecs can, and copied
 * as it is where it can't (mux-dub.ts).
 */
export function canRenderDubs(): boolean {
  return typeof OfflineAudioContext !== "undefined" && typeof WebAssembly !== "undefined"
}

/** How much of the progress bar the mixing gets. Encoding takes the rest. */
const MIX_SHARE = 0.2

export async function renderDub(input: DubRenderInput): Promise<RenderedDub> {
  const { scene, signal } = input
  const progress = input.onProgress ?? (() => {})
  // No AudioEncoder is fine (Safari before 26): mux-dub falls back to a WASM AAC encoder.
  if (!canRenderDubs()) throw new DubRenderUnsupportedError("This browser can't make video files.")
  progress("mixing", 0)
  const video = scene.files.get(scene.manifest.media.original.sha256)
  if (!video) throw new Error("Part of the scene is missing.")

  const { mixed, missingTakes } = await mixScene(input)
  signal?.throwIfAborted()
  progress("encoding", MIX_SHARE)
  const encode = {
    video,
    tags: withCoverArt(input.tags, scene),
    options: input.video,
    onProgress: (done: number) => progress("encoding", MIX_SHARE + (1 - MIX_SHARE) * done),
    signal,
  }

  if (canRenderInWorker()) {
    try {
      // Copies of the mix, handed over to the worker.
      const audio: MixedAudio = { channels: channelsOf(mixed).map((c) => c.slice()), sampleRate: mixed.sampleRate }
      const file = await renderInWorker({ ...encode, audio, logo: pageLogo })
      return { file, missingTakes }
    } catch (e) {
      if (!(e instanceof DubWorkerUnavailableError)) throw e
      console.warn("Making the video on the page instead", e)
    }
  }

  const mux = await import("./mux-dub")
  await mux.prepareAudioEncoder(mixed.numberOfChannels, mixed.sampleRate)
  signal?.throwIfAborted()
  const file = await mux.muxDub({ ...encode, audio: { channels: channelsOf(mixed), sampleRate: mixed.sampleRate }, logo: pageLogo })
  return { file, missingTakes }
}

function channelsOf(buffer: AudioBuffer): Float32Array[] {
  return Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c))
}

/** The reveal's mix of the whole scene, as one buffer. */
async function mixScene({ scene, cast, dubs, getTake }: DubRenderInput): Promise<{ mixed: AudioBuffer; missingTakes: number }> {
  const { manifest } = scene
  const durationMs = manifest.media.original.durationMs
  const mix = revealMix(manifest.clips, durationMs, cast, dubs)
  const ctx = new OfflineAudioContext({
    numberOfChannels: CHANNELS,
    length: Math.max(1, Math.round((durationMs / 1000) * SAMPLE_RATE)),
    sampleRate: SAMPLE_RATE,
  })
  const decode = async (bytes: Uint8Array, what: string) => {
    try {
      return await decodeTake(ctx, bytes)
    } catch {
      throw new Error(`Couldn't decode ${what}.`)
    }
  }
  const fileOf = (sha256: string) => {
    const bytes = scene.files.get(sha256)
    if (!bytes) throw new Error("Part of the scene is missing.")
    return bytes
  }
  const [voice, noVoice] = await Promise.all([
    decode(fileOf(manifest.media.voice.sha256), "the scene's voice track"),
    decode(fileOf(manifest.media.noVoice.sha256), "the scene's background track"),
  ])
  const takes = new Map<string, AudioBuffer>()
  await Promise.all(
    mix.takes.map(async ({ sha256 }) => {
      const bytes = getTake(sha256)
      if (!bytes) return
      try {
        takes.set(sha256, await decodeTake(ctx, bytes))
      } catch (e) {
        console.warn("Couldn't decode a take", e)
      }
    }),
  )
  const missingTakes = mix.takes.filter((take) => !takes.has(take.sha256)).length
  const mixed = await mixOffline(ctx, revealLayers(mix, { voice, noVoice }, (sha256) => takes.get(sha256)))
  return { mixed, missingTakes }
}

