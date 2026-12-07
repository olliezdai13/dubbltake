/**
 * The round's vote for the best player.
 *
 * Split in two so other modes can plug in without touching the vote:
 * - A VotingFormat decides what can be voted for: it turns the game state
 *   into candidates, each naming the players behind it. That's the only
 *   mode-specific part. In Collaborate a candidate is one dubber. Team
 *   Versus would make one per team.
 * - Everything else is the same for every mode: nobody votes for a
 *   candidate they're behind, who the voters are, and the tally.
 *
 * Every round has a vote, whatever the player count: with two players, each
 * simply votes for the other. Points come from scoring.ts.
 */

import type { GameState, PlayerId } from "./game-state.js"
import { rolesOf } from "./game-state.js"

/** Something players can vote for. Mode-agnostic. */
export interface VoteCandidate {
  /** Unique within the vote. In Collaborate, the player's id. */
  id: string
  /** Who or what it is, e.g. the player's name. Copied in when the vote opens, so it survives anyone leaving. */
  title: string
  /** What they did, e.g. the roles they voiced. */
  credit: string
  /** The players behind it. None of them can vote for it, and they share its points. */
  owners: PlayerId[]
}

/** While players vote. The deadline is the phase's `endsAt`. */
export interface RoundVote {
  /** Fixed when the vote opens. */
  candidates: VoteCandidate[]
  /** By player id: the candidate they voted for, or null if they chose to skip. No entry: not voted yet. */
  ballots: Record<PlayerId, string | null>
}

/** The one mode-specific part of the vote: what can be voted for. */
export interface VotingFormat {
  /** The candidates for this round's vote, in the order they're shown. Called when the vote opens. */
  candidates(state: GameState): VoteCandidate[]
}

/**
 * Collaborate: one candidate per player cast this round, in player order.
 * Spectators aren't candidates. A dubber who recorded nothing still is: a
 * silent role can be funny too, and it keeps the rule simple.
 */
export const COLLABORATE_VOTING: VotingFormat = {
  candidates(state) {
    return state.players.flatMap((player) => {
      const roles = rolesOf(state, player.id)
      if (roles.length === 0) return []
      return [{ id: player.id, title: player.name, credit: roles.map((r) => r.name).join(", "), owners: [player.id] }]
    })
  },
}

export function votingFormatFor(state: GameState): VotingFormat {
  switch (state.settings.mode) {
    default:
      return COLLABORATE_VOTING
  }
}

/** Nobody votes for their own dub (or their team's). */
export function canVoteFor(voterId: PlayerId, candidate: VoteCandidate): boolean {
  return !candidate.owners.includes(voterId)
}

/** The candidates a player can vote for. */
export function choicesFor(voterId: PlayerId, candidates: readonly VoteCandidate[]): VoteCandidate[] {
  return candidates.filter((c) => canVoteFor(voterId, c))
}

/**
 * Players who can vote: everyone still in the game, spectators included,
 * who has someone else's candidate to vote for. In player order.
 */
export function votersOf(state: GameState, candidates: readonly VoteCandidate[]): PlayerId[] {
  return state.players.filter((p) => choicesFor(p.id, candidates).length > 0).map((p) => p.id)
}

/** How the vote is going, for "3 of 5 voted". */
export interface RoundVoteProgress {
  /** Players who can vote, in player order. */
  voters: PlayerId[]
  /** Of those, the ones who have voted (or skipped). */
  voted: PlayerId[]
  /** Connected voters who haven't voted yet: the vote waits for them, and only them, until time runs out. */
  waitingOn: PlayerId[]
}

export function roundVoteProgress(state: GameState): RoundVoteProgress {
  const vote = state.vote
  if (!vote) return { voters: [], voted: [], waitingOn: [] }
  const voters = votersOf(state, vote.candidates)
  const voted = voters.filter((id) => id in vote.ballots)
  const connected = new Set(state.players.filter((p) => p.connected).map((p) => p.id))
  const waitingOn = voters.filter((id) => !(id in vote.ballots) && connected.has(id))
  return { voters, voted, waitingOn }
}

/** Votes for each candidate, by candidate id. Every candidate is listed. Ballots for unknown candidates, or a voter's own, don't count. */
export function tallyVotes(
  candidates: readonly VoteCandidate[],
  ballots: Readonly<Record<PlayerId, string | null>>,
): Record<string, number> {
  const tally: Record<string, number> = Object.fromEntries(candidates.map((c) => [c.id, 0]))
  for (const [voterId, choice] of Object.entries(ballots)) {
    const candidate = candidates.find((c) => c.id === choice)
    if (candidate && canVoteFor(voterId, candidate)) tally[candidate.id] += 1
  }
  return tally
}
