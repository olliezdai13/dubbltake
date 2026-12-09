/**
 * How long each part of a game lasts. Pure numbers and arithmetic, so the host
 * and every player agree, and so they're easy to tune by playtesting.
 */

/**
 * The levels for Pace and for Dubbing time. The lobby no longer offers Pace
 * (it stays normal) and offers Dubbing time only as timed (normal) or not,
 * but the levels are kept so either can come back.
 */
export type PaceLevel = "fast" | "normal" | "relaxed"
export const PACE_LEVELS: readonly PaceLevel[] = ["fast", "normal", "relaxed"]

/** Timers that follow the Pace setting, in ms. */
export const PACE_MS = {
  roleVote: { fast: 20_000, normal: 30_000, relaxed: 45_000 },
  voting: { fast: 15_000, normal: 20_000, relaxed: 30_000 },
  roundResults: { fast: 6_000, normal: 8_000, relaxed: 12_000 },
  finalResults: { fast: 30_000, normal: 45_000, relaxed: 60_000 },
} as const satisfies Record<string, Record<PaceLevel, number>>

/**
 * Dubbing time: a pace level, or no limit at all, in any mode. With no
 * limit, dubbing ends once every connected dubber has finished.
 */
export type DubbingTime = PaceLevel | "unlimited"
export const DUBBING_TIMES: readonly DubbingTime[] = [...PACE_LEVELS, "unlimited"]

/** Dubbing time is this many times the most total line length any one player has. */
export const DUBBING_TIME_MULTIPLIER: Record<PaceLevel, number> = { fast: 4, normal: 8, relaxed: 14 }
/** Dubbing never lasts less than this, however short the lines. */
export const MIN_DUBBING_MS = 30_000

/**
 * Transition lead-ins: the time between a phase being entered and its
 * content starting, while the screens animate the change. The same at
 * every pace.
 */
export const LEAD_IN_MS = {
  /** Curtains close and open. */
  curtains: 1_750,
  /** The film-leader "3, 2, 1", after the curtains, before a scene plays. */
  filmLeader: 3_000,
  /** A screen wipe into the recording studio. */
  wipe: 1_500,
  /** A splash screen, e.g. "That's a wrap!" before the waiting room. Shown by the screens within a phase. */
  splash: 2_000,
  /** Old shrinks and fades, new grows and appears. */
  swap: 350,
} as const

/**
 * How long dubbing lasts: the most total line length any one player has,
 * times the multiplier, and at least MIN_DUBBING_MS. Null for no limit:
 * dubbing lasts until the player is done.
 *
 * @param lineMsPerPlayer each cast player's total line length, in ms.
 */
export function dubbingTimeMs(lineMsPerPlayer: readonly number[], level: DubbingTime): number | null {
  if (level === "unlimited") return null
  const most = Math.max(0, ...lineMsPerPlayer)
  return Math.max(MIN_DUBBING_MS, Math.round(most * DUBBING_TIME_MULTIPLIER[level]))
}

export function isDubbingTime(value: unknown): value is DubbingTime {
  return DUBBING_TIMES.includes(value as DubbingTime)
}

export function isPaceLevel(value: unknown): value is PaceLevel {
  return PACE_LEVELS.includes(value as PaceLevel)
}
