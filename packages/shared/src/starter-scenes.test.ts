/**
 * Starter scenes through the layer a front end uses: the host lists one from
 * its manifest alone, every player (the host's own client included) downloads
 * its media from the starter scenes host, falling back to the host, and the
 * host's own scenes never go near the starter scenes host.
 */

import { strToU8 } from "fflate"
import { beforeEach, describe, expect, it } from "vitest"
import { DEFAULT_AVATAR } from "./avatar.js"
import type { FileSource } from "./file-source.js"
import { GameClient } from "./game-client.js"
import { HostRoom } from "./host-room.js"
import { hashRejoinKey } from "./host-session.js"
import { cleanSettings } from "./intent-validation.js"
import { MEDIA_KEYS, MEDIA_TYPES, SCENE_FORMAT_VERSION, sceneFiles, type SceneManifest } from "./scene.js"
import { SceneCache } from "./scene-fetch.js"
import { createScenePackage, describeMediaFile, describeThumbnail, packDubbl, type ScenePackage } from "./scene-package.js"
import { testScene } from "./testing/fixtures.js"
import { FakeNetwork } from "./testing/fake-network.js"

async function makeScene(id: string): Promise<ScenePackage> {
  const thumb = strToU8(`thumb ${id}`)
  const media = [strToU8(`pretend video ${id} `.repeat(500)), strToU8(`voice ${id}`), strToU8(`no-voice ${id}`)]
  const manifest: SceneManifest = {
    formatVersion: SCENE_FORMAT_VERSION,
    id,
    title: `Scene ${id}`,
    media: {
      original: await describeMediaFile("original.mp4", MEDIA_TYPES.video, media[0], 10_000),
      voice: await describeMediaFile("voice.opus", MEDIA_TYPES.opus, media[1], 10_000),
      noVoice: await describeMediaFile("no-voice.opus", MEDIA_TYPES.opus, media[2], 10_000),
    },
    thumbnail: await describeThumbnail(thumb, 480, 270, 0),
    roles: [
      { id: "a", name: "Ada" },
      { id: "b", name: "Bram" },
      { id: "c", name: "Nobody" },
    ],
    clips: [
      { id: "c1", roleId: "a", startMs: 1000, endMs: 2000, line: "Hello" },
      { id: "c2", roleId: "b", startMs: 2500, endMs: 3500, line: "Hi" },
    ],
  }
  return createScenePackage(manifest, [...media, thumb])
}

/** A stand-in for the starter scenes host: serves what it has, and notes every request. */
function scenesHost(...scenes: ScenePackage[]): FileSource & { asked: string[]; down: boolean } {
  const files = new SceneCache()
  for (const scene of scenes) files.add(scene)
  const host = {
    asked: [] as string[],
    down: false,
    request(sha256: string) {
      host.asked.push(sha256)
      const bytes = host.down ? undefined : files.getFile(sha256)
      return bytes ? Promise.resolve(bytes) : Promise.reject(new Error(`404 ${sha256}`))
    },
  }
  return host
}

const filesOf = (pkg: ScenePackage) => [pkg.sceneHash, ...sceneFiles(pkg.manifest).map((f) => f.sha256)]
const mediaOf = (pkg: ScenePackage) => MEDIA_KEYS.map((k) => pkg.manifest.media[k].sha256)

describe("starter scenes", () => {
  let network: FakeNetwork
  let starter: ScenePackage
  let custom: ScenePackage
  let cdn: ReturnType<typeof scenesHost>
  let room: HostRoom

  async function join(playerId: string, starterSource?: FileSource): Promise<GameClient> {
    const client = new GameClient(network.connect(playerId), { starterSource })
    const key = `key-${playerId}`
    const outcome = client.join({ name: playerId, avatar: DEFAULT_AVATAR, playerId, key, keyHash: await hashRejoinKey(key) })
    await network.flush()
    expect(await outcome).toMatchObject({ type: "JOINED" })
    return client
  }

  const state = () => room.session.getState()

  beforeEach(async () => {
    network = new FakeNetwork()
    starter = await makeScene("starter")
    custom = await makeScene("custom")
    cdn = scenesHost(starter)
    const key = "key-hosty"
    room = new HostRoom(network.host, {
      host: { name: "Hosty", avatar: DEFAULT_AVATAR, playerId: "hosty", key, keyHash: await hashRejoinKey(key) },
      starterSource: cdn,
    })
    await network.flush()
  })

  it("lists a starter scene from its manifest, then everyone downloads it from the starter scenes host", async () => {
    const ann = await join("ann", cdn)
    await room.addStarterScene(starter.sceneHash)
    expect(state().settings.scenes).toEqual([
      { sceneHash: starter.sceneHash, title: "Scene starter", durationMs: 10_000, origin: "starter", roles: [
        { id: "a", name: "Ada", clipIds: ["c1"] },
        { id: "b", name: "Bram", clipIds: ["c2"] },
      ], lineMs: { c1: 1000, c2: 1000 } },
    ])

    await network.flush()
    for (const p of state().players) expect(p.scenes).toEqual({ [starter.sceneHash]: { state: "ready" } })
    expect(ann.getView().scenes.get(starter.sceneHash)?.manifest).toEqual(starter.manifest)
    expect(room.client.getView().scenes.has(starter.sceneHash)).toBe(true)
    // The room asked for the manifest once; each client asked only for the media it lacked.
    expect(cdn.asked.filter((h) => h === starter.sceneHash)).toHaveLength(2)
    expect(cdn.asked.filter((h) => h !== starter.sceneHash).sort()).toEqual([...filesOf(starter).slice(1), ...filesOf(starter).slice(1)].sort())
  })

  it("falls back to the host for a player who can't reach the starter scenes host", async () => {
    await room.addStarterScene(starter.sceneHash)
    await network.flush()
    const offline = scenesHost()
    const bob = await join("bob", offline)
    await network.flush()
    expect(state().players.find((p) => p.id === "bob")?.scenes).toEqual({ [starter.sceneHash]: { state: "ready" } })
    expect(bob.getView().scenes.has(starter.sceneHash)).toBe(true)
    expect(offline.asked.sort()).toEqual(filesOf(starter).sort())
  })

  it("gets a starter scene from the host for a player without a starter scenes host", async () => {
    await room.addStarterScene(starter.sceneHash)
    await network.flush()
    await join("cat")
    await network.flush()
    expect(state().players.find((p) => p.id === "cat")?.scenes).toEqual({ [starter.sceneHash]: { state: "ready" } })
  })

  it("never asks the starter scenes host for the host's own scenes", async () => {
    await join("ann", cdn)
    await room.openScene(packDubbl(custom))
    await network.flush()
    for (const p of state().players) expect(p.scenes).toEqual({ [custom.sceneHash]: { state: "ready" } })
    expect(state().settings.scenes[0]).not.toHaveProperty("origin")
    expect(cdn.asked).toEqual([])
  })

  it("cancels a scene's download when the host removes it", async () => {
    // Media that never arrives, unless cancelled. The manifest and thumbnail come at once.
    const cancelled: string[] = []
    const slow: FileSource = {
      request: (sha256, options) => {
        const { signal } = options
        if (!mediaOf(starter).includes(sha256)) return cdn.request(sha256, options)
        return new Promise((_, reject) =>
          signal?.addEventListener("abort", () => {
            cancelled.push(sha256)
            reject(new Error("aborted"))
          }),
        )
      },
    }
    const ann = await join("ann", slow)
    await room.addStarterScene(starter.sceneHash)
    await network.flush()
    expect(cancelled).toEqual([])
    // The thumbnail is already showing while the media is still coming.
    expect(ann.getView().thumbnails.get(starter.sceneHash)).toEqual(strToU8("thumb starter"))
    expect(ann.getView().manifests.get(starter.sceneHash)).toEqual(starter.manifest)
    expect(ann.getView().scenes.has(starter.sceneHash)).toBe(false)

    room.client.submit({ type: "UPDATE_SETTINGS", settings: { scenes: [] } })
    await network.flush()
    expect(cancelled.sort()).toEqual(mediaOf(starter).sort())
  })

  it("adds nothing when the manifest can't be had", async () => {
    cdn.down = true
    await expect(room.addStarterScene(starter.sceneHash)).rejects.toThrow("404")
    expect(state().settings.scenes).toEqual([])
  })

  it("can't add starter scenes without a starter scenes host", async () => {
    const plain = new HostRoom(new FakeNetwork().host, {
      host: { name: "H", avatar: DEFAULT_AVATAR, playerId: "h", key: "k", keyHash: await hashRejoinKey("k") },
    })
    await expect(plain.addStarterScene(starter.sceneHash)).rejects.toThrow("no starter scenes host")
  })
})

describe("a scene's origin in the settings", () => {
  const scene = testScene({ a: ["c1"] })

  it("keeps origin only when it's starter", () => {
    expect(cleanSettings({ scenes: [{ ...scene, origin: "starter" }] })?.scenes?.[0].origin).toBe("starter")
    expect(cleanSettings({ scenes: [scene] })?.scenes?.[0]).not.toHaveProperty("origin")
  })

  it("refuses any other origin", () => {
    expect(cleanSettings({ scenes: [{ ...scene, origin: "https://elsewhere.example" }] })).toBeNull()
    expect(cleanSettings({ scenes: [{ ...scene, origin: null }] })).toBeNull()
  })
})
