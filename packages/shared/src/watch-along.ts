/**
 * The watch-along.
 *
 * Keeping a video on the host's clock: paused at the start before it begins,
 * playing from there, and jumped back if it drifts too far. This only decides
 * what to do; the front end does it to its video, a few times a second.
 *
 * And the vote to skip the rest of it: only connected players count, so a ghost
 * can't hold everyone up, and once all of them want to skip, the host moves
 * everyone on to dubbing.
 */

import type { GameState, SharedPlayback } from "./game-state.js"

/** Further off the host's timeline than this, the video jumps back onto it. */
export const WATCH_MAX_DRIFT_SEC = 0.3

/** What the decision needs to know about the video. */
export interface VideoClock {
  currentTime: number
  /** NaN until the video knows. */
  duration: number
  paused: boolean
}

export interface VideoCorrection {
  pause: boolean
  /** Where to jump to, or null to leave it. */
  seekTo: number | null
  play: boolean
}

export function followWatchAlong(watch: SharedPlayback, hostNow: number, video: VideoClock): VideoCorrection {
  const t = (hostNow - watch.startsAt) / 1000
  if (t < 0 || t >= video.duration) {
    return { pause: !video.paused, seekTo: t < 0 && video.currentTime !== 0 ? 0 : null, play: false }
  }
  return { pause: false, seekTo: Math.abs(video.currentTime - t) > WATCH_MAX_DRIFT_SEC ? t : null, play: video.paused }
}

/** Where the video should be right now, to pick up from after a click. */
export function watchAlongTime(watch: SharedPlayback, hostNow: number): number {
  return Math.max(0, (hostNow - watch.startsAt) / 1000)
}

/** How many of the players who count want to skip the rest of the watch-along. */
export interface SkipVoteCount {
  votes: number
  /** Connected players. Ghosts don't count until they re-join, then their vote counts again. */
  of: number
}

export function skipVoteCount(state: GameState): SkipVoteCount {
  const skipVotes = state.watch?.skipVotes ?? []
  const connected = state.players.filter((p) => p.connected)
  return { votes: connected.filter((p) => skipVotes.includes(p.id)).length, of: connected.length }
}

/** Whether every connected player wants to skip, so the watch-along should end now. */
export function everyoneWantsToSkip(state: GameState): boolean {
  if (state.phase !== "watching" || !state.watch) return false
  const { votes, of } = skipVoteCount(state)
  return of > 0 && votes === of
}
