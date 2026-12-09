/**
 * React hooks for analytics. Each sends its events once, also under React's
 * StrictMode, which runs effects twice in development.
 */

import { useEffect, useRef } from "react"
import type { GameClient, GameState } from "@dubbltake/shared"
import type { PropsArg } from "./analytics"
import type { AnalyticsEvent } from "./events"
import { gameEvents } from "./game-events"
import { analytics, setPlace } from "./index"

/** Sends an event when the component first shows. */
export function useTrackOnMount<E extends AnalyticsEvent>(event: E, ...props: PropsArg<E>): void {
  const sent = useRef(false)
  useEffect(() => {
    if (sent.current) return
    sent.current = true
    analytics.track(event, ...props)
  })
}

/** What's been seen of one room, so each of its events is sent once. */
interface RoomSeen {
  client: GameClient | null
  state: GameState | null
  gamesStarted: number
  dropped: boolean
}

export interface RoomAnalyticsInput {
  /** The client this tab plays through, from the moment it starts joining or hosting. */
  client: GameClient | null
  state: GameState | null
  isHost: boolean
  /** The connection to the host was lost. */
  dropped: boolean
  /** The host closed the room. */
  roomClosed: boolean
}

/**
 * Where the player is (for session_ended), arriving in a room's lobby,
 * dropping out of a room, and the game's own events (game-events.ts).
 */
export function useRoomAnalytics({ client, state, isHost, dropped, roomClosed }: RoomAnalyticsInput): void {
  const phase = state?.phase
  const round = !state || state.phase === "lobby" ? 0 : state.roundIndex + 1
  useEffect(() => setPlace(phase ?? "landing", round), [phase, round])

  const seen = useRef<RoomSeen>({ client: null, state: null, gamesStarted: 0, dropped: false })
  useEffect(() => {
    if (seen.current.client !== client) seen.current = { client, state: null, gamesStarted: 0, dropped: false }
    const room = seen.current
    if (!client || !state || state === room.state) return
    // Arriving from the landing page. Re-joining a game in progress doesn't count.
    if (!room.state && state.phase === "lobby") analytics.track("lobby_entered", { host: isHost })
    for (const event of gameEvents(room.state, state, isHost, room.gamesStarted)) {
      if (event.event === "game_started") room.gamesStarted++
      analytics.trackEvent(event)
    }
    room.state = state
  }, [client, state, isHost])

  useEffect(() => {
    const room = seen.current
    if (!dropped || !phase || room.client !== client || room.dropped) return
    room.dropped = true
    analytics.track(roomClosed ? "host_left" : "peer_dropped", { phase })
  }, [dropped, client, phase, roomClosed])
}
