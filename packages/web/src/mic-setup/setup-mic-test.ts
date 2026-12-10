/**
 * The mic test at the end of mic setup: a 4-second recording made just
 * like a take in the dubbing phase, at the player's new volume and timing.
 * They say "one, two, three" karaoke style, each word on its own beat as the
 * playhead reaches it, then see whether their voice landed under the words.
 * Kept free of React and Web Audio so it can be tested.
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

/** The line, as the recorder plans it: the words fall inside it. */
export const TEST_MARK: TimeRange = { start: TEST_LINE.startMs / 1000, end: TEST_LINE.endMs / 1000 }

/** What the timeline shows: the whole take, head to tail. */
export const TEST_VIEW: TimeRange = {
  start: TEST_MARK.start - TEST_WINDOW.keepBeforeSec,
  end: TEST_MARK.end + TEST_WINDOW.tailSec,
}

/** The silent scene the take is recorded over: just long enough for the tail. */
export const TEST_SCENE_SEC = TEST_VIEW.end

/** The words to say, a second apart, each in a narrow band to aim the voice at, in scene time. */
export const TEST_WORDS: readonly { word: string; start: number; end: number }[] = [
  { word: "One", start: 0.85, end: 1.15 },
  { word: "two", start: 1.85, end: 2.15 },
  { word: "three", start: 2.85, end: 3.15 },
]

/** A word, at a scene time: still to come, to say now, or said. */
export type WordState = "todo" | "now" | "done"

export function wordState(word: { start: number; end: number }, sceneTime: number): WordState {
  if (sceneTime < word.start) return "todo"
  return sceneTime < word.end ? "now" : "done"
}

/** Where a scene time sits across the timeline, as a percentage of its width. */
export function viewPercent(sceneTime: number): number {
  return ((sceneTime - TEST_VIEW.start) / (TEST_VIEW.end - TEST_VIEW.start)) * 100
}
