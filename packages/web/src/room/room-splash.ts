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
}

export const WRAP_SPLASH = { variant: "wrap", title: "That's a wrap!" } as const
export const SPECTATE_SPLASH = { variant: "spectate", title: "You're spectating this one!", subtitle: "Grab some popcorn" } as const
export const VOTING_SPLASH = { variant: "plain", title: "Voting time!", subtitle: "Who made the best dub?", emoji: "🗳️" } as const

/**
 * The splash that closes a phase, on the host's clock so every screen
 * shows it at the same moment (phaseEndSplash in the shared phase
 * machine): once the roles are cast, "You're playing ..." for each
 * dubber and "You're spectating this one!" for everyone else; after the
 * reveal, "Voting time!".
 */
export function phaseSplash(state: GameState, ownId: PeerId | null): RoomSplash | null {
  const end = phaseEndSplash(state)
  if (!end) return null
  const timing = { at: end.at, durationMs: LEAD_IN_MS.splash }
  if (end.kind === "voting") return { ...timing, ...VOTING_SPLASH }
  if (ownId === null) return null
  const names = ownRoleNames(currentScene(state)?.roles ?? [], state.cast, ownId)
  if (names.length === 0) return { ...timing, ...SPECTATE_SPLASH }
  return { ...timing, variant: "plain", title: `You're playing ${joinNames(names)}`, subtitle: "Break a leg!", emoji: "🎭" }
}
