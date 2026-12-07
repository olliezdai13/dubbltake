/**
 * Scene votes in the lobby: players other than the host star the scenes they'd
 * like to play, a few each, and the host sees who wants what. Votes are a
 * nudge: the host still picks. They're cleared when a game starts. Pure.
 */

import type { GameState, PlayerId } from "./game-state.js"

/** How many scenes each player can vote for at once. Few enough that a vote says something. */
export const MAX_SCENE_VOTES = 3

const SHA256 = /^[0-9a-f]{64}$/

/** Votes by scene hash: who voted for it, in the order they voted. */
export type SceneVotes = Record<string, PlayerId[]>

/** The scenes a player has voted for. */
export function votesBy(votes: SceneVotes, playerId: PlayerId): string[] {
  return Object.keys(votes).filter((hash) => votes[hash].includes(playerId))
}

/** How many votes a player has left. */
export function votesLeft(votes: SceneVotes, playerId: PlayerId): number {
  return Math.max(0, MAX_SCENE_VOTES - votesBy(votes, playerId).length)
}

/**
 * Whether the host should accept a vote (or taking one back): only in the
 * lobby, only from a player who isn't the host, for a well-formed scene
 * hash, and only within the vote limit. Taking a vote back is always fine.
 */
export function canVoteScene(state: GameState, playerId: PlayerId, sceneHash: unknown, vote: unknown): sceneHash is string {
  if (state.phase !== "lobby" || typeof vote !== "boolean") return false
  if (typeof sceneHash !== "string" || !SHA256.test(sceneHash)) return false
  const player = state.players.find((p) => p.id === playerId)
  if (!player || player.isHost) return false
  const has = state.sceneVotes[sceneHash]?.includes(playerId) ?? false
  if (vote === has) return false
  return !vote || votesLeft(state.sceneVotes, playerId) > 0
}

/** The votes with one player's vote on a scene added or taken away. Scenes nobody votes for are dropped. */
export function withVote(votes: SceneVotes, playerId: PlayerId, sceneHash: string, vote: boolean): SceneVotes {
  const others = (votes[sceneHash] ?? []).filter((id) => id !== playerId)
  const voters = vote ? [...others, playerId] : others
  const next = { ...votes }
  if (voters.length > 0) next[sceneHash] = voters
  else delete next[sceneHash]
  return next
}

/** The votes without anything from one player (they left). */
export function withoutVoter(votes: SceneVotes, playerId: PlayerId): SceneVotes {
  const next: SceneVotes = {}
  for (const [hash, voters] of Object.entries(votes)) {
    const kept = voters.filter((id) => id !== playerId)
    if (kept.length > 0) next[hash] = kept
  }
  return next
}
