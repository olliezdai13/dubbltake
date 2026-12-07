/**
 * End-of-game trophies: a few prizes for notable performances, at most one per
 * player and three per game. Deterministic, with no randomness, so every peer
 * agrees.
 */

import type { PlayerId } from "./game-state.js"

/** In priority order: a player who leads several keeps the first. */
export const TROPHY_KINDS = ["most-lines", "longest-line", "fewest-retakes"] as const
export type TrophyKind = (typeof TROPHY_KINDS)[number]

export const MAX_TROPHIES = 3

export interface Trophy {
  playerId: PlayerId
  kind: TrophyKind
}

/** One player's totals across every round of the game. */
export interface PlayerGameStats {
  playerId: PlayerId
  /** Lines they were cast for. */
  lines: number
  /** Of those, the lines they recorded a take of. */
  linesRecorded: number
  /** Length of the longest line they recorded, in ms. 0 if none. */
  longestLineMs: number
  /** Takes made across the lines they recorded, retakes included. */
  takes: number
}

/** What one round needs to say for trophies. */
export interface TrophyRoundRecord {
  /** Every cast line: whose it was and how long the clip is. */
  lines: readonly { clipId: string; playerId: PlayerId; durationMs: number }[]
  /** The take kept for each clip, by clip id (DubRef fits). */
  dubs: Readonly<Record<string, { playerId: PlayerId; takeCount: number }>>
}

/** Sums each player's stats across rounds. Players are listed in first-seen order. */
export function gameStats(rounds: readonly TrophyRoundRecord[]): PlayerGameStats[] {
  const byPlayer = new Map<PlayerId, PlayerGameStats>()
  for (const round of rounds) {
    for (const line of round.lines) {
      let stats = byPlayer.get(line.playerId)
      if (!stats) {
        stats = { playerId: line.playerId, lines: 0, linesRecorded: 0, longestLineMs: 0, takes: 0 }
        byPlayer.set(line.playerId, stats)
      }
      stats.lines += 1
      const dub = round.dubs[line.clipId]
      if (dub?.playerId !== line.playerId) continue
      stats.linesRecorded += 1
      stats.takes += dub.takeCount
      stats.longestLineMs = Math.max(stats.longestLineMs, line.durationMs)
    }
  }
  return [...byPlayer.values()]
}

/** How a trophy is won: who can compete, and a measure where higher is better. */
interface TrophyRule {
  eligible: (s: PlayerGameStats) => boolean
  measure: (s: PlayerGameStats) => number
  /** Fewer contenders than this and it isn't worth a prize. */
  minContenders: number
}

const RULES: Record<TrophyKind, TrophyRule> = {
  "most-lines": { eligible: (s) => s.linesRecorded > 0, measure: (s) => s.linesRecorded, minContenders: 1 },
  "longest-line": { eligible: (s) => s.longestLineMs > 0, measure: (s) => s.longestLineMs, minContenders: 1 },
  // Only players who recorded every line, so skipping lines doesn't count as
  // having no retakes. It needs two of them, or "fewest" means nothing.
  "fewest-retakes": {
    eligible: (s) => s.lines > 0 && s.linesRecorded === s.lines,
    measure: (s) => -(s.takes - s.linesRecorded),
    minContenders: 2,
  },
}

/**
 * The game's trophies, in TROPHY_KINDS order. Each goes to the one player
 * clearly ahead in its category: a tie at the top means no trophy. A
 * player who leads several keeps the first in TROPHY_KINDS order, and the
 * others go to nobody: a trophy is never handed to a runner-up, so it
 * always means what it says.
 */
export function awardTrophies(stats: readonly PlayerGameStats[]): Trophy[] {
  const awarded: Trophy[] = []
  for (const kind of TROPHY_KINDS) {
    if (awarded.length >= MAX_TROPHIES) break
    const rule = RULES[kind]
    const contenders = stats.filter(rule.eligible)
    if (contenders.length < rule.minContenders) continue
    const best = Math.max(...contenders.map(rule.measure))
    const leaders = contenders.filter((s) => rule.measure(s) === best)
    if (leaders.length !== 1) continue
    const leader = leaders[0].playerId
    if (!awarded.some((t) => t.playerId === leader)) awarded.push({ playerId: leader, kind })
  }
  return awarded
}
