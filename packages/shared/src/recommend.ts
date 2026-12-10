/**
 * Scene recommendations for the Scene library's shelves. Pure, so ideas are
 * easy to try: a recommender is one `score` function, registered in
 * RECOMMENDERS, and ACTIVE_RECOMMENDER says which one the shelves use. Shelves
 * only call the functions at the bottom.
 */

/** What a recommender knows about a scene. */
export interface RecScene {
  sceneHash: string
  /** Roles with lines. */
  roles: number
  durationMs: number
}

export interface RecContext {
  /** Players in the room. */
  players: number
  /** Scenes this browser played most recently, newest first (at most RECENT_SCENES_MAX). */
  recent: readonly string[]
  /** For the small shuffle: the same seed gives the same order. The room code. */
  seed: string
}

export interface Recommender {
  id: string
  /** How good a pick the scene is right now, from 0 to about 1. */
  score(scene: RecScene, ctx: RecContext): number
}

/** How many recently played scenes are remembered: 3 full games. */
export const RECENT_SCENES_MAX = 15
/** Scenes this long or shorter go on the "Short, quick scenes" shelf. */
export const QUICK_SCENE_MS = 60_000
/** The least fit a scene needs for the "Good for N players" shelf. */
export const GOOD_FIT_MIN = 0.65
/** Minimum scenes on the "Good for N players" shelf when that many exist. */
export const GOOD_FIT_MIN_COUNT = 3
/** How far the shuffle moves a score either way, so near-ties vary between rooms. */
export const JITTER = 0.03

/** Each player left out has to spectate: a big cost. */
const SPECTATOR_COST = 0.35
/** Each role someone has to voice as well as their own: a small cost. */
const DOUBLE_UP_COST = 0.1
/** The freshness of the scene just played; older plays climb evenly back towards 1. */
const JUST_PLAYED = 0.3

/** A one-role scene in a room of two or more: one player dubs and everyone else watches. Never recommended there. */
export function isSoloSceneForGroup(roles: number, players: number): boolean {
  return roles === 1 && players >= 2
}

/** How well a scene's roles suit the room: 1 when everyone gets exactly one role, 0 for a solo scene in a group. */
export function fitFor(roles: number, players: number): number {
  if (isSoloSceneForGroup(roles, players)) return 0
  const fit = roles === players ? 1 : roles < players ? 1 - SPECTATOR_COST * (players - roles) : 1 - DOUBLE_UP_COST * (roles - players)
  return Math.min(1, Math.max(0, fit))
}

/** 1 for a scene not played lately; JUST_PLAYED for the last one played, rising evenly to nearly 1 for the oldest remembered. */
export function freshnessOf(sceneHash: string, recent: readonly string[]): number {
  const i = recent.indexOf(sceneHash)
  if (i === -1) return 1
  return JUST_PLAYED + ((1 - JUST_PLAYED) * i) / RECENT_SCENES_MAX
}

/** A steady number in [-JITTER, JITTER] for a scene and seed (FNV-1a), so the order holds still while you look. */
export function jitterOf(sceneHash: string, seed: string): number {
  let h = 0x811c9dc5
  for (const ch of `${seed}:${sceneHash}`) {
    h ^= ch.charCodeAt(0)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return (h / 0xffffffff) * 2 * JITTER - JITTER
}

/** Fit for the room, times how fresh the scene is. */
export const fitFresh: Recommender = {
  id: "fit-fresh-v1",
  score: (scene, ctx) => fitFor(scene.roles, ctx.players) * freshnessOf(scene.sceneHash, ctx.recent),
}

/** Fit alone, ignoring what was played. For comparing. */
export const fitOnly: Recommender = {
  id: "fit-only",
  score: (scene, ctx) => fitFor(scene.roles, ctx.players),
}

export const RECOMMENDERS: Readonly<Record<string, Recommender>> = { [fitFresh.id]: fitFresh, [fitOnly.id]: fitOnly }
export const ACTIVE_RECOMMENDER = fitFresh.id

/** A recommender by id, or the active one. */
export function recommenderFor(id?: string | null): Recommender {
  return (id && RECOMMENDERS[id]) || RECOMMENDERS[ACTIVE_RECOMMENDER]
}

/** Scenes best first by `rank`, with the small shuffle. */
function byScore<T extends RecScene>(scenes: readonly T[], ctx: RecContext, rank: (s: T) => number): T[] {
  const scored = scenes.map((s) => ({ s, v: rank(s) + jitterOf(s.sceneHash, ctx.seed) }))
  return scored.sort((a, b) => b.v - a.v).map((x) => x.s)
}

/** Every scene, best first: "Recommended" in All scenes. Solo scenes in a group score 0, so they come last. */
export function recommended<T extends RecScene>(scenes: readonly T[], ctx: RecContext, rec: Recommender = recommenderFor()): T[] {
  return byScore(scenes, ctx, (s) => rec.score(s, ctx))
}

/** Whether a scene fits the room's player count (at 1 player, any scene works). */
export function isGoodFit(roles: number, players: number): boolean {
  return players <= 1 || fitFor(roles, players) >= GOOD_FIT_MIN
}

/** The "Good for N players" shelf: scenes that fit the room well, best first, backfilling if too few clear GOOD_FIT_MIN. */
export function goodForPlayers<T extends RecScene>(scenes: readonly T[], ctx: RecContext, rec: Recommender = recommenderFor()): T[] {
  if (ctx.players <= 1) return recommended(scenes, ctx, rec)
  const fits = recommended(
    scenes.filter((s) => fitFor(s.roles, ctx.players) >= GOOD_FIT_MIN),
    ctx,
    rec,
  )
  // Backfilling never reaches for a solo scene.
  const candidates = scenes.filter((s) => !isSoloSceneForGroup(s.roles, ctx.players))
  if (fits.length >= GOOD_FIT_MIN_COUNT || fits.length === candidates.length) return fits
  const seen = new Set(fits)
  const rest = recommended(
    candidates.filter((s) => !seen.has(s)),
    ctx,
    rec,
  )
  return [...fits, ...rest.slice(0, GOOD_FIT_MIN_COUNT - fits.length)]
}

/** The "Short, quick scenes" shelf: a minute or less, the least recently played first. Not solo scenes, in a group. */
export function quickScenes<T extends RecScene>(scenes: readonly T[], ctx: RecContext): T[] {
  return byScore(
    scenes.filter((s) => s.durationMs <= QUICK_SCENE_MS && !isSoloSceneForGroup(s.roles, ctx.players)),
    ctx,
    (s) => freshnessOf(s.sceneHash, ctx.recent),
  )
}

/** The "Players' votes" shelf: most votes first, then the best pick. Scenes nobody voted for are left out. */
export function mostVoted<T extends RecScene>(scenes: readonly T[], votes: Readonly<Record<string, readonly string[]>>, ctx: RecContext, rec: Recommender = recommenderFor()): T[] {
  const count = (s: T) => votes[s.sceneHash]?.length ?? 0
  return byScore(
    scenes.filter((s) => count(s) > 0),
    ctx,
    (s) => count(s) * 10 + rec.score(s, ctx),
  )
}

/** A recently played list with one more scene played: newest first, no repeats, at most RECENT_SCENES_MAX. */
export function withPlayed(recent: readonly string[], sceneHash: string): string[] {
  return [sceneHash, ...recent.filter((h) => h !== sceneHash)].slice(0, RECENT_SCENES_MAX)
}
