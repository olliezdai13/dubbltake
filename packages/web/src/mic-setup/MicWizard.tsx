import { useEffect, useEffectEvent, useId, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { analytics, type AnalyticsEvents } from "../analytics"
import { audioError } from "../audio/audio-log"
import { micErrorMessage } from "../audio/mic-recorder"
import { saveSyncOffsetMs } from "../audio/sync-offset"
import { saveVoiceLevel } from "../audio/voice-level"
import { CALIBRATION_CLICKS, CLAP_BEATS, DEFAULT_SYNC_OFFSET_MS } from "../audio/sync-offset"
import { MicTest } from "../room/MicTest"
import { MicSession, SessionClosed } from "./mic-session"
import { MicWizardView } from "./MicWizardView"
import { advance, COUNT_WORDS, redo, WIZARD_START, type Output, type WizardState } from "./wizard-model"

/** How long "Found your mic" shows before the volume step. */
const FOUND_MS = 900

export interface MicWizardProps {
  /** "Before your first game" after the tutorial, "Settings" from the cog. */
  kicker: string
  /** "Later" after the tutorial, "Cancel" from the cog. */
  leaveLabel: string
  source: MicSetupSource
  onClose: () => void
}

/** What opened the wizard: the tutorial on a first visit, the tutorial replayed, or the settings cog. */
export type MicSetupSource = AnalyticsEvents["mic_setup"]["source"]

/**
 * The mic setup wizard, as a dialog over the page. It opens after every run of
 * the tutorial and from the settings cog's Run mic setup. One mic session runs
 * from the player's speakers-or-headphones choice to the summary; leaving at
 * any point closes it, keeping whatever earlier steps already saved.
 */
export function MicWizard({ kicker, leaveLabel, source, onClose }: MicWizardProps) {
  const titleId = useId()
  const dialog = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<WizardState>(WIZARD_START)
  const [meter, setMeter] = useState(0)
  const [litWords, setLitWords] = useState(0)
  const [beats, setBeats] = useState(0)
  const session = useRef<MicSession | null>(null)
  const timers = useRef<number[]>([])
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  }, [onClose])

  /** Closes the wizard, noting how far the player got. */
  const finish = (result: "done" | "left") => {
    analytics.track("mic_setup", {
      source,
      result,
      step: state.step,
      output: state.output,
      sync: state.sync?.kind ?? null,
      latency_ms: state.sync?.kind === "measured" ? Math.round(state.sync.ms) : null,
    })
    close.current()
  }
  const leaveOnEscape = useEffectEvent(() => finish("left"))

  const clearTimers = () => {
    for (const t of timers.current) window.clearTimeout(t)
    timers.current = []
  }
  const later = (ms: number, run: () => void) => timers.current.push(window.setTimeout(run, ms))
  const endSession = () => {
    clearTimers()
    session.current?.close()
    session.current = null
    setMeter(0)
  }

  // Focus moves in on open and back where it was on close; Escape leaves. The mic goes off with it.
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialog.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && leaveOnEscape()
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("keydown", onKey)
      endSession()
      if (before?.isConnected) before.focus()
    }
  }, [])

  /** Runs a step's audio, sending a failure to that step's screen. */
  const guard = async (run: (s: MicSession) => Promise<void>, onFail?: () => void) => {
    const s = session.current
    if (!s) return
    try {
      await run(s)
    } catch (e) {
      if (e instanceof SessionClosed || s.isClosed) return
      audioError("mic setup: failed", e)
      const message = e instanceof DOMException ? micErrorMessage(e) : e instanceof Error ? e.message : "Something went wrong."
      setState((now) => ({ ...now, phase: "failed", error: message }))
      onFail?.()
    }
  }

  /** The mic check: opens the mic (a new session) and listens to the room. Must run in a click. */
  const checkMic = (output: Output) => {
    endSession()
    const s = new MicSession()
    session.current = s
    setState((now) => ({
      ...now,
      output,
      step: "mic",
      phase: "busy",
      device: null,
      error: null,
    }))
    void guard(async () => {
      const device = await s.open()
      setState((now) => ({ ...now, device }))
      s.meter(setMeter)
      if (!(await s.listenToRoom())) throw new Error("No sound is coming from your mic.")
      setState((now) => ({ ...now, phase: "result" }))
      later(FOUND_MS, () => setState((now) => advance(now)))
    })
  }

  const measureVolume = () => {
    setLitWords(0)
    setState((now) => ({ ...now, phase: "busy", error: null }))
    void guard(async (s) => {
      const voice = await s.measureVoice(() => COUNT_WORDS.forEach((w, i) => later(w.atMs, () => setLitWords(i + 1))))
      if (voice.kind === "no-speech") {
        setState((now) => ({ ...now, phase: "failed", error: null }))
        return
      }
      saveVoiceLevel(voice.level)
      setState((now) => ({
        ...now,
        phase: "result",
        volume: {
          level: voice.level,
          tooQuiet: voice.tooQuiet,
          clipping: voice.clipping,
        },
      }))
    })
  }

  /** On speakers, clicks heard back; on headphones, the player claps along to a beat. */
  const measureSync = () => {
    setBeats(0)
    setState((now) => ({ ...now, phase: "busy", error: null }))
    const headphones = state.output === "headphones"
    const sounds = headphones ? CLAP_BEATS : CALIBRATION_CLICKS
    const light = (startInMs: number) => sounds.forEach((at, i) => later(startInMs + at * 1000, () => setBeats(i + 1)))
    void guard(async (s) => {
      const ms = headphones ? await s.measureClaps(light) : await s.measureSync(light)
      if (ms === null) {
        setState((now) => ({ ...now, phase: "failed", error: null }))
        fallBackToTypical()
        return
      }
      saveSyncOffsetMs(ms)
      setState((now) => ({ ...now, phase: "result", sync: { kind: "measured", ms } }))
    }, fallBackToTypical)
  }

  /**
   * A failed sync falls back to the typical timing at once, so it holds
   * whether the player then skips, leaves, or tries again and fails again.
   * A later success replaces it.
   */
  const fallBackToTypical = () => {
    saveSyncOffsetMs(null)
    setState((now) => ({ ...now, sync: { kind: "typical", ms: DEFAULT_SYNC_OFFSET_MS } }))
  }

  /** On to the next screen. The mic goes off once there's nothing left to measure. */
  const next = () => {
    const after = advance(state)
    if (after.step === "done") endSession()
    setState(after)
  }

  const start = () => (state.step === "volume" ? measureVolume() : measureSync())
  /** The mic check reruns by itself; volume and sync go back to their Start screen, for the player to start when ready. */
  const retry = () => {
    if (state.step === "mic") return state.output && checkMic(state.output)
    clearTimers()
    setLitWords(0)
    setBeats(0)
    setState(redo)
  }
  /** From the summary, setup from the very start: the mic goes off until the player picks speakers or headphones again. */
  const restart = () => {
    endSession()
    setLitWords(0)
    setBeats(0)
    setState(WIZARD_START)
  }
  const skipSync = () => {
    endSession()
    setState((now) => ({
      // After a failure the typical timing stands; skipped without trying, the saved one does.
      ...advance({ ...now, sync: now.sync?.kind === "typical" ? now.sync : { kind: "skipped" } }),
    }))
  }

  return createPortal(
    <div className="mw-backdrop">
      <div className="mw-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} ref={dialog} tabIndex={-1}>
        <MicWizardView
          state={state}
          kicker={kicker}
          leaveLabel={leaveLabel}
          titleId={titleId}
          meter={meter}
          litWords={litWords}
          beats={beats}
          hearYourself={state.step === "done" ? <MicTest label="Record a line" /> : undefined}
          onChoose={checkMic}
          onStart={start}
          onNext={next}
          onRetry={retry}
          onSkip={skipSync}
          onLeave={() => finish("left")}
          onDone={() => finish("done")}
          onRestart={restart}
        />
      </div>
    </div>,
    document.body,
  )
}
