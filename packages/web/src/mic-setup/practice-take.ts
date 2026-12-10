/**
 * The practice take at the end of mic setup: a 4-second recording made just
 * like a take in the dubbing phase, so the player sees whether their voice
 * lands between the line's start and end marks with their new volume and
 * timing. Kept free of React and Web Audio so it can be tested.
 *
 * Recording starts straight away. Scene time runs from 0: the head (half a
 * second, the game's lead-in), the line from 0.5 s to 3.5 s, then the tail,
 * which makes the 4 seconds shown. As in the game, the take keeps the head
 * and the tail, for a line started early or finished late.
 */

import type { RecordingWindow, TimeRange } from "../audio/recording-window"

/** The practice line, in scene time. */
export const PRACTICE_LINE = { startMs: 500, endMs: 3500 } as const

/** The game's head and tail, with the head starting right at the start of the scene. */
export const PRACTICE_WINDOW: RecordingWindow = {
  leadInSec: PRACTICE_LINE.startMs / 1000,
  keepBeforeSec: PRACTICE_LINE.startMs / 1000,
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

/** What the player is cued to do at a scene time: wait for the start mark, talk, or stop. */
export type PracticeCue = "wait" | "talk" | "stop"

export function practiceCue(sceneTime: number): PracticeCue {
  if (sceneTime < PRACTICE_MARK.start) return "wait"
  if (sceneTime < PRACTICE_MARK.end) return "talk"
  return "stop"
}

/** Where a scene time sits across the timeline, as a percentage of its width. */
export function viewPercent(sceneTime: number): number {
  return ((sceneTime - PRACTICE_VIEW.start) / (PRACTICE_VIEW.end - PRACTICE_VIEW.start)) * 100
}
