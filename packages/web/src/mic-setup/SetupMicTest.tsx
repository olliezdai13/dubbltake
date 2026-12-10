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
import { TEST_LINE, TEST_MARK, TEST_SCENE_SEC, TEST_VIEW, TEST_WINDOW, micTestCue, viewPercent } from "./setup-mic-test"

/** Where the mic test is: ready, opening the mic, recording, playing it back, or stuck. */
export type MicTestPhase =
  | { kind: "idle" }
  | { kind: "opening" }
  | { kind: "recording"; sceneTime: number }
  | { kind: "playing"; sceneTime: number }
  | { kind: "failed"; message: string }

/** A recorded mic test: the audio, and the scene time of its first sample. */
export interface MicTestRecording {
  buffer: AudioBuffer
  sceneStart: number
}

export interface SetupMicTestViewProps {
  phase: MicTestPhase
  take: MicTestRecording | null
  onRecord: () => void
  onPlay: () => void
  onStop: () => void
}

/**
 * The mic test, drawn from its state alone so the styleguide can show
 * it: the take's timeline with the line's start and end marks, the marks
 * lighting up while it's time to talk, and the take's waveform once
 * recorded, landing between the marks or not.
 */
export function SetupMicTestView({ phase, take, onRecord, onPlay, onStop }: SetupMicTestViewProps) {
  const lanes = useMemo<TimelineLane[]>(() => [{ label: "You", layers: take ? [{ buffer: take.buffer, sceneOffset: take.sceneStart }] : [] }], [take])
  const recording = phase.kind === "recording" || phase.kind === "opening"
  const busy = recording || phase.kind === "playing"
  const talking = phase.kind === "recording" && micTestCue(phase.sceneTime) === "talk"
  const playhead = phase.kind === "recording" || phase.kind === "playing" ? phase.sceneTime : null
  const left = viewPercent(TEST_MARK.start)
  const width = viewPercent(TEST_MARK.end) - left

  return (
    <div className={`mw-mictest is-${phase.kind}`}>
      <VoiceTimeline
        window={TEST_VIEW}
        lanes={lanes}
        marks={[TEST_MARK]}
        playhead={playhead}
        overlay={
          <>
            {/* The line: talk from its start mark to its end mark. */}
            <div className={`mw-mictest-line${talking ? " is-talk" : ""}`} style={{ left: `${left}%`, width: `${width}%` }} aria-hidden>
              {/* Flags on the two marker lines, so the lines themselves say when to talk. */}
              <span className="mw-mictest-flag is-start">Start</span>
              <span className="mw-mictest-flag is-stop">Stop</span>
              {(talking || (!take && !busy)) && (
                <span className="mw-mictest-mic">
                  <Icon name="mic" size={18} />
                </span>
              )}
            </div>
          </>
        }
      />
      <div className="mw-mictest-controls">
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
          : talking
              ? "Talk now"
              : phase.kind === "playing"
                ? "Playing it back"
                : phase.kind === "idle" && !take
                  ? "Press Record, then start talking at the first line and stop at the second."
                  : ""}
      </p>
      {phase.kind === "failed" && <p className="mw-mictest-error">{phase.message}</p>}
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
 * The mic test with its audio: recorded by the same TakeRecorder as a
 * take in the game, at the player's saved volume and timing, over a silent
 * scene, then played straight back. The mic is on only while recording.
 */
export function SetupMicTest() {
  const [phase, setPhase] = useState<MicTestPhase>({ kind: "idle" })
  const [take, setTake] = useState<MicTestRecording | null>(null)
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
    audioError("mic test: failed", e)
    if (run.current !== r) return
    setPhase({ kind: "failed", message: e instanceof DOMException ? micErrorMessage(e) : e instanceof Error ? e.message : "Couldn't record." })
  }

  const playOn = async (r: Run, recording: MicTestRecording) => {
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
      const silence = r.ctx.createBuffer(1, Math.ceil(TEST_SCENE_SEC * r.ctx.sampleRate), r.ctx.sampleRate)
      const recorded = await r.recorder.record(
        TEST_LINE,
        { noVoice: silence, voice: silence, durationSec: TEST_SCENE_SEC },
        {
          window: TEST_WINDOW,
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

  return <SetupMicTestView phase={phase} take={take} onRecord={() => void record()} onPlay={() => void play()} onStop={stop} />
}
