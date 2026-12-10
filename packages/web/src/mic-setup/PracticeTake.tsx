import { useEffect, useMemo, useRef, useState } from "react"
import { audioError } from "../audio/audio-log"
import { acquireMicContext, releaseMicContext } from "../audio/mic-context"
import { micErrorMessage } from "../audio/mic-recorder"
import { ScenePlayer } from "../audio/scene-player"
import { loadSyncOffsetMs } from "../audio/sync-offset"
import { TakeRecorder } from "../audio/take-recorder"
import { resumeOnGesture } from "../audio/unlock-on-gesture"
import { VoiceTimeline, type TimelineLane } from "../audio/VoiceTimeline"
import { loadVoiceLevel } from "../audio/voice-level"
import { Button, Icon } from "../ui"
import { PRACTICE_LINE, PRACTICE_MARK, PRACTICE_SCENE_SEC, PRACTICE_VIEW, PRACTICE_WINDOW, practiceCue, viewPercent } from "./practice-take"

/** Where the practice take is: ready, opening the mic, counting in and recording, playing it back, or stuck. */
export type PracticePhase =
  | { kind: "idle" }
  | { kind: "opening" }
  | { kind: "recording"; sceneTime: number }
  | { kind: "playing"; sceneTime: number }
  | { kind: "failed"; message: string }

/** A recorded practice take: the audio, and the scene time of its first sample. */
export interface PracticeRecording {
  buffer: AudioBuffer
  sceneStart: number
}

export interface PracticeTakeViewProps {
  phase: PracticePhase
  take: PracticeRecording | null
  onRecord: () => void
  onPlay: () => void
  onStop: () => void
}

/**
 * The practice take, drawn from its state alone so the styleguide can show
 * it: the take's timeline with the line's start and end marks, a 3-2-1 over
 * it while counting in, the marks lighting up while it's time to talk, and
 * the take's waveform once recorded, landing between the marks or not.
 */
export function PracticeTakeView({ phase, take, onRecord, onPlay, onStop }: PracticeTakeViewProps) {
  const lanes = useMemo<TimelineLane[]>(() => [{ label: "You", layers: take ? [{ buffer: take.buffer, sceneOffset: take.sceneStart }] : [] }], [take])
  const recording = phase.kind === "recording" || phase.kind === "opening"
  const busy = recording || phase.kind === "playing"
  const cue = phase.kind === "recording" ? practiceCue(phase.sceneTime) : phase.kind === "opening" ? practiceCue(0) : null
  const talking = cue?.kind === "talk"
  const playhead = phase.kind === "recording" || phase.kind === "playing" ? phase.sceneTime : null
  const left = viewPercent(PRACTICE_MARK.start)
  const width = viewPercent(PRACTICE_MARK.end) - left

  return (
    <div className={`mw-practice is-${phase.kind}`}>
      <VoiceTimeline
        window={PRACTICE_VIEW}
        lanes={lanes}
        marks={[PRACTICE_MARK]}
        playhead={playhead}
        overlay={
          <>
            {/* The line: talk from its start mark to its end mark. */}
            <div className={`mw-practice-line${talking ? " is-talk" : ""}`} style={{ left: `${left}%`, width: `${width}%` }} aria-hidden>
              {(talking || (!take && !busy)) && (
                <span className="mw-practice-mic">
                  <Icon name="mic" size={18} />
                </span>
              )}
            </div>
            {cue?.kind === "count" && (
              <span key={cue.n} className={`dt-display mw-practice-count${phase.kind === "opening" ? " is-waiting" : ""}`} aria-hidden>
                {cue.n}
              </span>
            )}
          </>
        }
      />
      <div className="mw-practice-controls">
        {busy ? (
          <Button variant="red" size="sm" icon="stop" onClick={onStop}>
            Stop
          </Button>
        ) : take ? (
          <>
            <Button variant="mint" size="sm" icon="play" onClick={onPlay}>
              Play
            </Button>
            <Button variant="ghost" size="sm" icon="record" onClick={onRecord}>
              Again
            </Button>
          </>
        ) : (
          <Button variant="red" size="sm" icon="record" onClick={onRecord}>
            Record
          </Button>
        )}
      </div>
      <p className="mw-sr" aria-live="polite">
        {phase.kind === "failed"
          ? phase.message
          : cue?.kind === "count"
            ? `${cue.n}`
            : talking
              ? "Talk now"
              : phase.kind === "playing"
                ? "Playing your take back"
                : ""}
      </p>
      {phase.kind === "failed" && <p className="mw-practice-error">{phase.message}</p>}
    </div>
  )
}

/** One go: the mic's shared context, and the player and recorder on it. */
interface Run {
  ctx: AudioContext
  player: ScenePlayer
  recorder: TakeRecorder
  stopUnlock: () => void
}

/**
 * The practice take with its audio: recorded by the same TakeRecorder as a
 * take in the game, at the player's saved volume and timing, over a silent
 * scene, then played straight back. The mic is on only while recording.
 */
export function PracticeTake() {
  const [phase, setPhase] = useState<PracticePhase>({ kind: "idle" })
  const [take, setTake] = useState<PracticeRecording | null>(null)
  const run = useRef<Run | null>(null)

  const endRun = (r: Run) => {
    if (run.current !== r) return
    run.current = null
    r.recorder.close()
    r.player.stop()
    r.stopUnlock()
    releaseMicContext(r.ctx)
  }
  // Must run in a click: the shared mic context is resumed in it, as Safari needs.
  const startRun = (): Run => {
    if (run.current) endRun(run.current)
    const ctx = acquireMicContext()
    const player = new ScenePlayer(ctx, null, { followMix: true })
    const r = { ctx, player, recorder: new TakeRecorder(ctx, player), stopUnlock: resumeOnGesture(ctx) }
    run.current = r
    return r
  }
  useEffect(
    () => () => {
      if (run.current) endRun(run.current)
    },
    [],
  )

  const fail = (r: Run, e: unknown) => {
    audioError("practice take: failed", e)
    if (run.current !== r) return
    setPhase({ kind: "failed", message: e instanceof DOMException ? micErrorMessage(e) : e instanceof Error ? e.message : "Couldn't record." })
  }

  const playOn = async (r: Run, recording: PracticeRecording) => {
    const range = { start: recording.sceneStart, end: recording.sceneStart + recording.buffer.duration }
    const playback = await r.player.play(range, [{ buffer: recording.buffer, sceneOffset: recording.sceneStart }], {
      onProgress: (sceneTime) => run.current === r && setPhase({ kind: "playing", sceneTime }),
    })
    await playback.finished
  }

  const record = async () => {
    const r = startRun()
    setTake(null)
    setPhase({ kind: "opening" })
    try {
      const silence = r.ctx.createBuffer(1, Math.ceil(PRACTICE_SCENE_SEC * r.ctx.sampleRate), r.ctx.sampleRate)
      const recorded = await r.recorder.record(
        PRACTICE_LINE,
        { noVoice: silence, voice: silence, durationSec: PRACTICE_SCENE_SEC },
        {
          window: PRACTICE_WINDOW,
          manualOffsetMs: loadSyncOffsetMs(),
          voiceLevel: loadVoiceLevel(),
          onProgress: (sceneTime) => run.current === r && setPhase({ kind: "recording", sceneTime }),
        },
      )
      if (run.current !== r) return
      if (recorded) {
        const recording = { buffer: recorded.buffer, sceneStart: recorded.sceneStart }
        setTake(recording)
        await playOn(r, recording)
      }
      if (run.current === r) setPhase({ kind: "idle" })
    } catch (e) {
      fail(r, e)
    } finally {
      endRun(r)
    }
  }

  const play = async () => {
    if (!take) return
    const r = startRun()
    try {
      await playOn(r, take)
      if (run.current === r) setPhase({ kind: "idle" })
    } catch (e) {
      fail(r, e)
    } finally {
      endRun(r)
    }
  }

  const stop = () => {
    const r = run.current
    if (!r) return
    // A take stopped part-way is thrown away; playback just stops.
    r.recorder.cancel()
    r.player.stop()
    endRun(r)
    setPhase({ kind: "idle" })
  }

  return <PracticeTakeView phase={phase} take={take} onRecord={() => void record()} onPlay={() => void play()} onStop={stop} />
}
