/**
 * Round scores and running totals.
 *
 * Players are placed by the votes they received, with standard competition
 * ranking: equal votes share the higher placing and the next one is skipped
 * (votes 3, 3, 1 place 1st, 1st, 3rd). Pure functions.
 */

import type { PlayerId } from "./game-state.js"

/** Points for 1st to 4th place. */
export const PLACING_POINTS = [500, 375, 250, 125] as const
/** Points for 5th place and below. */
export const LOW_PLACING_POINTS = 75

export interface Standing {
  playerId: PlayerId
  score: number
  /** 1 is best. Tied players share a rank, and the next rank is skipped. */
  rank: number
}

/** Points for a placing (1 is best). */
export function pointsForPlace(place: number): number {
  return PLACING_POINTS[place - 1] ?? LOW_PLACING_POINTS
}

/** Each player's points for one round, from the votes they received. No votes scores 0. */
export function scoreRound(votesReceived: Readonly<Record<PlayerId, number>>): Record<PlayerId, number> {
  const entries = Object.entries(votesReceived)
  return Object.fromEntries(
    entries.map(([playerId, votes]) => {
      if (votes <= 0) return [playerId, 0]
      const place = 1 + entries.filter(([, other]) => other > votes).length
      return [playerId, pointsForPlace(place)]
    }),
  )
}

/** The running totals with one round's points added. Players new to the totals start from 0. */
export function addScores(
  totals: Readonly<Record<PlayerId, number>>,
  round: Readonly<Record<PlayerId, number>>,
): Record<PlayerId, number> {
  const out = { ...totals }
  for (const [playerId, points] of Object.entries(round)) out[playerId] = (out[playerId] ?? 0) + points
  return out
}

/**
 * The leaderboard, best first. Every player in `playerOrder` is listed (0
 * if they have no score yet), then anyone else in `totals`. Ties share a
 * rank and keep `playerOrder`'s order, so the board doesn't shuffle.
 */
export function standings(totals: Readonly<Record<PlayerId, number>>, playerOrder: readonly PlayerId[]): Standing[] {
  const ids = [...new Set([...playerOrder, ...Object.keys(totals)])]
  const rows = ids.map((playerId, order) => ({ playerId, score: totals[playerId] ?? 0, order }))
  rows.sort((a, b) => b.score - a.score || a.order - b.order)
  return rows.map(({ playerId, score }) => ({
    playerId,
    score,
    rank: 1 + rows.filter((other) => other.score > score).length,
  }))
}
