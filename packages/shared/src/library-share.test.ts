/**
 * Everyone's scenes in the room, end to end: a HostRoom with a library,
 * players joined over the fake network, each with a library of their own
 * and a PlayerLibraryShare on a tapped transport, as the web app wires them.
 */

import { beforeEach, describe, expect, it } from "vitest"
import { DEFAULT_AVATAR } from "./avatar.js"
import { GameClient, type JoinRequest } from "./game-client.js"
import { hashRejoinKey } from "./host-session.js"
import { HostRoom } from "./host-room.js"
import {
  cleanLibraryMessage,
  isLibraryMessage,
  libraryPort,
  PlayerLibraryShare,
  SharedFileReader,
  sharedInfoOf,
  type RoomLibrary,
  type RoomScene,
  type SharedSceneInfo,
} from "./library-share.js"
import { tapClientTransport } from "./message-tap.js"
import { sceneFiles } from "./scene.js"
import { packDubbl, type ScenePackage } from "./scene-package.js"
import { MemoryLibraryStorage, SceneLibrary } from "./scene-library.js"
import { FakeNetwork, type FakeNetworkClient } from "./testing/fake-network.js"
import { libraryScene } from "./testing/library-fixtures.js"

async function identity(name: string, playerId: string): Promise<JoinRequest> {
  const key = `key-${playerId}`
  return { name, avatar: DEFAULT_AVATAR, playerId, key, keyHash: await hashRejoinKey(key) }
}

interface Player {
  library: SceneLibrary
  share: PlayerLibraryShare
  client: GameClient
  transport: FakeNetworkClient
}

const NAMES = new Map([
  ["hosty", "Hosty"],
  ["ann", "Ann"],
  ["bob", "Bob"],
])

describe("everyone's scenes in the room", () => {
  let network: FakeNetwork
  let room: HostRoom
  let hostLibrary: SceneLibrary
  let alpha: ScenePackage
  let beta: ScenePackage

  async function openRoom(read?: (sha256: string) => Promise<Uint8Array | undefined>) {
    network = new FakeNetwork()
    const port = libraryPort(hostLibrary)
    room = new HostRoom(network.host, { host: await identity("Hosty", "hosty"), library: read ? { ...port, readFile: read } : port })
    room.library!.room.setNames(NAMES)
    await network.flush()
  }

  beforeEach(async () => {
    hostLibrary = await SceneLibrary.open(new MemoryLibraryStorage())
    alpha = await libraryScene("alpha", { video: "shared video" })
    beta = await libraryScene("beta", { video: "shared video" })
    await hostLibrary.add(alpha, { via: "upload" })
    await hostLibrary.add(beta, { via: "upload" })
    await openRoom()
  })

  async function join(name: string, playerId: string, existing?: Player, peerId = playerId): Promise<Player> {
    const library = existing?.library ?? (await SceneLibrary.open(new MemoryLibraryStorage()))
    const share = existing?.share ?? new PlayerLibraryShare({ library: libraryPort(library) })
    share.room.setNames(NAMES)
    const transport = network.connect(peerId)
    const tapped = tapClientTransport(
      transport,
      isLibraryMessage,
      (message) => {
        const clean = cleanLibraryMessage(message)
        if (clean) share.handle(clean)
      },
      (link) => share.useFileLink(link, (message) => transport.send(message)),
    )
    const client = new GameClient(tapped, { localSource: library.source, serveFiles: share.serve })
    const joined = client.join(await identity(name, playerId))
    await network.flush()
    await joined
    await network.flush()
    return { library, share, client, transport }
  }

  const hashes = (r: RoomLibrary) => r.getView().scenes!.map((s) => s.sceneHash).sort()
  const listed = (r: RoomLibrary, scene: ScenePackage): RoomScene => r.getView().scenes!.find((s) => s.sceneHash === scene.sceneHash)!

  describe("the host's scenes", () => {
    it("are listed to a player who joins, catalog-level only", async () => {
      const ann = await join("Ann", "ann")
      expect(hashes(ann.share.room)).toEqual([alpha.sceneHash, beta.sceneHash].sort())
      expect(listed(ann.share.room, alpha).owners).toEqual(["hosty"])
      expect(ann.library.getScenes()).toEqual([])
      expect(ann.transport.files.requested).toEqual([])
    })

    it("come straight into the player's library, exactly as the host has them", async () => {
      const ann = await join("Ann", "ann")
      ann.share.room.get([listed(ann.share.room, alpha)])
      expect(ann.share.room.getView().gets[alpha.sceneHash]).toBeDefined()
      await network.flush()
      expect(ann.share.room.getView().gets).toEqual({})
      expect(ann.library.get(alpha.sceneHash)).toMatchObject({ via: "shared", sharedBy: "Hosty" })
      expect(packDubbl(await ann.library.loadPackage(alpha.sceneHash))).toEqual(packDubbl(alpha))
    })

    it("all come, skipping what the player has and fetching shared files once", async () => {
      const ann = await join("Ann", "ann")
      await ann.library.add(alpha, { via: "upload" })
      await network.flush()
      ann.share.room.get(ann.share.room.getView().scenes!)
      await network.flush()
      expect(ann.library.has(beta.sceneHash)).toBe(true)
      expect(ann.transport.files.requested).not.toContain(alpha.sceneHash)
      // Beta's video is alpha's, which Ann has.
      expect(ann.transport.files.requested).not.toContain(alpha.manifest.media.original.sha256)
    })

    it("replace the versions the player chose to replace", async () => {
      const ann = await join("Ann", "ann")
      const theirs = await libraryScene("alpha", { line: "an older cut" })
      await ann.library.add(theirs, { via: "upload" })
      ann.share.room.get([listed(ann.share.room, alpha)], new Map([[alpha.sceneHash, [theirs.sceneHash]]]))
      await network.flush()
      expect(ann.library.getScenes().map((s) => s.sceneHash)).toEqual([alpha.sceneHash])
    })

    it("are the only library files served, with their pictures", async () => {
      const ann = await join("Ann", "ann")
      const gamma = await libraryScene("gamma")
      const unlisted = ann.transport.files.request(gamma.manifest.media.voice.sha256, { maxBytes: 1e6 }).then(
        () => "sent",
        () => "refused",
      )
      const thumb = ann.share.room.thumbnail(alpha.manifest.thumbnail!.sha256)
      await network.flush()
      expect(await unlisted).toBe("refused")
      expect(await thumb).toEqual(alpha.files.get(alpha.manifest.thumbnail!.sha256))
    })

    it("are listed again as the host's library changes", async () => {
      const ann = await join("Ann", "ann")
      const gamma = await libraryScene("gamma")
      await hostLibrary.add(gamma, { via: "upload" })
      await network.flush()
      expect(hashes(ann.share.room)).toContain(gamma.sceneHash)
    })
  })

  describe("players' scenes", () => {
    it("are listed to the host and the other players, never back to their own player", async () => {
      const ann = await join("Ann", "ann")
      const gamma = await libraryScene("gamma")
      await ann.library.add(gamma, { via: "upload" })
      const bob = await join("Bob", "bob")
      await network.flush()
      expect(listed(room.library!.room, gamma).owners).toEqual(["ann"])
      expect(listed(bob.share.room, gamma).owners).toEqual(["ann"])
      expect(hashes(ann.share.room)).not.toContain(gamma.sceneHash)
      // The host doesn't list its own scenes to itself.
      expect(hashes(room.library!.room)).toEqual([gamma.sceneHash])
    })

    it("name everyone who has a scene, the host first", async () => {
      const ann = await join("Ann", "ann")
      await ann.library.add(alpha, { via: "upload" })
      const bob = await join("Bob", "bob")
      await network.flush()
      expect(listed(bob.share.room, alpha).owners).toEqual(["hosty", "ann"])
    })

    it("come into the host's library from the player who has them", async () => {
      const ann = await join("Ann", "ann")
      const gamma = await libraryScene("gamma")
      await ann.library.add(gamma, { via: "upload" })
      await network.flush()
      room.library!.room.get([listed(room.library!.room, gamma)])
      await network.flush()
      expect(room.library!.room.getView().gets).toEqual({})
      expect(hostLibrary.get(gamma.sceneHash)).toMatchObject({ via: "shared", sharedBy: "Ann" })
      expect(packDubbl(await hostLibrary.loadPackage(gamma.sceneHash))).toEqual(packDubbl(gamma))
    })

    it("stay with the host once it has them, listed as the host's, when their player removes them", async () => {
      const ann = await join("Ann", "ann")
      const gamma = await libraryScene("gamma")
      await ann.library.add(gamma, { via: "upload" })
      await network.flush()
      room.library!.room.get([listed(room.library!.room, gamma)])
      await network.flush()
      await ann.library.remove([gamma.sceneHash])
      await network.flush()
      expect(hostLibrary.has(gamma.sceneHash)).toBe(true)
      expect(listed(ann.share.room, gamma).owners).toEqual(["hosty"])
    })

    it("go from one player to another through the host, exactly as they are", async () => {
      const ann = await join("Ann", "ann")
      const gamma = await libraryScene("gamma")
      await ann.library.add(gamma, { via: "upload" })
      const bob = await join("Bob", "bob")
      await network.flush()
      bob.share.room.get([listed(bob.share.room, gamma)])
      await network.flush()
      expect(bob.share.room.getView().gets).toEqual({})
      expect(bob.library.get(gamma.sceneHash)).toMatchObject({ sharedBy: "Ann" })
      expect(packDubbl(await bob.library.loadPackage(gamma.sceneHash))).toEqual(packDubbl(gamma))
      // Passed on, not kept: the host's library doesn't change.
      expect(hostLibrary.has(gamma.sceneHash)).toBe(false)
    })

    it("are the only files the host asks a player for, and passes on", async () => {
      const ann = await join("Ann", "ann")
      const bob = await join("Bob", "bob")
      const gamma = await libraryScene("gamma")
      // In Ann's storage, but not one of her scenes.
      await ann.library.keepFile(gamma.manifest.media.voice.sha256, gamma.files.get(gamma.manifest.media.voice.sha256)!)
      const asked = bob.transport.files.request(gamma.manifest.media.voice.sha256, { maxBytes: 1e6 }).then(
        () => "sent",
        () => "refused",
      )
      await network.flush()
      expect(await asked).toBe("refused")
      expect(ann.share.serve(gamma.manifest.media.voice.sha256)).toBeUndefined()
    })

    it("leave the listing when their player leaves, and a get from them fails", async () => {
      const ann = await join("Ann", "ann")
      const gamma = await libraryScene("gamma")
      await ann.library.add(gamma, { via: "upload" })
      const bob = await join("Bob", "bob")
      await network.flush()
      const theirs = listed(bob.share.room, gamma)
      network.drop("ann")
      await network.flush()
      expect(hashes(bob.share.room)).not.toContain(gamma.sceneHash)
      bob.share.room.get([theirs])
      await network.flush()
      expect(bob.share.room.getView().gets[gamma.sceneHash]).toMatchObject({ state: "failed" })
    })
  })

  it("says a get failed when the host no longer has the scene, and carries on with the rest", async () => {
    const ann = await join("Ann", "ann")
    const [a, b] = [listed(ann.share.room, alpha), listed(ann.share.room, beta)]
    await hostLibrary.remove([alpha.sceneHash])
    ann.share.room.get([a, b])
    await network.flush()
    expect(ann.share.room.getView().gets[alpha.sceneHash]).toMatchObject({ state: "failed" })
    expect(ann.library.has(beta.sceneHash)).toBe(true)
  })

  it("stops getting when asked, keeping what's in", async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    let reads = 0
    await openRoom(async (sha256) => {
      if (++reads > 2) await gate
      return hostLibrary.readFile(sha256)
    })
    const ann = await join("Ann", "ann")
    ann.share.room.get(ann.share.room.getView().scenes!)
    await network.flush()
    ann.share.room.stop()
    release()
    await network.flush()
    expect(ann.share.room.getView().gets).toEqual({})
    expect(ann.library.getScenes()).toEqual([])
  })

  it("carries on after the player drops and re-joins, without fetching what already came", async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    let reads = 0
    await openRoom(async (sha256) => {
      if (++reads > 4) await gate
      return hostLibrary.readFile(sha256)
    })
    const ann = await join("Ann", "ann")
    ann.share.room.get(ann.share.room.getView().scenes!)
    await network.flush()
    network.drop("ann")
    await network.flush()
    expect(Object.values(ann.share.room.getView().gets).map((g) => g.state)).toEqual(["queued", "queued"])
    const keptBefore = ann.transport.files.requested.filter((h) => ann.library.hasFile(h))
    expect(keptBefore.length).toBeGreaterThan(0)

    release()
    const again = await join("Ann", "ann", ann, "ann-2")
    await network.flush()
    expect(again.share.room.getView().gets).toEqual({})
    expect(again.library.getScenes()).toHaveLength(2)
    for (const h of keptBefore) expect(again.transport.files.requested).not.toContain(h)
  })

  it("plays a game scene the player already keeps without downloading it", async () => {
    const ann = await join("Ann", "ann")
    await ann.library.add(alpha, { via: "upload" })
    room.addScene(await hostLibrary.loadPackage(alpha.sceneHash))
    await network.flush()
    expect(ann.client.getView().scenes.has(alpha.sceneHash)).toBe(true)
    expect(ann.transport.files.requested).toEqual([])
  })
})

describe("cleanLibraryMessage", () => {
  const info: SharedSceneInfo = { sceneHash: "a".repeat(64), id: "alpha", title: "Alpha", durationMs: 1000, roles: 2, lines: 3, bytes: 100 }

  it("keeps a good listing and drops bad entries rather than the whole list", () => {
    const bad = { ...info, sceneHash: "nope" }
    expect(cleanLibraryMessage({ type: "LIB_CATALOG", scenes: [info, bad] })).toEqual({ type: "LIB_CATALOG", scenes: [info] })
  })

  it("cleans text like a manifest's", () => {
    const message = cleanLibraryMessage({ type: "LIB_CATALOG", scenes: [{ ...info, title: "  Two\nlines \u202e" }] })
    expect(message).toMatchObject({ scenes: [{ title: "Two lines" }] })
  })

  it("keeps the room's listing with who has each scene", () => {
    expect(cleanLibraryMessage({ type: "LIB_ROOM", scenes: [{ ...info, owners: ["ann", "ann", "bob"] }, info, { ...info, sceneHash: "b".repeat(64), owners: [] }] })).toEqual({
      type: "LIB_ROOM",
      scenes: [{ ...info, owners: ["ann", "bob"] }],
    })
  })

  it("refuses what isn't a library message, or is malformed", () => {
    expect(cleanLibraryMessage({ type: "INTENT" })).toBeNull()
    expect(cleanLibraryMessage({ type: "LIB_OFFER", scenes: [info] })).toBeNull()
    expect(cleanLibraryMessage({ type: "LIB_CATALOG", scenes: "all of them" })).toBeNull()
    expect(cleanLibraryMessage({ type: "LIB_CATALOG", scenes: Array(1001).fill(info) })).toBeNull()
  })

  it("lists a kept scene with what a tile needs", async () => {
    const library = await SceneLibrary.open(new MemoryLibraryStorage())
    const pkg = await libraryScene("alpha", { modifiedAt: "2026-11-30T12:00:00.000Z" })
    const scene = await library.add(pkg, { via: "upload", quality: "medium" })
    expect(sharedInfoOf(scene)).toEqual({
      sceneHash: pkg.sceneHash,
      id: "alpha",
      title: "Scene alpha",
      durationMs: 10_000,
      roles: 2,
      lines: 2,
      bytes: pkg.manifestBytes.length + sceneFiles(pkg.manifest).reduce((n, f) => n + f.bytes, 0),
      quality: "medium",
      modifiedAt: "2026-11-30T12:00:00.000Z",
      thumbnailSha256: pkg.manifest.thumbnail!.sha256,
    })
    expect(cleanLibraryMessage({ type: "LIB_CATALOG", scenes: [sharedInfoOf(scene)] })).toMatchObject({ scenes: [sharedInfoOf(scene)] })
  })
})

describe("SharedFileReader", () => {
  it("reads a file once for players asking at the same time", async () => {
    let reads = 0
    const reader = new SharedFileReader(async () => {
      reads += 1
      return new Uint8Array(10)
    })
    await Promise.all([reader.get("a"), reader.get("a"), reader.get("a")])
    expect(reads).toBe(1)
  })

  it("lets go of files after a while, and of the oldest past its size cap", async () => {
    let now = 0
    let reads = 0
    const reader = new SharedFileReader(
      async () => {
        reads += 1
        return new Uint8Array(10)
      },
      { keepMs: 100, maxBytes: 15, now: () => now },
    )
    await reader.get("a")
    now = 200
    await reader.get("a")
    expect(reads).toBe(2)
    // Both fit only one at a time under the cap, so "a", the older, goes.
    await reader.get("b")
    expect(reads).toBe(3)
    await reader.get("a")
    expect(reads).toBe(4)
  })
})
