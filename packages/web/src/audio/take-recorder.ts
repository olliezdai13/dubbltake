/**
 * Records one take of a clip: the mic starts capturing first and warms up, then
 * the lead-in (silence first if the scene can't give it all) played over the
 * scene, capture through to the tail, then trimming on the AudioContext clock
 * with latency compensation. Capture runs from before the lead-in because some
 * mics (phones especially) take a moment to deliver steady audio, and only the
 * frames the take keeps are cut out afterwards. Shared by the scene editor and
 * the game's dubbing screen.
 *
 * The mic is opened for each take, as it starts, and released as soon as the
 * take ends, however it ends: it's live only while a take is being recorded.
 *
 * A take in progress can end two ways besides finishing normally:
 * - cancel(): the take is thrown away.
 * - finishEarly(): recording stops now and keeps what it has, for a player
 *   who presses Done after saying their line, or when the dubbing time runs
 *   out part-way through a line.
 */

import type { SceneClip } from "@dubbltake/shared"
import { audioError, audioLog, describeContext } from "./audio-log"
import { MicRecorder } from "./mic-recorder"
import { unlessAborted } from "./timeout"
import { AudioPausedError, type AudioLayer, type ScenePlayer } from "./scene-player"
import { EDGE_FADE_SEC, peakDb, planTake, takeFrames, type RecordingWindow } from "./recording-window"
import { applyEdgeFades, trimRecording, type RecordedChunk } from "./trim-recording"
import { applyVoiceLevel } from "./voice-level"

/** The audio a take is recorded over. */
export interface TakeScene {
  noVoice: AudioBuffer
  voice: AudioBuffer
  durationSec: number
}

/** What the player should be shown while a take is under way. */
export type TakeStage =
  /**
   * Mic is capturing; before clipStart the player hears the lead-in, which
   * near the scene's start begins with silence (onProgress reports scene
   * times below 0 through it).
   */
  | { kind: "recording"; clipStart: number }

export interface RecordOptions {
  window: RecordingWindow
  /** Added to the reported latencies. Positive if dubs play back late. */
  manualOffsetMs?: number
  /** The player's voice level (voice-level.ts), applied to the take. 1 if left out. */
  voiceLevel?: number
  onStage?: (stage: TakeStage) => void
  /** Called every animation frame with the scene time being heard and the video's drift from it. */
  onProgress?: (sceneTime: number, driftSec: number) => void
}

/**
 * A recorded take. startMs and endMs are the clip's times when it was
 * recorded; the take itself can start a little before (the kept part of the
 * lead-in) and run past the end (the tail).
 */
export interface Take {
  buffer: AudioBuffer
  /** Scene time of the buffer's first sample, in seconds. */
  sceneStart: number
  startMs: number
  endMs: number
  peakDb: number
  /** False if recording was cut short by finishEarly(). */
  complete: boolean
}

type Ending = "cancel" | "finish-early"

interface TakeInProgress {
  ending: Ending | null
  /** AudioContext time finishEarly() was called. */
  endedAt: number
  /** Wakes the mic warm-up early. */
  abort: AbortController
}

/** The part of a mic the recorder uses. MicRecorder in the browser; tests pass a fake. */
export interface TakeMic {
  readonly inputLatency: number
  readonly deviceLabel: string
  start(): void
  /** Resolves once captured audio is arriving, if the mic can tell. */
  firstSamples?(): Promise<void>
  stop(): Promise<RecordedChunk[]>
  close(): void
}

/** Opens a mic for one take, asking for permission if needed. */
export type OpenMic = (ctx: AudioContext) => Promise<TakeMic>

/** What the recorder needs of the scene player. */
export type TakePlayer = Pick<ScenePlayer, "play" | "stop" | "outputLatency">

/** Longest the mic gets to start delivering audio before the take goes on without it. */
const MIC_WARMUP_MAX_MS = 1500

/** Extra capture after playback, beyond the latency, so the last of the line makes it back through the mic. */
const CAPTURE_SLACK_SEC = 0.1

export class TakeRecorder {
  /** The mic of the take in progress, while it's open. */
  private mic: TakeMic | null = null
  private lastMic: { deviceLabel: string; inputLatency: number } | null = null
  private current: TakeInProgress | null = null
  private readonly ctx: AudioContext
  private readonly player: TakePlayer
  private readonly openMic: OpenMic

  constructor(ctx: AudioContext, player: TakePlayer, openMic: OpenMic = (c) => MicRecorder.open(c)) {
    this.ctx = ctx
    this.player = player
    this.openMic = openMic
  }

  /**
   * The mic used for the latest take, or null before the first one opened.
   * Kept after the mic is released, for showing which device was used.
   */
  get micInfo(): { deviceLabel: string; inputLatency: number } | null {
    return this.lastMic
  }

  /** Whether the mic is open right now. Only while a take is under way. */
  get micOpen(): boolean {
    return this.mic !== null
  }

  get recording(): boolean {
    return this.current !== null
  }

  /**
   * Records one take. Resolves with null if it was cancelled, or cut short
   * before anything worth keeping was recorded.
   */
  async record(clip: Pick<SceneClip, "startMs" | "endMs">, scene: TakeScene, options: RecordOptions): Promise<Take | null> {
    if (this.current) throw new Error("Already recording a take.")
    const take: TakeInProgress = { ending: null, endedAt: 0, abort: new AbortController() }
    this.current = take
    const { ctx, player } = this
    let micRunning: TakeMic | null = null
    try {
      player.stop()
      audioLog("take: starting", describeContext(ctx))
      // Opened first, so any delay opening it comes before the lead-in, not during it.
      // Cancelling while the browser is still asking for the mic ends the take now; a mic that opens after is closed.
      let mic: TakeMic
      try {
        mic = await unlessAborted(this.openMic(ctx), take.abort.signal, (late) => late.close())
      } catch (e) {
        if (take.ending) return null
        throw e
      }
      this.mic = mic
      this.lastMic = { deviceLabel: mic.deviceLabel, inputLatency: mic.inputLatency }
      if (take.ending) return null

      const plan = planTake(clip, scene.durationSec, options.window)

      // Capture starts now and runs through the lead-in, so a mic that is
      // slow to get going has warmed up by the time the take's frames come.
      mic.start()
      micRunning = mic
      if (mic.firstSamples) {
        const warm = await Promise.race([
          mic.firstSamples().then(() => true),
          sleep(MIC_WARMUP_MAX_MS, take.abort.signal).then(() => false),
        ])
        if (take.ending) return null
        if (!warm) audioError(`take: no mic audio after ${MIC_WARMUP_MAX_MS} ms; going on`)
      }


      const layers: AudioLayer[] = [{ buffer: scene.noVoice, sceneOffset: 0 }]
      if (plan.cue) layers.push({ buffer: scene.voice, sceneOffset: 0, from: plan.cue.start, to: plan.cue.end })

      options.onStage?.({ kind: "recording", clipStart: plan.clipStart })
      // The silent part of the lead-in (a line near the scene's start) is part
      // of the scheduled playback, so the video seeks and waits now, not
      // after the silence, right as the line comes.
      const playback = await player.play(plan.range, layers, { onProgress: options.onProgress, delaySec: plan.silentSec })
      audioLog("take: playback scheduled", describeContext(ctx))
      // Read latency now: it can change if the output device changes.
      const latency = player.outputLatency + mic.inputLatency + (options.manualOffsetMs ?? 0) / 1000
      const reason = await playback.finished
      // The audio stopped running part-way: no good take, and the player should hear why.
      if (reason === "stalled") throw new AudioPausedError()
      audioLog(`take: playback ${reason}${take.ending ? ` (${take.ending})` : ""}`, describeContext(ctx))

      // Anything else stopping the player (another playback) counts as a cancel.
      const ending: Ending | null = reason === "ended" ? null : (take.ending ?? "cancel")
      if (ending === "cancel") return null
      await sleep((Math.max(0, latency) + CAPTURE_SLACK_SEC) * 1000)
      micRunning = null
      const chunks = await mic.stop()

      const endSceneTime = ending === "finish-early" ? plan.range.start + (take.endedAt - playback.startAt) : plan.range.end
      const rate = ctx.sampleRate
      const { fromFrame, frameCount } = takeFrames(plan, playback.startAt, latency, rate, endSceneTime)
      if (frameCount <= 0) {
        audioError("take: nothing to keep", { fromFrame, frameCount })
        return null
      }
      const samples = trimRecording(chunks, fromFrame, frameCount)
      applyVoiceLevel(samples, options.voiceLevel ?? 1)
      applyEdgeFades(samples, EDGE_FADE_SEC * rate)
      const buffer = ctx.createBuffer(1, samples.length, rate)
      buffer.copyToChannel(samples, 0)
      audioLog(`take: recorded ${(samples.length / rate).toFixed(2)} s, peak ${peakDb(samples).toFixed(1)} dB`)
      return {
        buffer,
        sceneStart: plan.takeStart,
        startMs: clip.startMs,
        endMs: clip.endMs,
        peakDb: peakDb(samples),
        complete: ending === null,
      }
    } catch (e) {
      audioError("take: failed", e)
      throw e
    } finally {
      // Cancelled, or something went wrong part-way. stop() never hangs, and the take ends whatever it does.
      if (micRunning) await micRunning.stop().catch(() => [])
      this.releaseMic()
      this.current = null
      audioLog("take: over, mic released")
    }
  }

  /** Throws the take in progress away. */
  cancel(): void {
    this.end("cancel")
  }

  /** Stops the take in progress now, keeping what was recorded so far. */
  finishEarly(): void {
    this.end("finish-early")
  }

  close(): void {
    this.cancel()
    this.releaseMic()
  }

  private releaseMic(): void {
    this.mic?.close()
    this.mic = null
  }

  private end(ending: Ending): void {
    const take = this.current
    if (!take || take.ending) return
    take.ending = ending
    take.endedAt = this.ctx.currentTime
    take.abort.abort()
    this.player.stop()
  }
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve()
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer)
        resolve()
      },
      { once: true },
    )
  })
}
