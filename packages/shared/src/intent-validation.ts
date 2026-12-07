/**
 * Checking what arrives off the wire. Intents are unverified, so the host
 * checks every field before acting on one. Each function returns a clean
 * copy, or null (or undefined, where null is a valid value) if anything in
 * it is wrong.
 */

import type { SubmitTakeIntent } from "./actions.js"
import { MAX_SCENES, type DubbableRole, type GameSettings, type RoleBallot, type SceneStatus, type SelectedScene } from "./game-state.js"
import { isPlayableMode } from "./modes.js"
import { isDubbingTime, isPaceLevel } from "./pace.js"
import { SCENE_LIMITS } from "./scene.js"
import { oneLine, TEXT_LIMITS } from "./text.js"

export const MAX_NAME_LENGTH = TEXT_LIMITS.playerName
export const MAX_CHAT_LENGTH = TEXT_LIMITS.chat
export const MAX_SCENE_TITLE_LENGTH = 200
/** Largest take file accepted: over 3 minutes at the 32 kbps takes are encoded at. */
export const MAX_TAKE_BYTES = 1024 * 1024
const SHA256_PATTERN = /^[0-9a-f]{64}$/
/** Player ids, rejoin keys and their hashes: short and URL-safe. */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{1,128}$/

/** A checked copy of a settings change, or null if any field in it is invalid or it changes nothing. */
export function cleanSettings(value: unknown): Partial<GameSettings> | null {
  if (!isObject(value)) return null
  const out: Partial<GameSettings> = {}
  if ("mode" in value) {
    if (!isPlayableMode(value.mode)) return null
    out.mode = value.mode
  }
  if ("scenes" in value) {
    const scenes = cleanScenes(value.scenes)
    if (!scenes) return null
    out.scenes = scenes
  }
  if ("roleAssignment" in value) {
    if (value.roleAssignment !== "vote" && value.roleAssignment !== "random") return null
    out.roleAssignment = value.roleAssignment
  }
  if ("pace" in value) {
    if (!isPaceLevel(value.pace)) return null
    out.pace = value.pace
  }
  if ("dubbingTime" in value) {
    if (!isDubbingTime(value.dubbingTime)) return null
    out.dubbingTime = value.dubbingTime
  }
  return Object.keys(out).length > 0 ? out : null
}

/** The whole list of scenes, each once. */
function cleanScenes(value: unknown): SelectedScene[] | null {
  if (!Array.isArray(value) || value.length > MAX_SCENES) return null
  const scenes = value.map(cleanScene)
  if (scenes.some((s) => s === null)) return null
  const hashes = scenes.map((s) => s!.sceneHash)
  return new Set(hashes).size === hashes.length ? (scenes as SelectedScene[]) : null
}

function cleanScene(scene: unknown): SelectedScene | null {
  if (!isObject(scene) || typeof scene.sceneHash !== "string" || !SHA256_PATTERN.test(scene.sceneHash)) return null
  const title = cleanText(scene.title, MAX_SCENE_TITLE_LENGTH)
  const roles = cleanRoles(scene.roles)
  if (!title || !roles || roles.length === 0) return null
  if (!isIntIn(scene.durationMs, 1, SCENE_LIMITS.maxDurationMs)) return null
  const lineMs = cleanLineMs(scene.lineMs, roles, scene.durationMs)
  if (!lineMs || (scene.origin !== undefined && scene.origin !== "starter")) return null
  const out: SelectedScene = { sceneHash: scene.sceneHash, title, durationMs: scene.durationMs, roles, lineMs }
  if (scene.origin === "starter") out.origin = "starter"
  return out
}

/** A length for exactly every dubbable line, each within the scene. */
function cleanLineMs(value: unknown, roles: readonly DubbableRole[], durationMs: number): Record<string, number> | null {
  if (!isObject(value)) return null
  const clipIds = roles.flatMap((r) => r.clipIds)
  if (Object.keys(value).length !== clipIds.length) return null
  const out: Record<string, number> = {}
  for (const id of clipIds) {
    const ms = value[id]
    if (!isIntIn(ms, 1, durationMs)) return null
    out[id] = ms
  }
  return out
}

function cleanRoles(value: unknown): DubbableRole[] | null {
  if (!Array.isArray(value) || value.length > SCENE_LIMITS.maxRoles) return null
  const roles: DubbableRole[] = []
  for (const role of value) {
    if (!isObject(role)) return null
    const id = cleanText(role.id, SCENE_LIMITS.maxIdLength)
    const name = cleanText(role.name, SCENE_LIMITS.maxNameLength)
    const clipIds = role.clipIds
    if (!id || !name || !Array.isArray(clipIds) || clipIds.length < 1 || clipIds.length > SCENE_LIMITS.maxClips) return null
    if (!clipIds.every((c) => typeof c === "string" && c.length > 0 && c.length <= SCENE_LIMITS.maxIdLength)) return null
    if (roles.some((r) => r.id === id)) return null
    roles.push({ id, name, clipIds: [...(clipIds as string[])] })
  }
  const allClipIds = roles.flatMap((r) => r.clipIds)
  if (new Set(allClipIds).size !== allClipIds.length || allClipIds.length > SCENE_LIMITS.maxClips) return null
  return roles
}

/** A take's details with every field checked, or null. Whether it's one of the sender's lines is checked separately. */
export function cleanTake(value: unknown, sceneDurationMs: number): SubmitTakeIntent | null {
  if (!isObject(value)) return null
  const { clipId, sha256, bytes, sceneStartMs, takeCount, complete } = value
  if (typeof clipId !== "string" || typeof sha256 !== "string" || !SHA256_PATTERN.test(sha256)) return null
  if (!isIntIn(bytes, 1, MAX_TAKE_BYTES) || !isIntIn(sceneStartMs, 0, sceneDurationMs) || !isIntIn(takeCount, 1, 10_000)) return null
  if (typeof complete !== "boolean") return null
  return { type: "SUBMIT_TAKE", clipId, sha256, bytes, sceneStartMs, takeCount, complete }
}

/** Picks must be distinct roles of the scene. */
export function cleanBallot(value: unknown, roleIds: readonly string[]): RoleBallot | null {
  if (!isObject(value) || !Array.isArray(value.roleIds) || value.roleIds.length > roleIds.length) return null
  if (typeof value.done !== "boolean") return null
  const picks = value.roleIds
  if (!picks.every((id) => typeof id === "string" && roleIds.includes(id))) return null
  if (new Set(picks).size !== picks.length) return null
  return { roleIds: picks as string[], done: value.done }
}

export function sameBallot(a: RoleBallot, b: RoleBallot): boolean {
  return a.done === b.done && a.roleIds.length === b.roleIds.length && a.roleIds.every((id, i) => id === b.roleIds[i])
}

export function cleanSceneStatus(value: unknown): SceneStatus | null {
  if (!isObject(value)) return null
  switch (value.state) {
    case "waiting":
    case "ready":
    case "failed":
      return { state: value.state }
    case "downloading":
      if (typeof value.percent !== "number" || !Number.isFinite(value.percent)) return null
      return { state: "downloading", percent: Math.min(100, Math.max(0, Math.round(value.percent))) }
    default:
      return null
  }
}

export function sameSceneStatus(a: SceneStatus | undefined, b: SceneStatus): boolean {
  return a !== undefined && a.state === b.state && (a.state !== "downloading" || a.percent === (b as typeof a).percent)
}

export function isToken(value: unknown): value is string {
  return typeof value === "string" && TOKEN_PATTERN.test(value)
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null
}

export function isIntIn(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max
}

/** Cleaned one-line text (text.ts) if it's a non-empty string within the limit, otherwise null. */
export function cleanText(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null
  // One line, single spaces, no control or invisible characters (text.ts).
  const text = oneLine(value, Number.POSITIVE_INFINITY)
  return text && Array.from(text).length <= maxLength ? text : null
}
