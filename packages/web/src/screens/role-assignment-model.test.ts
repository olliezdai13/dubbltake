import { describe, expect, it } from "vitest"
import type { DubbableRole } from "@dubbltake/shared"
import { dealtCount, dealTimes, joinNames, ownRoleNames, settledSeats, voteCount, votersByRole } from "./role-assignment-model"

const roles: DubbableRole[] = [
  { id: "cap", name: "The Captain", clipIds: ["c1", "c2"] },
  { id: "bob", name: "Bob", clipIds: ["c3"] },
  { id: "eve", name: "Eve", clipIds: ["c4"] },
]
const players = [{ id: "p1" }, { id: "p2" }, { id: "p3" }]

describe("votersByRole", () => {
  it("lists each role's voters in player order, with every role present", () => {
    const voters = votersByRole(
      roles,
      {
        p3: { roleIds: ["cap"], done: false },
        p1: { roleIds: ["cap", "bob"], done: true },
      },
      players,
    )
    expect(voters.get("cap")).toEqual(["p1", "p3"])
    expect(voters.get("bob")).toEqual(["p1"])
    expect(voters.get("eve")).toEqual([])
    expect(voteCount(voters)).toBe(3)
  })

  it("ignores picks for roles that aren't in the scene, and ballots of players who left", () => {
    const voters = votersByRole(
      roles,
      {
        p1: { roleIds: ["ghost"], done: false },
        gone: { roleIds: ["bob"], done: false },
      },
      players,
    )
    expect(voteCount(voters)).toBe(0)
  })
})

describe("settledSeats", () => {
  it("keeps winners who voted for their role, and marks dealt-out roles to drop in", () => {
    const seats = settledSeats(
      roles,
      { p1: { roleIds: ["cap", "bob"], done: true }, p2: { roleIds: ["cap"], done: true } },
      [
        { roleId: "cap", playerId: "p1" },
        { roleId: "bob", playerId: "p2" },
        { roleId: "eve", playerId: "p3" },
      ],
    )
    expect(seats.get("cap")).toEqual({ playerId: "p1", voted: true })
    expect(seats.get("bob")).toEqual({ playerId: "p2", voted: false })
    // No ballot at all: dealt.
    expect(seats.get("eve")).toEqual({ playerId: "p3", voted: false })
  })
})

describe("dealTimes", () => {
  it("deals one role per slot, a little into each slot", () => {
    const times = dealTimes(3, 10_000, 800)
    expect(times).toEqual([10_320, 11_120, 11_920])
    expect(dealtCount(times, 10_000)).toBe(0)
    expect(dealtCount(times, 11_120)).toBe(2)
    expect(dealtCount(times, 99_999)).toBe(3)
  })
})

describe("ownRoleNames", () => {
  const cast = [
    { roleId: "cap", playerId: "p1" },
    { roleId: "bob", playerId: "p2" },
    { roleId: "eve", playerId: "p1" },
  ]

  it("names every role the player got, in scene order", () => {
    expect(ownRoleNames(roles, cast, "p1")).toEqual(["The Captain", "Eve"])
    expect(ownRoleNames(roles, cast, "p2")).toEqual(["Bob"])
  })

  it("is empty for a player with no role", () => {
    expect(ownRoleNames(roles, cast, "p3")).toEqual([])
  })

  it("joins names readably", () => {
    expect(joinNames(["A", "B", "C"])).toBe("A, B and C")
    expect(joinNames([])).toBe("")
  })
})
