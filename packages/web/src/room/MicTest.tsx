import { useEffect, useRef, useState, type ReactNode } from "react"
import { audioError, audioLog, describeContext } from "../audio/audio-log"
import { acquireMicContext, releaseMicContext } from "../audio/mic-context"
import { MicRecorder, micErrorMessage } from "../audio/mic-recorder"
import { settleWithin } from "../audio/timeout"
import { applyEdgeFades, trimRecording } from "../audio/trim-recording"
import { resumeOnGesture } from "../audio/unlock-on-gesture"
import { loadVoiceLevel, onVoiceLevelChange, voiceLevelCurve } from "../audio/voice-level"
import { runLevelMeter } from "../audio/level-meter"
import { Button } from "../ui"
import { LevelMeter } from "./LevelMeter"

/** A test recording runs for this long at most, so the mic never stays on by accident. */
const RECORD_MS = 5000
/** How long the audio gets to start once the mic is open. */
const CONTEXT_START_MS = 1000
/** Longest the mic gets to start delivering audio. */
const MIC_WARMUP_MS = 500
/** Shorter than this, there's nothing worth playing back. */
const MIN_CLIP_SEC = 0.3
/** Fades on the clip's edges, so it doesn't click. */
const FADE_SEC = 0.01

type TestState =
  | { kind: "idle" }
  | { kind: "opening" }
  | { kind: "recording" }
  | { kind: "playing" }
  | { kind: "failed"; message: string }

/** What a test leaves behind: its audio context and, once recorded, the clip. */
interface Session {
  ctx: AudioContext
  stopUnlock: () => void
  mic: MicRecorder | null
  clip: AudioBuffer | null
  /** Stops the recording or playback in progress. */
  stop: (() => void) | null
}

/**
 * Test mic, in the settings cog: record a few seconds and hear it back at your
 * voice level (voice-level.ts, set by the mic calibration), changing live as
 * its slider moves. The mic opens the same way as for a take, so the test
 * sounds like your takes will. The mic is live only while recording, and goes
 * off after a few seconds, when you stop it, or when the cog closes. The clip
 * stays in this browser's memory until the cog closes.
 */
export function MicTest({
  disabled = false,
  onActiveChange,
  beside,
  label = "Test mic",
}: {
  disabled?: boolean
  /** The record button's label: "Test mic" in the cog. */
  label?: string
  onActiveChange?: (active: boolean) => void
  /** Shown beside the Test mic button, e.g. the cog's Run mic setup. */
  beside?: ReactNode
}) {
  const [test, setTest] = useState<TestState>({ kind: "idle" })
  const [hasClip, setHasClip] = useState(false)
  const [meter, setMeter] = useState(0)
  const session = useRef<Session | null>(null)

  const closeSession = () => {
    const s = session.current
    session.current = null
    if (!s) return
    s.stop?.()
    s.mic?.close()
    s.stopUnlock()
    releaseMicContext(s.ctx)
  }

  const play = (s: Session) => {
    if (!s.clip) return
    s.stop?.()
    void s.ctx.resume().catch(() => {})
    const { ctx } = s
    const source = ctx.createBufferSource()
    source.buffer = s.clip
    const analyser = ctx.createAnalyser()
    analyser.fftSize = 1024
    analyser.connect(ctx.destination)
    // The level is in the shaper's curve. A new shaper per change, as some browsers won't take a second curve.
    let shaper: WaveShaperNode | null = null
    const shapeAt = (value: number) => {
      const next = ctx.createWaveShaper()
      next.curve = voiceLevelCurve(value)
      source.connect(next)
      next.connect(analyser)
      if (shaper) {
        source.disconnect(shaper)
        shaper.disconnect()
      }
      shaper = next
    }
    shapeAt(loadVoiceLevel())
    const stopListening = onVoiceLevelChange(shapeAt)
    // The playback has the level applied already.
    const stopMeter = runLevelMeter(analyser, () => 1, setMeter)
    let done = false
    const finish = () => {
      if (done) return
      done = true
      stopListening()
      stopMeter()
      source.onended = null
      try {
        source.stop()
      } catch {
        // Already stopped.
      }
      source.disconnect()
      if (session.current === s) s.stop = null
    }
    source.onended = () => {
      finish()
      if (session.current === s) setTest({ kind: "idle" })
    }
    source.start()
    s.stop = finish
    setTest({ kind: "playing" })
  }

  const record = async () => {
    closeSession()
    setHasClip(false)
    setTest({ kind: "opening" })
    // The visit's shared mic context (mic-context.ts), resumed in the click, as Safari needs.
    const ctx = acquireMicContext()
    const s: Session = { ctx, stopUnlock: resumeOnGesture(ctx), mic: null, clip: null, stop: null }
    session.current = s
    const live = () => session.current === s
    try {
      audioLog("mic test: starting", describeContext(ctx))
      const mic = await MicRecorder.open(ctx)
      if (!live()) return mic.close()
      s.mic = mic
      const { value: running } = await settleWithin(ctx.resume().then(() => ctx.state === "running", () => false), CONTEXT_START_MS, () => false)
      if (!live()) return
      if (!running) throw new Error("The browser paused the sound. Tap to try again.")
      mic.start()
      await settleWithin(mic.firstSamples(), MIC_WARMUP_MS, () => undefined)
      if (!live()) return
      audioLog("mic test: recording", describeContext(ctx))
      // The mic as your takes will have it, with the voice level on.
      const stopMeter = runLevelMeter(mic.meter(), loadVoiceLevel, setMeter)
      setTest({ kind: "recording" })

      // Recording ends on Stop, or by itself after a few seconds.
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, RECORD_MS)
        s.stop = () => {
          window.clearTimeout(timer)
          resolve()
        }
      })
      stopMeter()
      s.stop = null
      const chunks = await mic.stop()
      mic.close()
      s.mic = null
      if (!live()) return

      if (chunks.length === 0) throw new Error("The mic heard nothing.")
      const first = chunks[0]
      const last = chunks[chunks.length - 1]
      const samples = trimRecording(chunks, first.startFrame, last.startFrame + last.samples.length - first.startFrame)
      if (samples.length < MIN_CLIP_SEC * ctx.sampleRate) {
        setTest({ kind: "idle" })
        return
      }
      applyEdgeFades(samples, FADE_SEC * ctx.sampleRate)
      const clip = ctx.createBuffer(1, samples.length, ctx.sampleRate)
      clip.copyToChannel(samples, 0)
      s.clip = clip
      setHasClip(true)
      audioLog(`mic test: recorded ${(samples.length / ctx.sampleRate).toFixed(2)} s`, describeContext(ctx))
      play(s)
    } catch (e) {
      audioError("mic test: failed", e)
      if (!live()) return
      closeSession()
      setTest({ kind: "failed", message: e instanceof DOMException ? micErrorMessage(e) : e instanceof Error ? e.message : "Couldn't open the mic." })
    }
  }

  const stop = () => {
    // Still waiting for the mic: give up on it (one that opens late is closed).
    if (test.kind === "opening") {
      closeSession()
      setTest({ kind: "idle" })
      return
    }
    session.current?.stop?.()
    if (test.kind === "playing") setTest({ kind: "idle" })
  }

  // The mic goes off, and the clip goes, with the cog.
  useEffect(() => () => closeSession(), [])

  const busy = test.kind === "opening" || test.kind === "recording"
  const playing = test.kind === "playing"
  const active = busy || playing
  useEffect(() => onActiveChange?.(active), [active, onActiveChange])
  return (
    <div className="dt-mic-test">
      <div className="dt-cog-row dt-mic-test-row">
        {busy || playing ? (
          <Button variant="red" size="sm" icon="stop" onClick={stop}>
            Stop
          </Button>
        ) : (
          <Button variant="ghost" size="sm" icon="record" disabled={disabled} onClick={() => void record()}>
            {label}
          </Button>
        )}
        {beside}
      </div>
      {active ? (
        <div className="dt-cog-row">
          <LevelMeter value={meter} label={playing ? "Playback level" : "Mic level"} playing={playing} />
        </div>
      ) : (
        hasClip && (
          <div className="dt-cog-row">
            <Button variant="ghost" size="sm" icon="play" onClick={() => session.current && play(session.current)}>
              Play back
            </Button>
          </div>
        )
      )}
      {test.kind === "recording" && <p className="dt-mic-cal-now">Say a line or two…</p>}
      {test.kind === "failed" && <p className="dt-cog-note">{test.message}</p>}
    </div>
  )
}
