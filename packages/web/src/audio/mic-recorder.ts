/**
 * Mic capture on the AudioContext clock, for one take: open() asks for the mic,
 * start() / stop() bracket the capture, and close() releases the mic so the
 * browser's mic indicator goes off.
 */

import { audioError, audioLog, describeContext } from "./audio-log"
import { prepareMicSession } from "./audio-session"
import { micDeviceConstraint } from "./mic-device"
import workletUrl from "./mic-recorder-worklet.js?url&no-inline"
import { settleWithin, withTimeout } from "./timeout"
import type { RecordedChunk } from "./trim-recording"

/** Loading the capture worklet shouldn't take anywhere near this. */
const WORKLET_LOAD_MS = 10_000
/**
 * The worklet answers "stop" within a render quantum or two. If it hasn't
 * in this long (Safari can stop running it when the AudioContext is
 * interrupted), stop with what has arrived.
 */
const STOP_REPLY_MS = 1500

/** The capture worklet, loaded once per AudioContext however many takes open a mic. */
const workletLoads = new WeakMap<BaseAudioContext, Promise<void>>()

function loadWorklet(ctx: AudioContext): Promise<void> {
  let load = workletLoads.get(ctx)
  if (!load) {
    load = withTimeout(ctx.audioWorklet.addModule(workletUrl), WORKLET_LOAD_MS, "Loading the mic worklet")
    // A failed load can be tried again.
    load.catch(() => workletLoads.delete(ctx))
    workletLoads.set(ctx, load)
  }
  return load
}

/**
 * getUserMedia, with a clear error where the browser has none: every
 * browser leaves navigator.mediaDevices out on a page that isn't https (or
 * localhost), such as a dev server opened from a phone by its LAN address.
 * Sets the audio session up for recording first (audio-session.ts).
 */
export async function openMicStream(constraints: MediaStreamConstraints): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("The microphone only works on a secure (https) page.")
  prepareMicSession()
  audioLog("mic: asking for it")
  try {
    const stream = await navigator.mediaDevices.getUserMedia(constraints)
    const track = stream.getAudioTracks()[0]
    audioLog("mic: open", track?.label, track?.getSettings())
    track?.addEventListener("ended", () => audioError("mic: the track ended by itself (taken by another app, or the page was interrupted)"))
    track?.addEventListener("mute", () => audioLog("mic: the track went muted"))
    track?.addEventListener("unmute", () => audioLog("mic: the track unmuted"))
    return stream
  } catch (e) {
    audioError("mic: couldn't open", e)
    throw e
  }
}

/**
 * Gets the browser's mic permission prompt out of the way early, when a
 * player creates or joins a room, rather than on their first Record. Opens
 * the mic and releases it straight away; skipped when the browser says it's
 * already allowed or blocked. Never throws: if the player says no, the desk
 * explains when they press Record.
 */
export async function askForMicEarly(): Promise<MicPermissionResult> {
  if (!navigator.mediaDevices?.getUserMedia) return "unsupported"
  try {
    const status = await navigator.permissions?.query({ name: "microphone" as PermissionName })
    if (status && status.state !== "prompt") return status.state === "granted" ? "already-granted" : "already-denied"
  } catch {
    // Some browsers can't say for the mic: ask anyway.
  }
  try {
    releaseMicStream(await openMicStream({ audio: true }))
    audioLog("mic: permission asked early, and released")
    return "granted"
  } catch (e) {
    audioLog("mic: early permission not given", e)
    return "denied"
  }
}

/** How askForMicEarly went. */
export type MicPermissionResult = "granted" | "denied" | "already-granted" | "already-denied" | "unsupported"

/** Stops a stream from openMicStream, so the mic indicator goes off. Safe to call twice. */
export function releaseMicStream(stream: MediaStream): void {
  for (const track of stream.getTracks()) track.stop()
}

/** A short reason the mic didn't open, for the mic calibration. */
export function micErrorMessage(e: unknown): string {
  if (e instanceof DOMException && e.name === "NotAllowedError") return "Mic access was blocked."
  if (e instanceof DOMException && e.name === "NotFoundError") return "No mic found."
  if (!window.isSecureContext) return "The mic needs a secure (https) page."
  return "Couldn't open the mic."
}

export class MicRecorder {
  private chunks: RecordedChunk[] = []
  private firstChunk: (() => void) | null = null
  private onStopped: (() => void) | null = null
  private readonly ctx: AudioContext
  private readonly stream: MediaStream
  private readonly node: AudioWorkletNode
  private readonly source: MediaStreamAudioSourceNode

  private constructor(ctx: AudioContext, stream: MediaStream, node: AudioWorkletNode) {
    this.ctx = ctx
    this.stream = stream
    this.node = node
    node.port.onmessage = (event: MessageEvent) => {
      const data = event.data
      if (data.type === "chunk") {
        if (this.chunks.length === 0) audioLog("mic: first samples arrived", describeContext(ctx))
        this.chunks.push({ startFrame: data.startFrame, samples: data.samples })
        this.firstChunk?.()
        this.firstChunk = null
      }
      if (data.type === "stopped") this.onStopped?.()
    }
    node.onprocessorerror = (event) => audioError("mic: the capture worklet failed", event)
    this.source = ctx.createMediaStreamSource(stream)
    this.source.connect(node)
    // Outputs silence, but a node connected to the destination is guaranteed to be processed.
    node.connect(ctx.destination)
  }

  static async open(ctx: AudioContext): Promise<MicRecorder> {
    // Browser voice processing would smear timing and fight the music bed.
    // Plain values are only preferences, so a browser that ignores some (Safari) still opens the mic,
    // and an unplugged chosen mic (mic-device.ts) falls back to the default.
    const stream = await openMicStream({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, ...micDeviceConstraint() },
    })
    try {
      await loadWorklet(ctx)
      const recorder = new MicRecorder(ctx, stream, new AudioWorkletNode(ctx, "mic-capture"))
      audioLog("mic: recorder ready", describeContext(ctx))
      return recorder
    } catch (e) {
      audioError("mic: couldn't set up the recorder", e)
      releaseMicStream(stream)
      throw e
    }
  }

  /** Reported mic input latency in seconds, if the browser knows it (Chrome does, Firefox may not). */
  get inputLatency(): number {
    const settings = this.stream.getAudioTracks()[0]?.getSettings() as MediaTrackSettings & { latency?: number }
    return settings?.latency ?? 0
  }

  /** The mic track's state, for the console trail: whether it's live, and muted by the system. */
  describeTrack(): string {
    const track = this.stream.getAudioTracks()[0]
    return track ? `track ${track.readyState}${track.muted ? ", muted" : ""}${track.enabled ? "" : ", disabled"}` : "no track"
  }

  get deviceLabel(): string {
    return this.stream.getAudioTracks()[0]?.label ?? "unknown"
  }

  /** An analyser on the mic's input, for a level meter. Disconnected by close(). */
  meter(): AnalyserNode {
    const analyser = this.ctx.createAnalyser()
    analyser.fftSize = 1024
    this.source.connect(analyser)
    // Safari only runs nodes that lead to the speakers, so the meter goes there through silence.
    const silence = this.ctx.createGain()
    silence.gain.value = 0
    analyser.connect(silence).connect(this.ctx.destination)
    return analyser
  }

  /** Resolves once the capture started by start() has delivered audio. */
  firstSamples(): Promise<void> {
    if (this.chunks.length > 0) return Promise.resolve()
    return new Promise((resolve) => {
      const before = this.firstChunk
      this.firstChunk = () => {
        before?.()
        resolve()
      }
    })
  }

  start(): void {
    this.chunks = []
    this.node.port.postMessage("start")
    audioLog("mic: capture started", describeContext(this.ctx))
  }

  /**
   * Resolves with every chunk captured since start(). Never hangs: if the
   * worklet doesn't answer, it resolves with the chunks that came.
   */
  async stop(): Promise<RecordedChunk[]> {
    const replied = new Promise<void>((resolve) => {
      this.onStopped = () => {
        this.onStopped = null
        resolve()
      }
      this.node.port.postMessage("stop")
    })
    const { timedOut } = await settleWithin(replied, STOP_REPLY_MS, () => undefined)
    this.onStopped = null
    const frames = this.chunks.reduce((sum, c) => sum + c.samples.length, 0)
    if (timedOut) audioError(`mic: the worklet didn't answer stop; using the ${this.chunks.length} chunks that came`, describeContext(this.ctx))
    audioLog(`mic: capture stopped, ${frames} frames in ${this.chunks.length} chunks`, describeContext(this.ctx))
    return this.chunks
  }

  /** Releases the mic. The recorder can't be used after this. */
  close(): void {
    this.node.port.onmessage = null
    this.source.disconnect()
    this.node.disconnect()
    releaseMicStream(this.stream)
    audioLog("mic: released")
  }
}
