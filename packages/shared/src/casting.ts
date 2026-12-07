/**
 * Deciding who voices which role each round.
 *
 * Runs on the host only. `random` is injected so tests can fix it, and the
 * result travels inside the CAST_ROLES action, so clients never draw their own.
 *
 * The rules:
 * - Every role goes to a player, and a player may hold several.
 * - Nobody spectates unless there are more players than roles. Then the
 *   extra players spectate, and spectating rotates: nobody sits out twice
 *   before everyone has sat out once.
 * - With voting, spectators are decided after the vote, from players who
 *   didn't get a role they voted for, among those the rotation allows.
 * - Roles nobody wins are dealt to the players with the fewest roles.
 */

import type { PlayerId, RoleBallot, RoleCasting } from "./game-state.js"

/** A player who can be cast, with how many rounds they've sat out so far. */
export interface CastablePlayer {
  id: PlayerId
  sitOuts: number
}

export interface Casting {
  /** One entry per role, in the order the roles were given. */
  cast: RoleCasting[]
  /** Players sitting this round out, in player order. */
  spectators: PlayerId[]
}

/**
 * Who sits out, as far as the rotation decides it. With `k` spectators
 * needed, players who have sat out fewer times than the k-th fewest must
 * sit out (`mustSit`), players level with it may (`maySit`, of whom `more`
 * are needed), and everyone else plays.
 */
export interface Rotation {
  mustSit: PlayerId[]
  maySit: PlayerId[]
  more: number
}

export function spectatorRotation(players: readonly CastablePlayer[], roleCount: number): Rotation {
  const k = Math.max(0, players.length - roleCount)
  if (k === 0) return { mustSit: [], maySit: [], more: 0 }
  const threshold = [...players].sort((a, b) => a.sitOuts - b.sitOuts)[k - 1].sitOuts
  const mustSit = players.filter((p) => p.sitOuts < threshold).map((p) => p.id)
  const maySit = players.filter((p) => p.sitOuts === threshold).map((p) => p.id)
  return { mustSit, maySit, more: k - mustSit.length }
}

/**
 * Casts a round. `ballots` holds each player's picks (only players in
 * `players` count); with no ballots at all, this is random role
 * assignment.
 *
 * With voting, players take turns choosing in a snake draft: an order that
 * reverses each pass, so everyone gets a turn before anyone gets a second
 * role. Players who have sat out more go first, and the rest are in random
 * order. On their turn, a player takes one free role they picked, the one
 * the fewest others still want, so a pick nobody else wanted isn't
 * wasted. When some must spectate, everyone gets one pass at most.
 */
export function castRound(
  roleIds: readonly string[],
  players: readonly CastablePlayer[],
  ballots: ReadonlyMap<PlayerId, Pick<RoleBallot, "roleIds">>,
  random: () => number,
): Casting {
  const order = new Map(players.map((p, i) => [p.id, i]))
  const inPlayerOrder = (ids: Iterable<PlayerId>) => [...ids].sort((a, b) => order.get(a)! - order.get(b)!)
  if (players.length === 0 || roleIds.length === 0) return { cast: [], spectators: inPlayerOrder(players.map((p) => p.id)) }

  const rotation = spectatorRotation(players, roleIds.length)
  const mustSit = new Set(rotation.mustSit)
  const sitOuts = new Map(players.map((p) => [p.id, p.sitOuts]))
  // Most sat out first, ties in random order.
  const drafters = shuffle(
    players.filter((p) => !mustSit.has(p.id)).map((p) => p.id),
    random,
  ).sort((a, b) => sitOuts.get(b)! - sitOuts.get(a)!)

  const valid = new Set(roleIds)
  const wants = new Map<PlayerId, Set<string>>()
  for (const id of drafters) {
    const picks = new Set((ballots.get(id)?.roleIds ?? []).filter((r) => valid.has(r)))
    if (picks.size > 0) wants.set(id, picks)
  }

  const holder = new Map<string, PlayerId>()
  const free = (roleId: string) => !holder.has(roleId)
  const otherWanters = (roleId: string, playerId: PlayerId) =>
    [...wants].filter(([other, picks]) => other !== playerId && picks.has(roleId)).length
  const rolesHeld = (id: PlayerId) => [...holder.values()].filter((p) => p === id).length
  const onePass = rotation.more > 0 || rotation.mustSit.length > 0
  let turnOrder = drafters.filter((id) => wants.has(id))
  let assigned = true
  while (assigned) {
    assigned = false
    for (const playerId of turnOrder) {
      const options = [...wants.get(playerId)!].filter(free)
      if (options.length === 0) continue
      // A second role only while there are enough left for everyone without one.
      if (rolesHeld(playerId) > 0) {
        const freeCount = roleIds.filter(free).length
        const roleless = drafters.filter((id) => id !== playerId && rolesHeld(id) === 0).length
        if (freeCount - 1 < roleless) continue
      }
      const fewest = Math.min(...options.map((id) => otherWanters(id, playerId)))
      const best = options.filter((id) => otherWanters(id, playerId) === fewest)
      holder.set(best[Math.floor(random() * best.length)], playerId)
      assigned = true
    }
    if (onePass) break
    turnOrder = [...turnOrder].reverse()
  }

  // Spectators the rotation leaves open: first those who didn't get a role
  // they voted for, at random, then whoever drafted last.
  const maySit = rotation.maySit
  const without = shuffle(maySit.filter((id) => rolesHeld(id) === 0), random)
  const withRoles = drafters.filter((id) => maySit.includes(id) && rolesHeld(id) > 0).reverse()
  const spectators = new Set([...rotation.mustSit, ...[...without, ...withRoles].slice(0, rotation.more)])
  for (const [roleId, playerId] of holder) if (spectators.has(playerId)) holder.delete(roleId)

  // Roles nobody won go to whoever has the fewest roles, ties at random.
  const count = new Map(drafters.filter((id) => !spectators.has(id)).map((id) => [id, rolesHeld(id)]))
  for (const roleId of shuffle(roleIds.filter(free), random)) {
    const fewest = Math.min(...count.values())
    const candidates = [...count].filter(([, n]) => n === fewest).map(([id]) => id)
    const playerId = candidates[Math.floor(random() * candidates.length)]
    holder.set(roleId, playerId)
    count.set(playerId, fewest + 1)
  }

  return {
    cast: roleIds.map((roleId) => ({ roleId, playerId: holder.get(roleId)! })),
    spectators: inPlayerOrder(spectators),
  }
}

/** Fisher-Yates, on a copy. */
export function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}
