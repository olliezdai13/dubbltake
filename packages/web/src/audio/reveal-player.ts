/**
 * Plays the reveal: the no-voice stem, the original voice for roles nobody
 * voices, and everyone's takes, on the host's clock so every player hears the
 * same moment. What plays is worked out by revealMix, and when, by
 * RevealCoordinator, both in the shared package; this only turns it into audio
 * (revealLayers, shared with the downloaded dub). No UI here: any front end can
 * drive it.
 */

import type { RevealEngine, RevealMix, RevealOutcome, SharedPlayback } from "@dubbltake/shared"
import { audioError, audioLog, describeContext } from "./audio-log"
import { decodeTake } from "./encode-take"
import { withTimeout } from "./timeout"
import { revealLayers } from "./reveal-layers"
import type { AudioLayer, ScenePlayer } from "./scene-player"

export interface RevealSceneAudio {
  voice: AudioBuffer
  noVoice: AudioBuffer
  durationSec: number
}

/**
 * How long to give the browser to start audio before deciding it wants a
 * click first. Safari on iPhone can take over a second to resume.
 */
const AUTOPLAY_CHECK_MS = 2000
/** A take decodes in well under this; past it, the line plays silent. */
const TAKE_DECODE_TIMEOUT_MS = 15_000

export class RevealPlayer implements RevealEngine<AudioLayer[]> {
  /** Decoded takes by sha256. A take's file never changes, so it's decoded once. */
  private readonly decoded = new Map<string, Promise<AudioBuffer>>()
  private readonly ctx: AudioContext
  private readonly player: ScenePlayer
  private readonly scene: RevealSceneAudio

  constructor(ctx: AudioContext, player: ScenePlayer, scene: RevealSceneAudio) {
    this.ctx = ctx
    this.player = player
    this.scene = scene
  }

  /**
   * The audio layers for a mix, decoding takes as needed. Takes this player
   * doesn't have (yet) are left out, so their lines are silent; `missing`
   * counts them.
   */
  async prepare(mix: RevealMix, getTake: (sha256: string) => Uint8Array | undefined): Promise<{ layers: AudioLayer[]; missing: number }> {
    const decoded = new Map<string, AudioBuffer>()
    await Promise.all(
      mix.takes.map(async ({ sha256 }) => {
        const bytes = getTake(sha256)
        if (!bytes) return
        try {
          decoded.set(sha256, await this.decode(sha256, bytes))
        } catch (e) {
          audioError(`reveal: couldn't decode take ${sha256.slice(0, 8)}; its line plays silent`, e)
        }
      }),
    )
    const missing = mix.takes.filter((take) => !decoded.has(take.sha256)).length
    audioLog(`reveal: ready, ${decoded.size} of ${mix.takes.length} takes decoded`)
    return { layers: revealLayers(mix, this.scene, (sha256) => decoded.get(sha256)), missing }
  }

  /**
   * Plays the scene along a shared playback on the host's clock, from
   * wherever it is now: from the top during the drumroll, mid-scene for a
   * player who re-joined. Resolves "blocked" if the browser won't start
   * audio until the player clicks; call again from the click.
   */
  async play(layers: AudioLayer[], playback: SharedPlayback, hostNow: () => number): Promise<RevealOutcome> {
    audioLog(`reveal: starting, ${layers.length} layers`, describeContext(this.ctx))
    const resumed = this.ctx.resume().catch(() => {})
    await Promise.race([resumed, new Promise((resolve) => window.setTimeout(resolve, AUTOPLAY_CHECK_MS))])
    if (this.ctx.state !== "running") {
      audioError("reveal: blocked, the audio won't start until a tap", describeContext(this.ctx))
      return "blocked"
    }
    const range = { start: 0, end: this.scene.durationSec }
    try {
      const playing = await this.player.play(range, layers, { alignTo: () => (hostNow() - playback.startsAt) / 1000 })
      const outcome = await playing.finished
      audioLog(`reveal: playback ${outcome}`, describeContext(this.ctx))
      // Audio that stopped running part-way needs a tap, like audio that never started.
      return outcome === "stalled" ? "blocked" : outcome
    } catch (e) {
      // Whatever went wrong, a tap tries again, rather than the reveal sitting still.
      audioError("reveal: playback failed", e)
      return "blocked"
    }
  }

  stop(): void {
    this.player.stop()
  }

  /** From a click, so the browser lets the audio start. */
  unlock(): void {
    void this.ctx.resume().catch(() => {})
  }

  private decode(sha256: string, bytes: Uint8Array): Promise<AudioBuffer> {
    let buffer = this.decoded.get(sha256)
    if (!buffer) {
      // A take that won't decode in time plays silent rather than hold the reveal up.
      buffer = withTimeout(decodeTake(this.ctx, bytes), TAKE_DECODE_TIMEOUT_MS, "Decoding a take")
      // A failure isn't kept, so it can be tried again.
      buffer.catch(() => this.decoded.delete(sha256))
      this.decoded.set(sha256, buffer)
    }
    return buffer
  }
}
