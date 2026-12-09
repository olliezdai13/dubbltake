/**
 * The analytics events a change of game state means, worked out from the
 * state before and after. Pure, so it's tested without a room.
 *
 * Every player sends phase_entered for themselves. Everything else is about
 * the game as a whole, so only the host sends it and a game counts once.
 */

import type { GameState, Phase, SelectedScene } from "@dubbltake/shared"
import type { SceneRef, TrackedEvent } from "./events"

/** A starter scene by its title; anyone's own scene is only ever "custom". */
export function sceneRef(scene: SelectedScene | undefined): SceneRef {
  return scene?.origin === "starter" ? scene.title : "custom"
}

const inGame = (phase: Phase) => phase !== "lobby" && phase !== "final-results"

/**
 * @param gamesStarted games already started in this room, so the next is
 * game_number gamesStarted + 1.
 */
export function gameEvents(prev: GameState | null, next: GameState, isHost: boolean, gamesStarted: number): TrackedEvent[] {
  if (!prev || (prev.phase === next.phase && prev.roundIndex === next.roundIndex)) return []
  const mode = next.settings.mode
  const playerCount = next.players.filter((p) => p.connected).length
  const events: TrackedEvent[] = []

  if (isHost && prev.phase === "lobby" && next.phase !== "lobby") {
    events.push({
      event: "game_started",
      props: { mode, player_count: playerCount, rounds_planned: next.settings.scenes.length, game_number: gamesStarted + 1 },
    })
  }

  if (next.phase !== "lobby") {
    events.push({ event: "phase_entered", props: { phase: next.phase, round: next.roundIndex + 1, mode } })
  }

  if (!isHost) return events

  if (prev.phase === "dubbing" && next.phase === "reveal") events.push(dubbingSummary(prev, next))

  const finished = next.phase === "final-results" && prev.phase !== "final-results"
  if (inGame(prev.phase) && (next.roundIndex > prev.roundIndex || finished)) {
    events.push({
      event: "round_completed",
      props: { mode, round: prev.roundIndex + 1, scene: sceneRef(prev.settings.scenes[prev.roundIndex]), player_count: playerCount },
    })
  }
  if (finished) {
    events.push({ event: "game_finished", props: { mode, rounds_played: prev.roundIndex + 1, player_count: playerCount } })
  }
  if (inGame(prev.phase) && next.phase === "lobby") {
    events.push({ event: "game_abandoned", props: { mode, round: prev.roundIndex + 1, phase: prev.phase } })
  }
  return events
}

/** The round's dubbing, for all the cast together, as it ends and the reveal starts. */
function dubbingSummary(prev: GameState, next: GameState): TrackedEvent {
  const scene = prev.settings.scenes[prev.roundIndex]
  const castRoles = new Set(prev.cast.map((c) => c.roleId))
  const clipIds = (scene?.roles ?? []).filter((r) => castRoles.has(r.id)).flatMap((r) => r.clipIds)
  const dubs = clipIds.map((id) => next.dubs[id]).filter((d) => d !== undefined)
  return {
    event: "dubbing_summary",
    props: {
      mode: next.settings.mode,
      round: prev.roundIndex + 1,
      scene: sceneRef(scene),
      players_cast: new Set(prev.cast.map((c) => c.playerId)).size,
      lines: clipIds.length,
      recorded: dubs.length,
      takes: dubs.reduce((sum, d) => sum + d.takeCount, 0),
      cut_short: dubs.filter((d) => !d.complete).length,
      seconds: Math.max(0, Math.round((next.phaseTiming.enteredAt - prev.phaseTiming.startsAt) / 1000)),
    },
  }
}
