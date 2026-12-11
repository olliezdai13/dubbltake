/**
 * The pure game-state reducer. Environment-agnostic: no DOM, WebRTC,
 * clocks or randomness here. Anything non-deterministic is resolved by the
 * host before it becomes an Action (see actions.ts).
 */

import type { Action } from "./actions.js"
import { emptyGame, LOBBY_TIMING, MAX_SCENES, type GameSettings, type GameState, type Player } from "./game-state.js"
import { defaultDubbingTime, fitModeForPlayers, isPlayableMode, isSolo, modeFitsPlayers, type GameMode } from "./modes.js"
import { addScores } from "./scoring.js"
import { withoutVoter, withVote } from "./scene-votes.js"

/** Oldest messages are dropped past this, so state snapshots stay small. */
export const MAX_CHAT_HISTORY = 100
/** Reactions only show for a moment, so few are kept. */
export const MAX_REACTION_HISTORY = 30

export function reduce(state: GameState, action: Action): GameState {
  switch (action.type) {
    case "JOIN_LOBBY": {
      const players = [...state.players, action.player]
      const settings = state.phase === "lobby" ? settingsForLobbyPlayers(state.settings, players.length) : state.settings
      return { ...state, players, settings }
    }

    case "PLAYER_REJOINED":
      return {
        ...state,
        players: state.players.map((p) =>
          p.id === action.playerId ? { ...p, connected: true, name: action.name, avatar: action.avatar } : p,
        ),
      }

    case "LEAVE_ROOM": {
      // Gone for good, including any vote or ready mark. Their cast entry, takes
      // and points stay, as the round is already dealt.
      const without = <T>(ballots: Record<string, T>) =>
        Object.fromEntries(Object.entries(ballots).filter(([id]) => id !== action.playerId))
      const drop = (ids: string[]) => ids.filter((id) => id !== action.playerId)
      const players = state.players.filter((p) => p.id !== action.playerId)
      const settings = state.phase === "lobby" ? settingsForLobbyPlayers(state.settings, players.length) : state.settings
      return {
        ...state,
        players,
        settings,
        sceneVotes: withoutVoter(state.sceneVotes, action.playerId),
        roleVote: state.roleVote && { ...state.roleVote, ballots: without(state.roleVote.ballots) },
        watch: state.watch && { ...state.watch, skipVotes: drop(state.watch.skipVotes) },
        vote: state.vote && { ...state.vote, ballots: without(state.vote.ballots) },
        final: state.final && { ...state.final, ready: drop(state.final.ready) },
      }
    }

    case "PLAYER_LEFT": {
      // A dropped connection. In the lobby they're simply gone. Mid-game
      // they stay listed (their roles and takes still matter), just marked
      // disconnected, so they can re-join.
      const inLobby = state.phase === "lobby"
      const players = inLobby
        ? state.players.filter((p) => p.id !== action.playerId)
        : state.players.map((p) => (p.id === action.playerId ? { ...p, connected: false } : p))
      return {
        ...state,
        sceneVotes: inLobby ? withoutVoter(state.sceneVotes, action.playerId) : state.sceneVotes,
        players,
        settings: inLobby ? settingsForLobbyPlayers(state.settings, players.length) : state.settings,
      }
    }

    case "SEND_CHAT":
      return { ...state, chat: [...state.chat, action.message].slice(-MAX_CHAT_HISTORY) }

    case "UPDATE_SETTINGS": {
      const mode = action.settings.mode
      // Validation already refuses a mode that isn't playable or doesn't fit the room; the reducer keeps the rule too.
      if (mode !== undefined && (!isPlayableMode(mode) || !modeFitsPlayers(mode, state.players.length))) return state
      const base = mode !== undefined && mode !== state.settings.mode ? withMode(state.settings, mode) : state.settings
      const settings: GameSettings = { ...base, ...action.settings }
      // Validation already refuses a longer list; the reducer keeps the cap too.
      if (settings.scenes.length > MAX_SCENES) settings.scenes = settings.scenes.slice(0, MAX_SCENES)
      return { ...state, settings, players: state.players.map((p) => ({ ...p, scenes: sceneStatuses(p, settings) })) }
    }

    case "REPORT_SCENE_STATUS":
      return {
        ...state,
        players: state.players.map((p) =>
          p.id === action.playerId ? { ...p, scenes: { ...p.scenes, [action.sceneHash]: action.status } } : p,
        ),
      }

    case "VOTE_SCENE":
      if (state.phase !== "lobby") return state
      return { ...state, sceneVotes: withVote(state.sceneVotes, action.playerId, action.sceneHash, action.vote) }

    case "START_WATCHING": {
      // Round 0 is a new game. Every round starts with nothing cast.
      const game = action.roundIndex === 0 ? emptyGame() : state
      const { startsAt, endsAt } = action.timing
      return {
        ...state,
        ...game,
        ...roundCleared,
        // A new game uses up the lobby's scene votes.
        sceneVotes: action.roundIndex === 0 ? {} : state.sceneVotes,
        phase: "watching",
        phaseTiming: action.timing,
        roundIndex: action.roundIndex,
        watch: { startsAt, endsAt, skipVotes: [] },
      }
    }

    case "VOTE_SKIP_WATCH": {
      if (!state.watch) return state
      const others = state.watch.skipVotes.filter((id) => id !== action.playerId)
      return { ...state, watch: { ...state.watch, skipVotes: action.skip ? [...others, action.playerId] : others } }
    }

    case "START_ROLE_SELECTION":
      return {
        ...state,
        phase: "role-selection",
        phaseTiming: action.timing,
        watch: null,
        roleVote: action.vote ? { ballots: {}, closed: false } : null,
      }

    case "CAST_VOTE":
      if (!state.roleVote || state.roleVote.closed) return state
      return { ...state, roleVote: { ...state.roleVote, ballots: { ...state.roleVote.ballots, [action.playerId]: action.ballot } } }

    case "CLOSE_ROLE_VOTE":
      if (!state.roleVote) return state
      return { ...state, phaseTiming: action.timing, roleVote: { ...state.roleVote, closed: true } }

    case "CAST_ROLES": {
      const sitOuts = { ...state.sitOuts }
      for (const id of action.spectators) sitOuts[id] = (sitOuts[id] ?? 0) + 1
      return { ...state, cast: action.cast, spectators: action.spectators, sitOuts }
    }

    case "START_DUBBING":
      return { ...state, phase: "dubbing", phaseTiming: action.timing, roleVote: null, dubbing: { done: [] } }

    case "SET_DONE_DUBBING": {
      if (!state.dubbing || state.dubbing.done.includes(action.playerId)) return state
      return { ...state, dubbing: { done: [...state.dubbing.done, action.playerId] } }
    }

    case "WRAP_DUBBING":
      if (!state.dubbing) return state
      return { ...state, dubbing: { ...state.dubbing, wrapEndsAt: action.endsAt } }

    case "TAKE_RECEIVED":
      return { ...state, dubs: { ...state.dubs, [action.clipId]: action.dub } }

    case "START_REVEAL":
      return {
        ...state,
        phase: "reveal",
        phaseTiming: action.timing,
        dubbing: null,
        reveal: { playback: action.playback, reactions: [] },
      }

    case "SEND_REACTION":
      if (!state.reveal) return state
      return {
        ...state,
        reveal: { ...state.reveal, reactions: [...state.reveal.reactions, action.reaction].slice(-MAX_REACTION_HISTORY) },
      }

    case "START_VOTING":
      return {
        ...state,
        phase: "voting",
        phaseTiming: action.timing,
        reveal: null,
        vote: { candidates: action.candidates, ballots: {} },
      }

    case "CAST_ROUND_VOTE":
      if (!state.vote) return state
      return { ...state, vote: { ...state.vote, ballots: { ...state.vote.ballots, [action.playerId]: action.candidateId } } }

    case "SHOW_ROUND_RESULTS":
      // The round's cast and takes stay in the record, for downloads.
      return {
        ...state,
        phase: "round-results",
        phaseTiming: action.timing,
        vote: null,
        rounds: [...state.rounds, action.record],
        scores: addScores(state.scores, action.record.points),
      }

    case "RECORD_ROUND":
      return { ...state, rounds: [...state.rounds, action.record] }

    case "SHOW_FINAL_RESULTS":
      return {
        ...state,
        ...roundCleared,
        phase: "final-results",
        phaseTiming: action.timing,
        final: { trophies: action.trophies, ready: [] },
      }

    case "SET_READY": {
      if (!state.final) return state
      const others = state.final.ready.filter((id) => id !== action.playerId)
      return { ...state, final: { ...state.final, ready: action.ready ? [...others, action.playerId] : others } }
    }

    case "RETURN_TO_LOBBY": {
      // Players who dropped are gone, as they would be from a lobby. The scenes and settings stay,
      // adjusting the mode if the remaining players no longer fit it.
      const players = state.players.filter((p) => p.connected)
      return {
        ...state,
        ...emptyGame(),
        phase: "lobby",
        phaseTiming: LOBBY_TIMING,
        players,
        settings: settingsForLobbyPlayers(state.settings, players.length),
      }
    }
  }
}

function settingsForLobbyPlayers(settings: GameSettings, playerCount: number): GameSettings {
  const mode = fitModeForPlayers(settings.mode, playerCount)
  return mode === settings.mode ? settings : withMode(settings, mode)
}

/** Switches mode, resetting recording time to the new mode's default when moving between Solo and group modes. */
function withMode(settings: GameSettings, mode: GameMode): GameSettings {
  const dubbingTime = isSolo(mode) === isSolo(settings.mode) ? settings.dubbingTime : defaultDubbingTime(mode)
  return { ...settings, mode, dubbingTime }
}

/** The round in progress, cleared, between rounds. */
const roundCleared = {
  watch: null,
  roleVote: null,
  cast: [],
  spectators: [],
  dubbing: null,
  dubs: {},
  reveal: null,
  vote: null,
} satisfies Partial<GameState>

/**
 * A player's scene statuses for the chosen scenes: only chosen scenes are
 * listed. The host picked every scene from their own files, so they have
 * them all.
 */
export function sceneStatuses(player: Pick<Player, "isHost" | "scenes">, settings: GameSettings): Player["scenes"] {
  return Object.fromEntries(
    settings.scenes.flatMap((s) => {
      if (player.isHost) return [[s.sceneHash, { state: "ready" as const }]]
      const status = player.scenes[s.sceneHash]
      return status ? [[s.sceneHash, status]] : []
    }),
  )
}
