/**
 * The pure parts of the Role assignment screen: who is on which card, and
 * when each role is dealt in the random-assignment animation. Kept apart
 * from the component so they can be tested without a browser.
 */

import type { DubbableRole, Player, RoleBallot, RoleCasting } from "@dubbltake/shared"

/** The players voting for each role, in player order, by role id. */
export function votersByRole(
  roles: readonly DubbableRole[],
  ballots: Readonly<Record<string, RoleBallot>>,
  players: readonly Pick<Player, "id">[],
): Map<string, string[]> {
  const out = new Map<string, string[]>(roles.map((role) => [role.id, []]))
  for (const player of players) {
    for (const roleId of ballots[player.id]?.roleIds ?? []) out.get(roleId)?.push(player.id)
  }
  return out
}

/** Where a role's player came from once a vote closes. */
export interface SettledSeat {
  playerId: string
  /** They voted for it, so their avatar is already on the card and stays. Otherwise it was dealt to them and drops in. */
  voted: boolean
}

/**
 * Once the role vote closes and the cast is in: who sits on each card,
 * by role id. Voters who didn't get it leave the card.
 */
export function settledSeats(
  roles: readonly DubbableRole[],
  ballots: Readonly<Record<string, RoleBallot>>,
  cast: readonly RoleCasting[],
): Map<string, SettledSeat> {
  const out = new Map<string, SettledSeat>()
  for (const role of roles) {
    const playerId = cast.find((c) => c.roleId === role.id)?.playerId
    if (playerId === undefined) continue
    out.set(role.id, { playerId, voted: ballots[playerId]?.roleIds.includes(role.id) ?? false })
  }
  return out
}

/** How many votes are on the cards in total, so a new one landing can play its sound. */
export function voteCount(voters: ReadonlyMap<string, readonly string[]>): number {
  let n = 0
  for (const ids of voters.values()) n += ids.length
  return n
}

/**
 * With random assignment, when each role is dealt on the host clock, one
 * role at a time in scene order. A role lands a little after its slot
 * opens, so the first one doesn't arrive on the same frame as the screen.
 */
export function dealTimes(roleCount: number, startsAt: number, perRoleMs: number): number[] {
  return Array.from({ length: roleCount }, (_, i) => startsAt + perRoleMs * i + perRoleMs * 0.4)
}

/** Roles dealt by host time `now`, given their deal times. */
export function dealtCount(times: readonly number[], now: number): number {
  return times.filter((t) => t <= now).length
}

/** "The Captain", "The Captain and Bob", "The Captain, Bob and Eve". */
export function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? ""
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
}

/** The names of the roles a player got, in scene order. None: they're spectating. */
export function ownRoleNames(roles: readonly DubbableRole[], cast: readonly RoleCasting[], ownId: string): string[] {
  return roles.filter((role) => cast.some((c) => c.roleId === role.id && c.playerId === ownId)).map((r) => r.name)
}
