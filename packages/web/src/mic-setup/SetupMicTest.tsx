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
import { Button } from "../ui"
import { TEST_LINE, TEST_SCENE_SEC, TEST_VIEW, TEST_WINDOW, TEST_WORDS, viewPercent, wordState } from "./setup-mic-test"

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
 * The mic test, drawn from its state alone so the styleguide can show it.
 * Karaoke: "One", "two", "three" sit on the timeline at their beats and light
 * up as the playhead reaches each one, so the player says each word as it
 * lights. Afterwards their waveform shows under the words: on the beat, or
 * not. There's nothing to stay inside, so talking around the words is fine.
 */
export function SetupMicTestView({ phase, take, onRecord, onPlay, onStop }: SetupMicTestViewProps) {
  const lanes = useMemo<TimelineLane[]>(() => [{ label: "You", layers: take ? [{ buffer: take.buffer, sceneOffset: take.sceneStart }] : [] }], [take])
  const busy = phase.kind === "opening" || phase.kind === "recording" || phase.kind === "playing"
  const playhead = phase.kind === "recording" || phase.kind === "playing" ? phase.sceneTime : null
  const states = TEST_WORDS.map((w) => (playhead === null ? "todo" : wordState(w, playhead)))
  const now = TEST_WORDS.find((_, i) => states[i] === "now")
  const place = (w: { start: number; end: number }) => ({ left: `${viewPercent(w.start)}%`, width: `${viewPercent(w.end) - viewPercent(w.start)}%` })

  return (
    <div className={`mw-mictest is-${phase.kind}`}>
      <p className="mw-mictest-say">Say &ldquo;one, two, three&rdquo; as each word lights up.</p>
      {/* The words, over the timeline, each centred above its band. */}
      <div className="mw-mictest-words" aria-hidden>
        {TEST_WORDS.map((w, i) => (
          <span key={w.word} className={`dt-display mw-mictest-word is-${states[i]}`} style={{ left: `${viewPercent((w.start + w.end) / 2)}%` }}>
            {w.word}
          </span>
        ))}
      </div>
      <VoiceTimeline
        window={TEST_VIEW}
        lanes={lanes}
        marks={[]}
        playhead={playhead}
        overlay={TEST_WORDS.map((w, i) => (
          <span key={w.word} className={`mw-mictest-beat is-${states[i]}`} style={place(w)} aria-hidden />
        ))}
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
          : phase.kind === "recording" && now
            ? now.word
            : phase.kind === "playing"
              ? "Playing it back"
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
