/**
 * The phase machine. Pure functions of the state, so they're easy to test and
 * any host (a browser now, a server one day) runs them the same way:
 *
 * - `nextPhase`: where the game goes from here.
 * - `phaseDone`: whether the phase can end before its timer, because every
 *   connected player is done with it. The game never waits for anyone who
 *   isn't connected.
 * - `enterPhase`: the actions that enter a phase, with its timing worked
 *   out: a lead-in for the transition, then its content until `endsAt`.
 * - `wrapUpPhase`: the actions that close a phase without leaving it,
 *   when it has a short wrap-up before the next phase. The role vote has
 *   one: once it ends, the roles are cast and shown for VOTE_CAST_SHOW_MS
 *   before dubbing, ending on the cast splash. Solo's dubbing has one: once
 *   it ends, "That's a wrap!" shows before the curtains close for the reveal.
 * - `phaseTimerAt`: when the host's timer ends the phase in progress.
 *
 * | Phase          | Lead-in (leadInMs)        | Lasts                              | Ends early when                     | Next                       |
 * |----------------|---------------------------|------------------------------------|-------------------------------------|----------------------------|
 * | watching       | curtains + film leader    | the scene                          | every connected player votes skip   | role-selection             |
 * | role-selection | swap                      | role vote (pace) then the cast and splash, or random reveal and splash | every connected player locks in (vote only) | dubbing |
 * | dubbing        | wipe                      | dubbing time, plus a grace period (Solo: none, then "That's a wrap!") | every connected dubber is done | reveal |
 * | reveal         | curtains + film leader    | the scene, plus a short pause      |                                     | voting                     |
 * | voting         | swap                      | voting (pace)                      | every connected voter has voted     | round-results              |
 * | round-results  | swap                      | round results (pace)               |                                     | watching, or final-results |
 * | final-results  | curtains                  | final results (pace)               | every connected player is ready     | lobby                      |
 *
 * Solo (modes.ts) skips role selection, voting and round results: watching
 * goes straight to dubbing, where the one player is cast in every role, and
 * the reveal goes on to the next round's watching, or final results. The
 * round's record is kept as it leaves the reveal.
 *
 * The host itself only keeps the timer and calls these (host-session.ts).
 */

import type { Action } from "./actions.js"
import { castRound } from "./casting.js"
import {
  clipIdsOf,
  currentScene,
  isLastRound,
  playersYetToVote,
  type GameState,
  type Phase,
  type PhaseTiming,
  type RoundRecord,
} from "./game-state.js"
import { isSolo } from "./modes.js"
import { dubbingTimeMs, LEAD_IN_MS, PACE_MS } from "./pace.js"
import { reduce } from "./reducer.js"
import { scoreRound } from "./scoring.js"
import { awardTrophies, gameStats, type TrophyRoundRecord } from "./trophies.js"
import { roundVoteProgress, tallyVotes, votingFormatFor } from "./voting.js"
import { everyoneWantsToSkip } from "./watch-along.js"

/** How long past the dubbing deadline the host waits for takes still on their way. Not shown to players. */
export const DUBBING_GRACE_MS = 5000
/**
 * After the reveal has played, the game moves on by itself after this
 * pause. Its last LEAD_IN_MS.splash is the "Voting time!" splash, or in
 * Solo "Round N complete!".
 */
export const REVEAL_END_PAUSE_MS = 3000
/** Once the cast is in on the role assignment screen, a short beat before the "You're playing ..." splash. */
export const CAST_SPLASH_BEAT_MS = 600
/** After a role vote ends, how long the cast takes to settle on the cards (voters leave, dealt players drop in). */
export const VOTE_CAST_SETTLE_MS = 1200
/**
 * After a role vote ends, how long everyone sees the cast before dubbing:
 * it settles, a beat, then the splash. The same at every pace.
 */
export const VOTE_CAST_SHOW_MS = VOTE_CAST_SETTLE_MS + CAST_SPLASH_BEAT_MS + LEAD_IN_MS.splash
/**
 * With random role assignment, how the roles are dealt: a moment per role,
 * shortened so the whole deal takes at most `maxDeal`.
 */
export const RANDOM_CAST_SHOW_MS = { perRole: 800, maxDeal: 8000 } as const

/**
 * The random deal's timeline, in ms from the phase's `startsAt`: one role
 * every `perRoleMs`, dealt by `dealMs`, then a beat, then the splash at
 * `splashAt` until the phase ends at `durationMs`.
 */
export function randomCastTimeline(roleCount: number): { perRoleMs: number; dealMs: number; splashAt: number; durationMs: number } {
  const { perRole, maxDeal } = RANDOM_CAST_SHOW_MS
  const perRoleMs = roleCount > 0 ? Math.min(perRole, maxDeal / roleCount) : perRole
  const dealMs = perRoleMs * roleCount
  const splashAt = dealMs + CAST_SPLASH_BEAT_MS
  return { perRoleMs, dealMs, splashAt, durationMs: splashAt + LEAD_IN_MS.splash }
}

/**
 * A splash that closes a phase: "You're playing ..." once the cast is in,
 * "Voting time!" after the reveal, or in Solo, where there's no vote,
 * "Round N complete!" after the reveal and "That's a wrap!" after dubbing.
 */
export interface PhaseEndSplash {
  kind: "cast" | "voting" | "round-complete" | "wrap"
  /** Host clock: when it shows. It stays up until the phase ends. */
  at: number
}

/**
 * The splash the screens show for the last LEAD_IN_MS.splash of a phase,
 * or null. Role assignment gets one once its roles are cast (random, or
 * after the vote closes); the reveal gets one in its end pause.
 */
export function phaseEndSplash(state: GameState): PhaseEndSplash | null {
  const wrapEndsAt = state.phase === "dubbing" ? state.dubbing?.wrapEndsAt : undefined
  if (wrapEndsAt !== undefined) return { kind: "wrap", at: wrapEndsAt - LEAD_IN_MS.splash }
  const { endsAt } = state.phaseTiming
  if (endsAt === null) return null
  const at = endsAt - LEAD_IN_MS.splash
  if (state.phase === "role-selection" && (state.roleVote === null || state.roleVote.closed)) return { kind: "cast", at }
  if (state.phase === "reveal") return { kind: isSolo(state.settings.mode) ? "round-complete" : "voting", at }
  return null
}

/** Each phase's lead-in: `enteredAt` to `startsAt`, while the screens animate the change. */
export const PHASE_LEAD_IN_MS: Record<Phase, number> = {
  lobby: 0,
  watching: LEAD_IN_MS.curtains + LEAD_IN_MS.filmLeader,
  "role-selection": LEAD_IN_MS.swap,
  dubbing: LEAD_IN_MS.wipe,
  reveal: LEAD_IN_MS.curtains + LEAD_IN_MS.filmLeader,
  voting: LEAD_IN_MS.swap,
  "round-results": LEAD_IN_MS.swap,
  "final-results": LEAD_IN_MS.curtains,
}

/**
 * How long past `endsAt` the host waits before moving on: dubbing waits for
 * takes still on their way. Solo's one player is the host, so their takes
 * are already there.
 */
export function graceMs(state: Pick<GameState, "phase" | "settings">): number {
  return state.phase === "dubbing" && !isSolo(state.settings.mode) ? DUBBING_GRACE_MS : 0
}

/** Host time when the phase in progress ends by its timer, or null if it has none: its deadline plus grace, or a wrap-up's end. */
export function phaseTimerAt(state: GameState): number | null {
  const wrapEndsAt = state.phase === "dubbing" ? state.dubbing?.wrapEndsAt : undefined
  if (wrapEndsAt !== undefined) return wrapEndsAt
  const { endsAt } = state.phaseTiming
  return endsAt === null ? null : endsAt + graceMs(state)
}

/** Where the game goes when the phase in progress ends. */
export function nextPhase(state: GameState): Phase {
  const solo = isSolo(state.settings.mode)
  switch (state.phase) {
    case "lobby":
      return "watching"
    case "watching":
      return solo ? "dubbing" : "role-selection"
    case "role-selection":
      return "dubbing"
    case "dubbing":
      return "reveal"
    case "reveal":
      if (solo) return isLastRound(state) ? "final-results" : "watching"
      return "voting"
    case "voting":
      return "round-results"
    case "round-results":
      return isLastRound(state) ? "final-results" : "watching"
    case "final-results":
      return "lobby"
  }
}

/** Whether every connected player is done with the phase in progress, so it can end now. */
export function phaseDone(state: GameState): boolean {
  const connected = state.players.filter((p) => p.connected)
  switch (state.phase) {
    case "watching":
      return everyoneWantsToSkip(state)
    case "role-selection":
      // Only an open vote ends early; the cast it shows afterwards runs its time.
      return state.roleVote !== null && !state.roleVote.closed && playersYetToVote(state).length === 0
    case "dubbing": {
      // Wrapping up: the splash runs its time.
      if (state.dubbing?.wrapEndsAt !== undefined) return false
      const done = state.dubbing?.done ?? []
      return connected.every((p) => clipIdsOf(state, p.id).length === 0 || done.includes(p.id))
    }
    case "voting":
      return roundVoteProgress(state).waitingOn.length === 0
    case "final-results":
      return connected.length > 0 && connected.every((p) => state.final?.ready.includes(p.id))
    default:
      return false
  }
}

/**
 * The actions that enter `phase` from `state`, at host time `now`. Pure:
 * any randomness comes from `random`, and ends up in the actions.
 */
export function enterPhase(state: GameState, phase: Phase, now: number, random: () => number): Action[] {
  const pace = state.settings.pace
  const leadInMs = PHASE_LEAD_IN_MS[phase]
  // Solo has no round results to keep the round's record, so it's kept as the reveal ends.
  const soloRoundOver = state.phase === "reveal" && isSolo(state.settings.mode)
  const recording: Action[] = soloRoundOver ? [{ type: "RECORD_ROUND", record: roundRecord(state) }] : []
  const timed = (durationMs: number): PhaseTiming => ({
    enteredAt: now,
    startsAt: now + leadInMs,
    endsAt: now + leadInMs + durationMs,
  })

  switch (phase) {
    case "lobby":
      return [{ type: "RETURN_TO_LOBBY" }]

    case "watching": {
      const roundIndex = state.phase === "lobby" ? 0 : state.roundIndex + 1
      const scene = state.settings.scenes[roundIndex]
      const timing = timed(scene?.durationMs ?? 0)
      return [...recording, { type: "START_WATCHING", roundIndex, timing: { ...timing, endsAt: timing.endsAt! } }]
    }

    case "role-selection": {
      if (state.settings.roleAssignment === "vote") {
        return [{ type: "START_ROLE_SELECTION", timing: timed(PACE_MS.roleVote[pace]), vote: true }]
      }
      const roles = currentScene(state)?.roles.length ?? 0
      const timing = timed(randomCastTimeline(roles).durationMs)
      return [{ type: "START_ROLE_SELECTION", timing, vote: false }, castAction(state, random)]
    }

    case "dubbing": {
      // Roles are already dealt: when the vote closed (wrapUpPhase), or when random role selection started.
      // A vote still open here (the host skipped its wrap-up) is counted now, and so is Solo, which has no role selection.
      const uncast = state.cast.length === 0 || (state.roleVote !== null && !state.roleVote.closed)
      const casting = uncast ? [castAction(state, random)] : []
      const cast = casting.reduce(reduce, state)
      const lineMs = currentScene(cast)?.lineMs ?? {}
      const dubbers = [...new Set(cast.cast.map((c) => c.playerId))]
      const perPlayer = dubbers.map((id) => clipIdsOf(cast, id).reduce((sum, clipId) => sum + (lineMs[clipId] ?? 0), 0))
      const durationMs = dubbingTimeMs(perPlayer, state.settings.dubbingTime)
      const timing = durationMs === null ? { ...timed(0), endsAt: null } : timed(durationMs)
      return [...casting, { type: "START_DUBBING", timing }]
    }

    case "reveal": {
      const durationMs = currentScene(state)?.durationMs ?? 0
      const timing = timed(durationMs + REVEAL_END_PAUSE_MS)
      const playback = { startsAt: timing.startsAt, endsAt: timing.startsAt + durationMs }
      return [{ type: "START_REVEAL", timing, playback }]
    }

    case "voting": {
      const candidates = votingFormatFor(state).candidates(state)
      return [{ type: "START_VOTING", timing: timed(PACE_MS.voting[pace]), candidates }]
    }

    case "round-results":
      return [{ type: "SHOW_ROUND_RESULTS", timing: timed(PACE_MS.roundResults[pace]), record: roundRecord(state) }]

    case "final-results": {
      const trophies = isSolo(state.settings.mode) ? [] : awardTrophies(gameStats(state.rounds.map(trophyRecord)))
      return [...recording, { type: "SHOW_FINAL_RESULTS", timing: timed(PACE_MS.finalResults[pace]), trophies }]
    }
  }
}

/**
 * The actions that close the phase in progress without leaving it, or
 * null if it simply ends. An open role vote closes: the roles are cast from
 * the ballots, and the cast shows until `now + VOTE_CAST_SHOW_MS`. Solo's
 * dubbing shows "That's a wrap!" for LEAD_IN_MS.splash.
 */
export function wrapUpPhase(state: GameState, now: number, random: () => number): Action[] | null {
  if (state.phase === "dubbing" && isSolo(state.settings.mode) && state.dubbing && state.dubbing.wrapEndsAt === undefined) {
    return [{ type: "WRAP_DUBBING", endsAt: now + LEAD_IN_MS.splash }]
  }
  if (state.phase !== "role-selection" || !state.roleVote || state.roleVote.closed) return null
  const timing: PhaseTiming = { ...state.phaseTiming, endsAt: now + VOTE_CAST_SHOW_MS }
  return [castAction(state, random), { type: "CLOSE_ROLE_VOTE", timing }]
}

/** Deals the round's roles among connected players, from the role vote if there is one. */
function castAction(state: GameState, random: () => number): Action {
  const roleIds = currentScene(state)?.roles.map((r) => r.id) ?? []
  const players = state.players.filter((p) => p.connected).map((p) => ({ id: p.id, sitOuts: state.sitOuts[p.id] ?? 0 }))
  const ballots = new Map(Object.entries(state.roleVote?.ballots ?? {}))
  return { type: "CAST_ROLES", ...castRound(roleIds, players, ballots, random) }
}

/** The round just played, with its votes counted and points scored. */
function roundRecord(state: GameState): RoundRecord {
  const scene = currentScene(state)!
  const candidates = state.vote?.candidates ?? []
  const tally = tallyVotes(candidates, state.vote?.ballots ?? {})
  // Each candidate's points go to every player behind it.
  const byCandidate = scoreRound(tally)
  const votes: Record<string, number> = {}
  const points: Record<string, number> = {}
  for (const c of candidates) {
    for (const owner of c.owners) {
      votes[owner] = (votes[owner] ?? 0) + tally[c.id]
      points[owner] = (points[owner] ?? 0) + byCandidate[c.id]
    }
  }
  return { scene, cast: state.cast, spectators: state.spectators, dubs: state.dubs, votes, points }
}

function trophyRecord(round: RoundRecord): TrophyRoundRecord {
  const holder = new Map(round.cast.map((c) => [c.roleId, c.playerId]))
  const lines = round.scene.roles.flatMap((role) => {
    const playerId = holder.get(role.id)
    return playerId === undefined ? [] : role.clipIds.map((clipId) => ({ clipId, playerId, durationMs: round.scene.lineMs[clipId] ?? 0 }))
  })
  return { lines, dubs: round.dubs }
}
