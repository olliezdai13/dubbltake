/**
 * Timing for the results screens' big moments. Everything is a pure function of
 * the host clock, so every player sees the same frame, and a player who
 * re-joins lands on the right moment instead of replaying it.
 */

import type { PlayerId } from "@dubbltake/shared"

/** Round results: points count up after a beat, so players see the old order first. */
export const ROUND_COUNT = { delayMs: 500, durationMs: 1600, ticks: 12 } as const

/** Final results: drumroll, the winner in marquee lettering, then the board. */
export const FINAL_BEATS = {
  /** The drumroll, from the curtains opening. */
  drumrollMs: 1800,
  /** How long the winner holds the middle of the stage before moving up. */
  marqueeMs: 2600,
  /** The board's scores count up from 0 once the winner has moved up. */
  countMs: 1800,
  ticks: 14,
} as const

export type FinalStage = "drumroll" | "marquee" | "board"

/** Where the final results are at, `sinceStartMs` after the curtains open. */
export function finalStage(sinceStartMs: number): FinalStage {
  if (sinceStartMs < FINAL_BEATS.drumrollMs) return "drumroll"
  if (sinceStartMs < FINAL_BEATS.drumrollMs + FINAL_BEATS.marqueeMs) return "marquee"
  return "board"
}

/** When the final board starts counting, after the curtains open. */
export const FINAL_COUNT_DELAY_MS = FINAL_BEATS.drumrollMs + FINAL_BEATS.marqueeMs

/** 0 before `delayMs`, 1 after `delayMs + durationMs`, eased in between (fast, then settling). */
export function countProgress(sinceStartMs: number, delayMs: number, durationMs: number): number {
  const t = (sinceStartMs - delayMs) / durationMs
  if (t <= 0) return 0
  if (t >= 1) return 1
  return 1 - (1 - t) ** 3
}

/** The scores mid count-up: each player's `from` plus their share of the points so far, in whole points. */
export function countedScores(
  from: Readonly<Record<PlayerId, number>>,
  to: Readonly<Record<PlayerId, number>>,
  progress: number,
): Record<PlayerId, number> {
  const ids = new Set([...Object.keys(from), ...Object.keys(to)])
  const out: Record<PlayerId, number> = {}
  for (const id of ids) {
    const a = from[id] ?? 0
    const b = to[id] ?? a
    out[id] = Math.round(a + (b - a) * progress)
  }
  return out
}

/** The running totals before the latest round: the totals minus that round's points. */
export function scoresBefore(
  totals: Readonly<Record<PlayerId, number>>,
  roundPoints: Readonly<Record<PlayerId, number>>,
): Record<PlayerId, number> {
  const out: Record<PlayerId, number> = { ...totals }
  for (const [id, points] of Object.entries(roundPoints)) out[id] = (out[id] ?? 0) - points
  return out
}

/**
 * Players ranked by score, best first. Ties keep `order`, so rows only
 * move when someone actually overtakes. Ranks are shared on ties.
 */
export function rankBy(
  scores: Readonly<Record<PlayerId, number>>,
  order: readonly PlayerId[],
): { playerId: PlayerId; score: number; rank: number }[] {
  const rows = order.map((playerId, i) => ({ playerId, score: scores[playerId] ?? 0, i }))
  rows.sort((a, b) => b.score - a.score || a.i - b.i)
  return rows.map(({ playerId, score }) => ({ playerId, score, rank: 1 + rows.filter((r) => r.score > score).length }))
}

/** Host times for `ticks` evenly spaced score ticks through a count. */
export function tickMarks(startsAt: number, delayMs: number, durationMs: number, ticks: number): number[] {
  return Array.from({ length: ticks }, (_, i) => startsAt + delayMs + (durationMs * i) / Math.max(1, ticks - 1))
}

/**
 * Who's on top of a board: everyone sharing the best score, so a tie puts
 * several on top. Nobody when the best score is 0 (or below), since a
 * board where nobody scored has no leader.
 */
export function topScorers(rows: readonly { playerId: PlayerId; score: number }[]): Set<PlayerId> {
  const best = Math.max(0, ...rows.map((r) => r.score))
  return new Set(best > 0 ? rows.filter((r) => r.score === best).map((r) => r.playerId) : [])
}

/** The game's winners: everyone sharing the top score, if anyone scored at all. In `order`. */
export function winnersOf(scores: Readonly<Record<PlayerId, number>>, order: readonly PlayerId[]): PlayerId[] {
  return [...topScorers(order.map((playerId) => ({ playerId, score: scores[playerId] ?? 0 })))]
}
