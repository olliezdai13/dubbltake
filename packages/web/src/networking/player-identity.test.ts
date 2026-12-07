import { beforeEach, describe, expect, it, vi } from "vitest"
import { claimIdentity, forgetIdentity, forgetLastRoomCode, lastRoom, rememberIdentity } from "./player-identity"

class MemoryStorage {
  private readonly items = new Map<string, string>()
  getItem(key: string) {
    return this.items.get(key) ?? null
  }
  setItem(key: string, value: string) {
    this.items.set(key, value)
  }
}

/** Joins a room as the host would accept it. */
async function join(roomCode: string, name: string) {
  const { identity } = await claimIdentity(roomCode)
  rememberIdentity(roomCode, identity, name)
  return identity
}

describe("the room offered on the landing screen", () => {
  beforeEach(() => {
    vi.stubGlobal("sessionStorage", new MemoryStorage())
    vi.stubGlobal("localStorage", new MemoryStorage())
    vi.stubGlobal("navigator", {})
  })

  it("is the room most recently joined, with the name used", async () => {
    await join("AAAAA", "Ann")
    await join("BBBBB", "Annie")
    expect(lastRoom()).toEqual({ roomCode: "BBBBB", name: "Annie" })
  })

  it("isn't offered after leaving it, and an older room doesn't come back instead", async () => {
    await join("AAAAA", "Ann")
    const identity = await join("BBBBB", "Ann")
    forgetIdentity("BBBBB", identity.playerId)
    expect(lastRoom()).toEqual({ roomCode: null, name: "Ann" })
  })

  it("stays cleared once the player clears the code, as after a reload", async () => {
    await join("AAAAA", "Ann")
    forgetLastRoomCode()
    expect(lastRoom()).toEqual({ roomCode: null, name: "Ann" })
  })

  it("isn't cleared by leaving an older room", async () => {
    const old = await join("AAAAA", "Ann")
    await join("BBBBB", "Ann")
    forgetIdentity("AAAAA", old.playerId)
    expect(lastRoom()).toEqual({ roomCode: "BBBBB", name: "Ann" })
  })

  it("still lets a player who cleared the code re-join as themselves", async () => {
    const identity = await join("AAAAA", "Ann")
    forgetLastRoomCode()
    expect((await claimIdentity("AAAAA")).identity).toEqual(identity)
  })
})
