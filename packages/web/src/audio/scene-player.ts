/**
 * Plays a time range of a scene: audio layers (stems, dubs) scheduled on the
 * Web Audio clock, with the <video> element slaved to it.
 *
 * Why the audio clock is in charge: stems and recorded dubs all live on the
 * same AudioContext clock as the mic capture, so they line up to the sample.
 * The video only has to stay within lip-sync tolerance, so it is steered
 * gently (playbackRate nudges, a hard seek only if it falls far behind).
 */

import { audioError, audioLog, describeContext } from "./audio-log"
import { layerSpan } from "./layer-span"
import { settleWithin, withTimeout } from "./timeout"
import { getChannelGain, onVolumeMixChange } from "./volume-mix"

export interface AudioLayer {
  buffer: AudioBuffer
  /** Scene time at which the buffer's first sample plays. Stems: 0. Dubs: the clip start. */
  sceneOffset: number
  /** Optionally limit this layer to part of the scene timeline. */
  from?: number
  to?: number
}

export interface PlayOptions {
  /** Play the video's own soundtrack (the original mix) instead of audio layers. */
  videoAudio?: boolean
  /** Called every animation frame with the scene time being heard and the video's drift from it. */
  onProgress?: (sceneTime: number, driftSec: number) => void
  /**
   * Follow an outside clock instead of starting as soon as possible: returns
   * the scene time that should be heard right now (negative before it
   * starts). Playback picks up from wherever that is, so players on one
   * shared clock hear the same moment. Audio layers only.
   */
  alignTo?: () => number
  /**
   * Silence before range.start, in seconds: playback is scheduled this much
   * later, with the video already seeked and waiting on its first frame.
   * onProgress counts up through it from range.start - delaySec. Audio
   * layers only, without alignTo.
   */
  delaySec?: number
}

/**
 * How a playback ended: the range finished, stop() was called, or the
 * AudioContext stopped running part-way and didn't come back (Safari on
 * iPhone "interrupts" it, and may only resume it from a tap).
 */
export type PlaybackEnd = "ended" | "stopped" | "stalled"

export interface Playback {
  /** AudioContext time at which range.start is scheduled into the audio graph. */
  readonly startAt: number
  readonly finished: Promise<PlaybackEnd>
}

/** play() found the audio paused by the browser, and it didn't start in time. A tap will start it. */
export class AudioPausedError extends Error {
  constructor() {
    super("The browser paused the sound. Tap to try again.")
    this.name = "AudioPausedError"
  }
}

/** Scheduling slack, so every layer and the mic are ready before the first sample. */
const LEAD_SEC = 0.2
/** Past this drift the video is seeked instead of nudged. */
const HARD_SYNC_SEC = 0.5
/** How long play() waits for a paused AudioContext to start. Safari can take a moment after an interruption. */
const RESUME_WAIT_MS = 3000
/** How long the audio may stop running mid-play before the playback gives up. */
const STALL_MS = 2500
/** How long a seek or the video's play() may take before going on without it. */
const SEEK_WAIT_MS = 3000
const VIDEO_PLAY_WAIT_MS = 5000
/** How often a video the browser refused to start is tried again. */
const VIDEO_RETRY_MS = 1000

export class ScenePlayer {
  private stopCurrent: (() => void) | null = null
  /** Wakes a play() still waiting for the audio to start, so stop() works then too. */
  private wakeWaiting: (() => void) | null = null
  /** Bumped by stop(), so a play() still setting up knows it was cancelled. */
  private generation = 0
  private readonly ctx: AudioContext
  /** Null for audio alone, like the mic setup's practice take: the clock and scheduling are the same. */
  private readonly video: HTMLVideoElement | null
  private readonly followMix: boolean

  /**
   * `followMix`: play at the player's Scene volume (audio/volume-mix.ts).
   * The game's screens do; tools like the scene editor play at full volume.
   */
  constructor(ctx: AudioContext, video: HTMLVideoElement | null, options: { followMix?: boolean } = {}) {
    this.ctx = ctx
    this.video = video
    this.followMix = options.followMix ?? false
  }

  /** Keeps `apply` on the Scene volume while a playback runs. Returns the unsubscribe. */
  private followScene(apply: (gain: number) => void): () => void {
    if (!this.followMix) return () => {}
    const update = () => apply(getChannelGain("scene"))
    update()
    return onVolumeMixChange(update)
  }

  /** Output latency in seconds: from scheduling a sample to it leaving the speakers. */
  get outputLatency(): number {
    return (this.ctx.baseLatency ?? 0) + (this.ctx.outputLatency ?? 0)
  }

  stop(): void {
    this.generation++
    this.wakeWaiting?.()
    this.stopCurrent?.()
  }

  async play(range: { start: number; end: number }, layers: AudioLayer[], options: PlayOptions = {}): Promise<Playback> {
    this.stop()
    const generation = this.generation
    const cancelled = () => generation !== this.generation
    const video = this.video
    if (video) {
      video.pause()
      video.playbackRate = 1
    }
    // resume() can wait indefinitely if the browser wants a tap first (Safari on iPhone, and after
    // an interruption there), so it's given a while, then play() gives up rather than hang.
    let wake!: () => void
    await new Promise<void>((resolve) => {
      wake = resolve
      this.wakeWaiting = wake
      this.ctx.resume().then(resolve, resolve)
      window.setTimeout(resolve, RESUME_WAIT_MS)
    })
    if (this.wakeWaiting === wake) this.wakeWaiting = null
    if (cancelled()) return { startAt: this.ctx.currentTime, finished: Promise.resolve("stopped") }
    if (this.ctx.state !== "running" && !options.videoAudio) {
      audioError("player: the audio didn't start", describeContext(this.ctx))
      throw new AudioPausedError()
    }
    // Following a clock, the video seeks to about where it will start; the steering below does the rest.
    if (video) await seek(video, options.alignTo ? clamp(options.alignTo() + LEAD_SEC, range.start, range.end) : range.start)
    if (cancelled()) return { startAt: this.ctx.currentTime, finished: Promise.resolve("stopped") }
    if (options.videoAudio) {
      if (!video) throw new Error("There's no video to play.")
      video.muted = false
      return this.playVideoOnly(video, range, options, cancelled)
    }
    if (video) video.muted = true

    const ctx = this.ctx
    // The scene time `start` is scheduled at startAt, and heard outputLatency later.
    let start = range.start
    const delay = options.alignTo ? 0 : Math.max(0, options.delaySec ?? 0)
    let startAt = ctx.currentTime + LEAD_SEC + delay
    if (options.alignTo) {
      // Scene time s is due to be heard at currentTime + (s - now), so it's scheduled outputLatency before that.
      const now = options.alignTo()
      start = Math.max(range.start, now + LEAD_SEC + this.outputLatency)
      startAt = ctx.currentTime + (start - now) - this.outputLatency
      if (start >= range.end) return { startAt, finished: Promise.resolve("ended") }
    }
    const out = ctx.createGain()
    out.connect(ctx.destination)
    const unfollow = this.followScene((gain) => out.gain.setTargetAtTime(gain, ctx.currentTime, 0.02))
    const sources = layers.flatMap((layer) => {
      const span = layerSpan(layer, start, range.end)
      if (!span) return []
      const source = ctx.createBufferSource()
      source.buffer = layer.buffer
      source.connect(out)
      source.start(startAt + (span.from - start), span.offset, span.duration)
      return [source]
    })

    // Start the video when the first sample is heard, then steer it.
    const heardAt = () => {
      const stamp = ctx.getOutputTimestamp?.()
      return stamp?.contextTime ?? ctx.currentTime - this.outputLatency
    }
    let videoTries = 0
    let lastVideoTry = 0
    const startVideo = () => {
      if (!video) return
      videoTries++
      lastVideoTry = performance.now()
      video.play().catch((e: unknown) => {
        if (videoTries <= 3) audioError(`player: the video didn't start (try ${videoTries})`, e)
      })
    }
    const videoStart = video === null ? 0 : window.setTimeout(startVideo, (startAt + this.outputLatency - ctx.currentTime) * 1000)
    audioLog(`player: playing ${start.toFixed(2)}-${range.end.toFixed(2)} s, ${sources.length} layers`, describeContext(ctx))
    let notRunningSince: number | null = null

    return this.run(startAt, (finish) => {
      // A context that stops running mid-play (Safari's "interrupted") would never reach the end.
      if (ctx.state !== "running") {
        notRunningSince ??= performance.now()
        if (performance.now() - notRunningSince > STALL_MS) {
          audioError("player: the audio stopped running mid-play", describeContext(ctx))
          return finish("stalled")
        }
      } else notRunningSince = null
      const sceneTime = start + Math.max(-delay, heardAt() - startAt)
      if (sceneTime >= range.end) return finish("ended")
      // The video should be going by now: try again now and then if the browser refused.
      let drift = 0
      if (video) {
        if (video.paused && videoTries > 0 && sceneTime > start + 0.5 && performance.now() - lastVideoTry > VIDEO_RETRY_MS) startVideo()
        drift = video.paused ? 0 : video.currentTime - sceneTime
        if (Math.abs(drift) > HARD_SYNC_SEC) video.currentTime = sceneTime
        else video.playbackRate = clamp(1 - drift * 2, 0.9, 1.1)
      }
      options.onProgress?.(sceneTime, drift)
    }, () => {
      window.clearTimeout(videoStart)
      unfollow()
      for (const source of sources) source.stop()
      out.disconnect()
    })
  }

  /** The original mix: just the video element, stopped at range.end. */
  private async playVideoOnly(
    video: HTMLVideoElement,
    range: { start: number; end: number },
    options: PlayOptions,
    cancelled: () => boolean,
  ): Promise<Playback> {
    const unfollow = this.followScene((gain) => (video.volume = gain))
    try {
      await withTimeout(video.play(), VIDEO_PLAY_WAIT_MS, "Starting the video")
    } catch (e) {
      audioError("player: the original didn't start", e)
      unfollow()
      video.pause()
      throw e
    }
    audioLog(`player: playing the original ${range.start.toFixed(2)}-${range.end.toFixed(2)} s`)
    if (cancelled()) {
      unfollow()
      video.pause()
      return { startAt: this.ctx.currentTime, finished: Promise.resolve("stopped") }
    }
    let pausedSince: number | null = null
    return this.run(this.ctx.currentTime, (finish) => {
      if (video.currentTime >= range.end) return finish("ended")
      // Paused by something else (Safari pauses media when the audio session is interrupted), it would never reach the end.
      if (video.paused) {
        pausedSince ??= performance.now()
        if (performance.now() - pausedSince > STALL_MS) {
          audioError("player: the original was paused by the browser")
          return finish("stalled")
        }
      } else pausedSince = null
      options.onProgress?.(video.currentTime, 0)
    }, unfollow)
  }

  /** Runs `tick` every animation frame until it calls finish() or stop() is called. */
  private run(
    startAt: number,
    tick: (finish: (reason: PlaybackEnd) => void) => void,
    cleanup: () => void = () => {},
  ): Playback {
    let frame = 0
    let done = false
    let resolve!: (reason: PlaybackEnd) => void
    const finished = new Promise<PlaybackEnd>((r) => (resolve = r))
    const finish = (reason: PlaybackEnd) => {
      if (done) return
      done = true
      cancelAnimationFrame(frame)
      cleanup()
      if (this.video) {
        this.video.pause()
        this.video.playbackRate = 1
        // Leave the native controls usable for scrubbing with sound.
        this.video.muted = false
      }
      if (this.stopCurrent === stopThis) this.stopCurrent = null
      resolve(reason)
    }
    const stopThis = () => finish("stopped")
    this.stopCurrent = stopThis
    const loop = () => {
      tick(finish)
      if (!done) frame = requestAnimationFrame(loop)
    }
    frame = requestAnimationFrame(loop)
    return { startAt, finished }
  }
}

/**
 * Seeks the video, waiting for it to land, but never for long: the audio
 * leads, and the steering catches the video up anyway.
 */
async function seek(video: HTMLVideoElement, time: number): Promise<void> {
  let abandoned = false
  const landed = new Promise<void>((resolve) => {
    if (Math.abs(video.currentTime - time) < 0.001 && video.readyState >= 2) return resolve()
    // Before its metadata, a video doesn't seek (and never fires "seeked"). Safari on
    // iPhone can get here, as it holds back preloading.
    if (video.readyState === HTMLMediaElement.HAVE_NOTHING) {
      video.addEventListener(
        "loadedmetadata",
        () => {
          // Too late: a later playback owns the video now.
          if (abandoned) return
          video.addEventListener("seeked", () => resolve(), { once: true })
          video.currentTime = time
        },
        { once: true },
      )
      return
    }
    video.addEventListener("seeked", () => resolve(), { once: true })
    video.currentTime = time
  })
  const { timedOut } = await settleWithin(landed, SEEK_WAIT_MS, () => undefined)
  abandoned = timedOut
  if (timedOut) audioError(`player: the video didn't seek to ${time.toFixed(2)} s (readyState ${video.readyState}); going on without it`)
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}
