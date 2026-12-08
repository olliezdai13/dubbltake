/**
 * How each phase looks and arrives. One table, so the frame and every screen
 * agree, and the timings come from the phase's own `phaseTiming` in the game
 * state.
 */

import type { GameState, Phase } from "@dubbltake/shared"
import type { StageTone, StageTransition, Theme } from "../ui"

export interface Presentation {
  transition: StageTransition
  theme: Theme
  tone: StageTone
  /**
   * A film-leader "3, 2, 1" fronts the phase, behind the curtains. The new
   * screen stays hidden until the countdown ends (the phase's `startsAt`).
   */
  filmLeader: boolean
  /** SFX stay quiet, so the mic never picks up game audio. */
  quiet: boolean
}

const BRIGHT: Presentation = { transition: "swap", theme: "bright", tone: "red", filmLeader: false, quiet: false }

export const PRESENTATION: Record<Phase, Presentation> = {
  lobby: { ...BRIGHT, tone: "calm" },
  watching: { transition: "curtains", theme: "dark", tone: "red", filmLeader: true, quiet: false },
  "role-selection": BRIGHT,
  dubbing: { transition: "wipe", theme: "dark", tone: "red", filmLeader: false, quiet: true },
  reveal: { ...BRIGHT, transition: "curtains", filmLeader: true },
  voting: BRIGHT,
  "round-results": BRIGHT,
  "final-results": { ...BRIGHT, transition: "curtains" },
}

export function presentationOf(phase: Phase): Presentation {
  return PRESENTATION[phase]
}

/** The stage's screen: one per phase per round, so a new round's phases transition in afresh. */
export function screenKeyOf(state: Pick<GameState, "phase" | "roundIndex">): string {
  return state.phase === "lobby" ? "lobby" : `${state.roundIndex}:${state.phase}`
}

/** The title on the film leader, e.g. "Round 2", or "The dub" before the reveal. In game, a scene's turn is a round. */
export function filmLeaderTitle(state: Pick<GameState, "phase" | "roundIndex">): string {
  return state.phase === "reveal" ? "The dub" : `Round ${state.roundIndex + 1}`
}
