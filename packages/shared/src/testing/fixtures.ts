/** Small builders for tests: players, scenes and takes with sensible defaults. */

import { DEFAULT_AVATAR } from "../avatar.js"
import { type DubRef, type Player, type SelectedScene } from "../game-state.js"

export function testPlayer(id: string, overrides: Partial<Player> = {}): Player {
  return { id, name: id, avatar: DEFAULT_AVATAR, isHost: false, connected: true, keyHash: null, scenes: {}, ...overrides }
}

/**
 * A scene with the given roles, each a list of clip ids. Every line is
 * `lineMs` long. The hash is made from `hashChar`, so tests can tell
 * scenes apart.
 */
export function testScene(roles: Record<string, string[]>, options: { hashChar?: string; durationMs?: number; lineMs?: number; title?: string } = {}): SelectedScene {
  const { hashChar = "a", durationMs = 10_000, lineMs = 1000, title = "Scene" } = options
  const clipIds = Object.values(roles).flat()
  return {
    sceneHash: hashChar.repeat(64),
    title,
    durationMs,
    roles: Object.entries(roles).map(([id, ids]) => ({ id, name: id.toUpperCase(), clipIds: ids })),
    lineMs: Object.fromEntries(clipIds.map((id) => [id, lineMs])),
  }
}

export function testDub(playerId: string, overrides: Partial<DubRef> = {}): DubRef {
  return { playerId, sha256: "f".repeat(64), bytes: 10, sceneStartMs: 0, takeCount: 1, complete: true, ...overrides }
}
