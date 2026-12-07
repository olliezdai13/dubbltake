/**
 * Who this browser is in each room it has joined: a player id and a secret key,
 * made up here, so a closed or reloaded tab can re-join as the same player. The
 * host only ever stores the key's hash.
 *
 * Kept per room code in localStorage (survives closing the browser) and
 * sessionStorage (this tab's own, which wins on a reload). Two tabs of one
 * browser in the same room must be different players, so a tab holds a Web Lock
 * on the identity it's using; another tab finds it taken and makes a new one.
 *
 * Separately, the room to offer re-joining on the landing screen, and the name
 * last used. That's only ever the room most recently joined, and the offer goes
 * once the player leaves it, is turned away, edits or clears the code, or hosts
 * a room.
 */

import { hashRejoinKey } from "@dubbltake/shared"

export interface PlayerIdentity {
  playerId: string
  key: string
  keyHash: string
}

interface StoredIdentity extends PlayerIdentity {
  name: string
  savedAt: number
}

type Store = Record<string, StoredIdentity>

/** What the landing screen fills in. `roomCode` is null once there's no room to offer. */
export interface LastRoom {
  roomCode: string | null
  name: string
}

interface StoredLastRoom extends LastRoom {
  savedAt: number
}

const STORAGE_KEY = "dubbltake.identities"
const LAST_ROOM_KEY = "dubbltake.lastRoom"
/** Rooms are short-lived, so forget identities after a day. */
const MAX_AGE_MS = 24 * 60 * 60 * 1000

/**
 * The identity to join `roomCode` with: this tab's, else this browser's,
 * else a new one. Call `release` on leaving the room.
 */
export async function claimIdentity(roomCode: string): Promise<{ identity: PlayerIdentity; release: () => void }> {
  const candidates = [read(tabStorage())[roomCode], read(browserStorage())[roomCode]].filter(isFresh)
  for (const stored of candidates) {
    const release = await tryLock(stored.playerId)
    if (release) return { identity: { playerId: stored.playerId, key: stored.key, keyHash: stored.keyHash }, release }
  }
  const identity = await newIdentity()
  return { identity, release: (await tryLock(identity.playerId)) ?? (() => {}) }
}

/** Remembers the identity that joined `roomCode`, once the host has accepted it. */
export function rememberIdentity(roomCode: string, identity: PlayerIdentity, name: string): void {
  const stored: StoredIdentity = { ...identity, name, savedAt: Date.now() }
  for (const storage of [tabStorage(), browserStorage()]) {
    const store = Object.fromEntries(Object.entries(read(storage)).filter(([, s]) => isFresh(s)))
    write(storage, { ...store, [roomCode]: stored })
    writeLastRoom(storage, { roomCode, name, savedAt: stored.savedAt })
  }
}

/**
 * Forgets a stored identity, after leaving the room on purpose or the host
 * not recognizing it, so the next join starts afresh. The landing screen
 * stops offering that room.
 */
export function forgetIdentity(roomCode: string, playerId: string): void {
  for (const storage of [tabStorage(), browserStorage()]) {
    const store = read(storage)
    if (store[roomCode]?.playerId === playerId) {
      delete store[roomCode]
      write(storage, store)
    }
  }
  forgetLastRoomCode(roomCode)
}

/** The room this tab, or else this browser, most recently joined, to offer re-joining it, and the name used. */
export function lastRoom(): LastRoom | null {
  for (const storage of [tabStorage(), browserStorage()]) {
    const last = readLastRoom(storage)
    if (!last) continue
    const fresh = Date.now() - last.savedAt < MAX_AGE_MS
    return { roomCode: fresh ? last.roomCode : null, name: last.name }
  }
  return null
}

/**
 * Stops offering a room on the landing screen, keeping the name. Only the
 * given room, if one is given, so leaving an old room doesn't clear a newer one.
 */
export function forgetLastRoomCode(roomCode?: string): void {
  for (const storage of [tabStorage(), browserStorage()]) {
    const last = readLastRoom(storage)
    if (!last || last.roomCode === null || (roomCode !== undefined && last.roomCode !== roomCode)) continue
    writeLastRoom(storage, { ...last, roomCode: null })
  }
}

/** A new identity, e.g. for the host player, who never re-joins and so needs nothing stored. */
export async function newIdentity(): Promise<PlayerIdentity> {
  const key = randomHex(32)
  return { playerId: randomHex(16), key, keyHash: await hashRejoinKey(key) }
}

function randomHex(bytes: number): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, "0")).join("")
}

function isFresh(stored: StoredIdentity | undefined): stored is StoredIdentity {
  return !!stored && Date.now() - stored.savedAt < MAX_AGE_MS
}

/** Holds a lock named after the player id until released. Null if another tab holds it. */
function tryLock(playerId: string): Promise<(() => void) | null> {
  // Without Web Locks (an insecure origin), just share.
  if (!navigator.locks) return Promise.resolve(() => {})
  return new Promise((resolve) => {
    void navigator.locks.request(`dubbltake-player-${playerId}`, { ifAvailable: true }, (lock) => {
      if (!lock) return resolve(null)
      return new Promise<void>((release) => resolve(() => release()))
    })
  })
}

// Storage can be missing, full or blocked (private windows), so failures just mean no re-joining.
function tabStorage(): Storage | null {
  try {
    return sessionStorage
  } catch {
    return null
  }
}

function browserStorage(): Storage | null {
  try {
    return localStorage
  } catch {
    return null
  }
}

function read(storage: Storage | null): Store {
  if (!storage) return {}
  try {
    const parsed: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? "{}")
    return typeof parsed === "object" && parsed !== null ? (parsed as Store) : {}
  } catch {
    return {}
  }
}

function readLastRoom(storage: Storage | null): StoredLastRoom | null {
  if (!storage) return null
  try {
    const parsed: unknown = JSON.parse(storage.getItem(LAST_ROOM_KEY) ?? "null")
    if (typeof parsed !== "object" || parsed === null) return null
    const { roomCode, name, savedAt } = parsed as Record<string, unknown>
    if ((roomCode !== null && typeof roomCode !== "string") || typeof name !== "string" || typeof savedAt !== "number") return null
    return { roomCode, name, savedAt }
  } catch {
    return null
  }
}

function writeLastRoom(storage: Storage | null, last: StoredLastRoom): void {
  try {
    storage?.setItem(LAST_ROOM_KEY, JSON.stringify(last))
  } catch {
    // Best effort.
  }
}

function write(storage: Storage | null, store: Store): void {
  try {
    if (!storage) return
    storage.setItem(STORAGE_KEY, JSON.stringify(store))
  } catch {
    // Best effort.
  }
}
