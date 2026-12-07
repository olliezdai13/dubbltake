/**
 * What the player list shows for each player in the phase in progress: scene
 * downloads in the lobby, skip votes while watching, locked-in role votes,
 * dubbing progress, who has voted, and who is ready to go back to the lobby.
 * Pure, so the frame only renders it.
 */

import { dubbingProgress, sceneDownloads, type GameState, type PlayerId } from "@dubbltake/shared"

export interface PlayerStatus {
  /** Short text on the right of the row, e.g. "4/7" or "Voted". */
  text?: string
  /** They're done with the phase: a check on their avatar. */
  done?: boolean
}

const NONE: PlayerStatus = {}

export function playerStatus(state: GameState, playerId: PlayerId): PlayerStatus {
  const player = state.players.find((p) => p.id === playerId)
  if (!player) return NONE
  switch (state.phase) {
    case "lobby": {
      const downloads = sceneDownloads(player, state.settings)
      if (downloads.total === 0) return NONE
      if (downloads.failed) return { text: "Failed" }
      if (downloads.ready === downloads.total) return { done: true }
      return { text: `${downloads.percent}%` }
    }
    case "watching":
      return state.watch?.skipVotes.includes(playerId) ? { text: "Skip", done: true } : NONE
    case "role-selection":
      return state.roleVote?.ballots[playerId]?.done ? { text: "Locked in", done: true } : NONE
    case "dubbing": {
      if (state.spectators.includes(playerId)) return { text: "Watching" }
      const progress = dubbingProgress(state).find((p) => p.player.id === playerId)
      if (!progress) return NONE
      if (progress.done) return { text: "Done", done: true }
      return { text: `${progress.sent}/${progress.lines}` }
    }
    case "voting":
      return state.vote && playerId in state.vote.ballots ? { text: "Voted", done: true } : NONE
    case "final-results":
      return state.final?.ready.includes(playerId) ? { text: "Ready", done: true } : NONE
    default:
      return NONE
  }
}
