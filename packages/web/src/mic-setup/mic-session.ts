/**
 * The mic setup wizard's audio (MicWizard.tsx): the visit's shared mic
 * AudioContext (audio/mic-context.ts) and one raw mic, opened when the
 * player picks speakers or headphones and released at the summary or when
 * the wizard closes. Each step captures on it in
 * turn: the room's quiet, the player counting, then the sync clicks. Nothing
 * it records is kept.
 */

import { audioLog, describeContext } from "../audio/audio-log"
import { acquireMicContext, releaseMicContext } from "../audio/mic-context"
import { checkVoice, micHeard, noiseFloorDb, rmsDb, type VoiceCheck } from "../audio/mic-check"
import { MicRecorder } from "../audio/mic-recorder"
import { measureClapOffset, measureSyncOffset } from "../audio/sync-measure"
import { settleWithin } from "../audio/timeout"
import { trimRecording } from "../audio/trim-recording"
import { resumeOnGesture } from "../audio/unlock-on-gesture"
import { runLevelMeter } from "../audio/level-meter"
import { loadVoiceLevel } from "../audio/voice-level"
import { cleanDeviceLabel } from "./wizard-model"

/** The mic check listens to the room for this long. */
const ROOM_MS = 1200
/** The player gets this long to count. */
const VOICE_MS = 3600
const CONTEXT_START_MS = 1000
const MIC_WARMUP_MS = 500
/**
 * How long the mic check waits for the mic to send any sound at all. A
 * phone's mic can send pure silence for a moment after it opens (takes
 * cover this with their lead-in), so silence right after opening doesn't
 * mean the mic is off.
 */
const MIC_ALIVE_MS = 3000
/** How often it looks while waiting. */
const MIC_ALIVE_POLL_MS = 50

/** Thrown when the session was closed under a step. Steps just stop. */
export class SessionClosed extends Error {}

export class MicSession {
  private readonly ctx: AudioContext
  private readonly stopUnlock: () => void
  private mic: MicRecorder | null = null
  private closed = false
  private wake: (() => void) | null = null
  private stopMeter = () => {}
  /** The room's quiet, from the mic check. */
  private noiseDb = -Infinity

  /** Call in the click that starts it: the AudioContext is resumed there, as Safari needs. */
  constructor() {
    this.ctx = acquireMicContext()
    this.stopUnlock = resumeOnGesture(this.ctx)
  }

  get isClosed(): boolean {
    return this.closed
  }

  private check() {
    if (this.closed) throw new SessionClosed()
  }

  /** Opens the mic and makes sure the sound is running. Returns the mic's name. Throws the browser's error if it won't open. */
  async open(): Promise<string> {
    audioLog("mic setup: opening", describeContext(this.ctx))
    const mic = await MicRecorder.open(this.ctx)
    if (this.closed) {
      mic.close()
      throw new SessionClosed()
    }
    this.mic = mic
    const { value: running } = await settleWithin(
      this.ctx.resume().then(
        () => this.ctx.state === "running",
        () => false,
      ),
      CONTEXT_START_MS,
      () => false,
    )
    this.check()
    if (!running) throw new Error("The browser paused the sound. Press Try again.")
    return cleanDeviceLabel(mic.deviceLabel)
  }

  /** Feeds `onValue` the mic's level, as takes will have it, until the session closes or this is called again. */
  meter(onValue: (position: number) => void): void {
    this.stopMeter()
    if (this.mic) this.stopMeter = runLevelMeter(this.mic.meter(), loadVoiceLevel, onValue)
  }

  /** Captures `ms` of mic audio. `onStart` runs once the mic is delivering. */
  private async capture(ms: number, onStart?: () => void): Promise<Float32Array> {
    const mic = this.mic
    if (!mic) throw new Error("The mic isn't open.")
    mic.start()
    await settleWithin(mic.firstSamples(), MIC_WARMUP_MS, () => undefined)
    this.check()
    onStart?.()
    await new Promise<void>((resolve) => {
      const timer = window.setTimeout(resolve, ms)
      this.wake = () => {
        window.clearTimeout(timer)
        resolve()
      }
    })
    this.wake = null
    const chunks = await mic.stop()
    this.check()
    if (chunks.length === 0) return new Float32Array(0)
    const first = chunks[0]
    const last = chunks[chunks.length - 1]
    return trimRecording(chunks, first.startFrame, last.startFrame + last.samples.length - first.startFrame)
  }

  /** Listens to the room: false if the mic sends no sound at all. Also learns the room's quiet. */
  async listenToRoom(): Promise<boolean> {
    if (!(await this.waitForSound())) {
      audioLog(`mic setup: no sound in ${MIC_ALIVE_MS} ms, ${this.mic?.describeTrack()}`, describeContext(this.ctx))
      return false
    }
    const room = await this.capture(ROOM_MS)
    audioLog(`mic setup: room at ${rmsDb(room).toFixed(1)} dB`, describeContext(this.ctx))
    if (!micHeard(room)) return false
    this.noiseDb = noiseFloorDb(room, this.ctx.sampleRate)
    return true
  }

  /** Waits until the mic sends any sound, as the level meter hears it. False if none comes in time. */
  private async waitForSound(): Promise<boolean> {
    const mic = this.mic
    if (!mic) throw new Error("The mic isn't open.")
    const analyser = mic.meter()
    const frame = new Float32Array(analyser.fftSize)
    const startedAt = performance.now()
    try {
      while (performance.now() - startedAt < MIC_ALIVE_MS) {
        analyser.getFloatTimeDomainData(frame)
        if (micHeard(frame)) {
          audioLog(`mic setup: first sound after ${Math.round(performance.now() - startedAt)} ms`)
          return true
        }
        await new Promise((resolve) => window.setTimeout(resolve, MIC_ALIVE_POLL_MS))
        this.check()
      }
      return false
    } finally {
      analyser.disconnect()
    }
  }

  /** Records the player counting and works out their voice level. */
  async measureVoice(onStart: () => void): Promise<VoiceCheck> {
    const voice = checkVoice(await this.capture(VOICE_MS, onStart), this.ctx.sampleRate, this.noiseDb)
    if (voice.kind === "ok") audioLog(`mic setup: speech at ${voice.speechDb.toFixed(1)} dB, level ${voice.level.toFixed(2)}`)
    return voice
  }

  /** Plays the sync clicks and times them: the offset in ms, or null if they weren't clearly heard. */
  async measureSync(onClicks: (startInMs: number) => void): Promise<number | null> {
    const mic = this.mic
    if (!mic) throw new Error("The mic isn't open.")
    const ms = await measureSyncOffset(this.ctx, mic, () => this.closed, onClicks)
    this.check()
    return ms
  }

  /** Plays the clap-along beat and times the claps: the offset in ms, or null if they weren't steady. */
  async measureClaps(onBeats: (startInMs: number) => void): Promise<number | null> {
    const mic = this.mic
    if (!mic) throw new Error("The mic isn't open.")
    const ms = await measureClapOffset(this.ctx, mic, () => this.closed, onBeats)
    this.check()
    return ms
  }

  /** Releases the mic and the sound. Any step under way stops. */
  close(): void {
    if (this.closed) return
    this.closed = true
    this.stopMeter()
    this.wake?.()
    this.stopUnlock()
    this.mic?.close()
    releaseMicContext(this.ctx)
  }
}
