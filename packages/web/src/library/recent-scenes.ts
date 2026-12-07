/**
 * The scenes this browser played most recently, for the Scene library's
 * recommendations: scene hashes, newest first, at most RECENT_SCENES_MAX (3
 * full games), each with when it was played. Kept in localStorage and never
 * sent anywhere. A scene counts as played once its round reaches the reveal.
 */

import { useEffect, useSyncExternalStore } from "react"
import { RECENT_SCENES_MAX, withPlayed, type GameState } from "@dubbltake/shared"

const STORAGE_KEY = "dt-recent-scenes"

export interface RecentScenes {
  /** Scene hashes, newest first. */
  hashes: readonly string[]
  /** When each was last played (ms since epoch), by hash. */
  playedAt: Readonly<Record<string, number>>
}

const EMPTY: RecentScenes = { hashes: [], playedAt: {} }

function load(): RecentScenes {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return EMPTY
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return EMPTY
    const entries = parsed.filter((e): e is { h: string; t: number } => typeof e?.h === "string" && typeof e?.t === "number").slice(0, RECENT_SCENES_MAX)
    return { hashes: entries.map((e) => e.h), playedAt: Object.fromEntries(entries.map((e) => [e.h, e.t])) }
  } catch {
    return EMPTY
  }
}

let current: RecentScenes = load()
const listeners = new Set<() => void>()

export function getRecentScenes(): RecentScenes {
  return current
}

/** Notes a scene as just played. */
export function recordPlayed(sceneHash: string, at = Date.now()): void {
  const hashes = withPlayed(current.hashes, sceneHash)
  const playedAt = Object.fromEntries(hashes.map((h) => [h, h === sceneHash ? at : current.playedAt[h] ?? at]))
  current = { hashes, playedAt }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(hashes.map((h) => ({ h, t: playedAt[h] }))))
  } catch {
    // Storage blocked: remembered until the page closes.
  }
  for (const listener of listeners) listener()
}

export function useRecentScenes(): RecentScenes {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    getRecentScenes,
  )
}

/** Records the round's scene as played once the reveal starts. For the room, which every player is in. */
export function useRecordPlayed(state: Pick<GameState, "phase" | "roundIndex" | "settings">): void {
  const hash = state.phase === "reveal" ? state.settings.scenes[state.roundIndex]?.sceneHash : undefined
  useEffect(() => {
    if (hash) recordPlayed(hash)
  }, [hash, state.roundIndex])
}

/** "Played today", "Played yesterday" or "Played 4 days ago", for a scene's card. */
export function playedLabel(at: number, now = Date.now()): string {
  const day = 24 * 60 * 60 * 1000
  const midnight = new Date(now)
  midnight.setHours(0, 0, 0, 0)
  if (at >= midnight.getTime()) return "Played today"
  const days = Math.ceil((midnight.getTime() - at) / day)
  return days <= 1 ? "Played yesterday" : `Played ${days} days ago`
}
