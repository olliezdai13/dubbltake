import { currentScene, LEAD_IN_MS, phaseEndSplash, type GameState, type PeerId } from "@dubbltake/shared"
import { joinNames, ownRoleNames } from "../screens/role-assignment-model"

/** A splash over the stage (ui/transitions/Splash.tsx), and what it says. */
export interface RoomSplash {
  /** Host clock: when it shows. */
  at: number
  durationMs: number
  /** "wrap" has a clapperboard, "spectate" a bucket of popcorn, "plain" shows `emoji` if any. */
  variant: "wrap" | "spectate" | "plain"
  title: string
  subtitle?: string
  emoji?: string
  /** It ends its phase, so it stays up until the next phase's curtains or wipe have closed over it (GameRoom). */
  closesPhase?: boolean
}

export const WRAP_SPLASH = { variant: "wrap", title: "That's a wrap!" } as const
export const SPECTATE_SPLASH = { variant: "spectate", title: "You're spectating this one!", subtitle: "Grab some popcorn" } as const
export const VOTING_SPLASH = { variant: "plain", title: "Voting time!", subtitle: "Who made the best dub?", emoji: "🗳️" } as const

/** Solo's splash after the reveal, in place of "Voting time!". `round` counts from 1. */
export function roundCompleteSplash(round: number) {
  return { variant: "plain", title: `Round ${round} complete!`, emoji: "🎬" } as const
}

/**
 * The splash that closes a phase, on the host's clock so every screen
 * shows it at the same moment (phaseEndSplash in the shared phase
 * machine): once the roles are cast, "You're playing ..." for each
 * dubber and "You're spectating this one!" for everyone else; after the
 * reveal, "Voting time!", or in Solo "Round N complete!"; and in Solo,
 * "That's a wrap!" as dubbing ends, however it ends.
 */
export function phaseSplash(state: GameState, ownId: PeerId | null): RoomSplash | null {
  const end = phaseEndSplash(state)
  if (!end) return null
  const timing = { at: end.at, durationMs: LEAD_IN_MS.splash, closesPhase: true }
  if (end.kind === "voting") return { ...timing, ...VOTING_SPLASH }
  if (end.kind === "round-complete") return { ...timing, ...roundCompleteSplash(state.roundIndex + 1) }
  if (end.kind === "wrap") return { ...timing, ...WRAP_SPLASH }
  if (ownId === null) return null
  const names = ownRoleNames(currentScene(state)?.roles ?? [], state.cast, ownId)
  if (names.length === 0) return { ...timing, ...SPECTATE_SPLASH }
  return { ...timing, variant: "plain", title: `You're playing ${joinNames(names)}`, subtitle: "Break a leg!", emoji: "🎭" }
}

/**
 * How long a splash that ends its phase may outlast it while the next phase
 * is on its way over the network, and how close to the next phase's start
 * it must have ended to stay up behind its cover.
 */
export const PHASE_CHANGE_SLACK_MS = 1000

/**
 * The splash to show. One that ends its phase ("Round N complete!", "That's
 * a wrap!", the cast) stays up until the next phase's curtains or wipe have
 * closed over it, rather than vanishing as they start; a swap to the next
 * phase takes it off at once.
 *
 * @param splash the splash for the state as it is now.
 * @param last the last closing splash shown.
 * @param coverCloseMs how long the phase in progress's curtains or wipe take to close, or null for none.
 * @param enteredAt host time the phase in progress began.
 */
export function splashToShow(splash: RoomSplash | null, last: RoomSplash | null, coverCloseMs: number | null, enteredAt: number): RoomSplash | null {
  // Until the next phase arrives, a closing splash doesn't time out.
  if (splash) return splash.closesPhase ? { ...splash, durationMs: splash.durationMs + PHASE_CHANGE_SLACK_MS } : splash
  if (!last?.closesPhase || coverCloseMs === null) return null
  // Only the splash that ran up to this phase, not one from long before.
  if (Math.abs(last.at + last.durationMs - enteredAt) > PHASE_CHANGE_SLACK_MS) return null
  return { ...last, durationMs: enteredAt + coverCloseMs - last.at }
}
