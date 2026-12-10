/**
 * The mic test at the end of mic setup: a 4-second recording made just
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

/** The line to say, in scene time. */
export const TEST_LINE = { startMs: 500, endMs: 3500 } as const

/** The game's head and tail, with the head starting right at the start of the scene. */
export const TEST_WINDOW: RecordingWindow = {
  leadInSec: TEST_LINE.startMs / 1000,
  keepBeforeSec: TEST_LINE.startMs / 1000,
  tailSec: 0.5,
  cueVoice: false,
}

/** The line itself, where the player should be talking. */
export const TEST_MARK: TimeRange = { start: TEST_LINE.startMs / 1000, end: TEST_LINE.endMs / 1000 }

/** What the timeline shows: the whole take, head to tail. */
export const TEST_VIEW: TimeRange = {
  start: TEST_MARK.start - TEST_WINDOW.keepBeforeSec,
  end: TEST_MARK.end + TEST_WINDOW.tailSec,
}

/** The silent scene the take is recorded over: just long enough for the tail. */
export const TEST_SCENE_SEC = TEST_VIEW.end

/** What the player is cued to do at a scene time: wait for the start mark, talk, or stop. */
export type MicTestCue = "wait" | "talk" | "stop"

export function micTestCue(sceneTime: number): MicTestCue {
  if (sceneTime < TEST_MARK.start) return "wait"
  if (sceneTime < TEST_MARK.end) return "talk"
  return "stop"
}

/** Where a scene time sits across the timeline, as a percentage of its width. */
export function viewPercent(sceneTime: number): number {
  return ((sceneTime - TEST_VIEW.start) / (TEST_VIEW.end - TEST_VIEW.start)) * 100
}
