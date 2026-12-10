/**
 * The practice take at the end of mic setup: a 4-second recording made just
 * like a take in the dubbing phase, so the player sees whether their voice
 * lands between the line's start and end marks with their new volume and
 * timing. Kept free of React and Web Audio so it can be tested.
 *
 * Scene time runs from 0: a silent 3-second count-in (3, 2, 1), the line
 * from 3 s to 6 s, then the tail. As in the game, the take keeps a little
 * of the count-in before the line (the head) and the tail after it, which
 * makes the 4 seconds shown.
 */

import type { RecordingWindow, TimeRange } from "../audio/recording-window"

/** The practice line, in scene time. */
export const PRACTICE_LINE = { startMs: 3000, endMs: 6000 } as const

/** A long count-in, since there's no video to cue the line: the head and tail match the game's. */
export const PRACTICE_WINDOW: RecordingWindow = {
  leadInSec: PRACTICE_LINE.startMs / 1000,
  keepBeforeSec: 0.5,
  tailSec: 0.5,
  cueVoice: false,
}

/** The line itself, where the player should be talking. */
export const PRACTICE_MARK: TimeRange = { start: PRACTICE_LINE.startMs / 1000, end: PRACTICE_LINE.endMs / 1000 }

/** What the timeline shows: the whole take, head to tail. */
export const PRACTICE_VIEW: TimeRange = {
  start: PRACTICE_MARK.start - PRACTICE_WINDOW.keepBeforeSec,
  end: PRACTICE_MARK.end + PRACTICE_WINDOW.tailSec,
}

/** The silent scene the take is recorded over: just long enough for the tail. */
export const PRACTICE_SCENE_SEC = PRACTICE_VIEW.end

/** What the player is cued to do at a scene time: wait for the count, talk, or stop. */
export type PracticeCue = { kind: "count"; n: number } | { kind: "talk" } | { kind: "stop" }

export function practiceCue(sceneTime: number): PracticeCue {
  if (sceneTime < PRACTICE_MARK.start) return { kind: "count", n: Math.max(1, Math.ceil(PRACTICE_MARK.start - sceneTime)) }
  if (sceneTime < PRACTICE_MARK.end) return { kind: "talk" }
  return { kind: "stop" }
}

/** Where a scene time sits across the timeline, as a percentage of its width. */
export function viewPercent(sceneTime: number): number {
  return ((sceneTime - PRACTICE_VIEW.start) / (PRACTICE_VIEW.end - PRACTICE_VIEW.start)) * 100
}
