/**
 * The final results: players mark themselves ready to go back to the lobby.
 * Like the vote to skip the watch-along, only connected players count, so a
 * ghost can't hold everyone up. Once all of them are ready, everyone goes; the
 * timer sends everyone back anyway, and so can the host.
 */

import type { GameState } from "./game-state.js"

export interface ReadyCount {
  ready: number
  /** Connected players. */
  of: number
}

export function readyCount(state: GameState): ReadyCount {
  const ready = state.final?.ready ?? []
  const connected = state.players.filter((p) => p.connected)
  return { ready: connected.filter((p) => ready.includes(p.id)).length, of: connected.length }
}
