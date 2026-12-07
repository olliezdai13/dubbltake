/**
 * The maths of one take, kept free of Web Audio so it can be tested: which part
 * of the scene plays while recording, and which mic frames become the take.
 */

import { msToSeconds, type SceneClip } from "@dubbltake/shared"

export interface RecordingWindow {
  /** Scene played before the clip, so the player can feel the rhythm going in. */
  leadInSec: number
  /** How much of the end of the lead-in the take keeps, for lines started early. */
  keepBeforeSec: number
  /** Recording carries on this long past the clip end, for lines finished late. */
  tailSec: number
  /** Play the original voice during the lead-in, as a cue line. */
  cueVoice: boolean
}

export const DEFAULT_RECORDING_WINDOW: RecordingWindow = {
  leadInSec: 0.5,
  keepBeforeSec: 0.5,
  tailSec: 0.5,
  cueVoice: false,
}

/** Fade at each end of a take, so the cut doesn't click. */
export const EDGE_FADE_SEC = 0.01

export interface TimeRange {
  start: number
  end: number
}

export interface TakePlan {
  /** Scene time range played while recording: the lead-in through the tail. */
  range: TimeRange
  /** Silent countdown before playback, making up lead-in the scene can't give (a clip near time 0). */
  silentSec: number
  /** Scene time the clip starts, in seconds. */
  clipStart: number
  /** Scene time of the take's first sample. */
  takeStart: number
  /** Where the original voice plays as a cue line, if it does. */
  cue: TimeRange | null
}

export function planTake(clip: Pick<SceneClip, "startMs" | "endMs">, sceneDurationSec: number, window: RecordingWindow): TakePlan {
  const clipStart = msToSeconds(clip.startMs)
  const range = {
    start: Math.max(0, clipStart - window.leadInSec),
    end: Math.min(sceneDurationSec, msToSeconds(clip.endMs) + window.tailSec),
  }
  return {
    range,
    silentSec: Math.max(0, window.leadInSec - (clipStart - range.start)),
    clipStart,
    takeStart: Math.max(range.start, clipStart - window.keepBeforeSec),
    cue: window.cueVoice && range.start < clipStart ? { start: range.start, end: clipStart } : null,
  }
}

/**
 * The mic frames that make up the take, on the AudioContext clock.
 *
 * Scene time plan.range.start was scheduled at `startAt`, so takeStart plays
 * (takeStart - range.start) later, and the speaker's response to it reaches
 * the mic capture `latencySec` after that.
 *
 * `endSceneTime` is where the take stops: the end of the tail normally, or
 * earlier when recording was cut short (time ran out). A take with nothing
 * in it has a frameCount of 0 or less.
 */
export function takeFrames(
  plan: TakePlan,
  startAt: number,
  latencySec: number,
  sampleRate: number,
  endSceneTime = plan.range.end,
): { fromFrame: number; frameCount: number } {
  const keepFrom = startAt + (plan.takeStart - plan.range.start) + latencySec
  const end = Math.min(endSceneTime, plan.range.end)
  return { fromFrame: Math.round(keepFrom * sampleRate), frameCount: Math.round((end - plan.takeStart) * sampleRate) }
}

/** Peak level in dBFS, for a quick "did the mic hear anything" check. */
export function peakDb(samples: Float32Array): number {
  let peak = 0
  for (const s of samples) peak = Math.max(peak, Math.abs(s))
  return 20 * Math.log10(peak || 1e-6)
}
