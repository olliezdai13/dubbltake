/**
 * Scene libraries for the mocks: a real SceneLibrary in memory, never the
 * browser's own, holding made-up scenes whose files are a few bytes standing in
 * for megabytes, and the real classes for the room's scenes, put into the
 * moment each mock shows.
 */

import type { BrowserView } from "../screens/lobby/browser/SceneBrowser"
import {
  encodeManifest,
  libraryPort,
  MemoryLibraryStorage,
  RoomLibrary,
  SceneLibrary,
  sharedInfoOf,
  type RoomLibraryView,
  type RoomScene,
  type ScenePackage,
  type SceneManifest,
  type VideoQualityId,
} from "@dubbltake/shared"
import { LibraryHub, sideOfScene, type LibraryHubView } from "../library/library-hub"
import type { LibraryUi } from "../library/library-ui"
import type { MockScene } from "./mock-game"
import { DINER, LIGHTHOUSE, PARLIAMENT, SITCOM, SPACE_TEA } from "./scenes"

/** What a mock's library shows. */
export interface MockLibrarySetup {
  /** Whose library: the host's (several scenes) or a player's (two), or none. */
  scenes: "host" | "player" | "empty"
  /** The Scene library, opened like this: a page (the shelves when left out), or a scene's details. */
  browser?: { view?: BrowserView; detail?: string }
  /** Part-way through getting the room's scenes: a player with one coming in, one next and one that failed; the host with one coming in. */
  gets?: boolean
  /** The version prompt on screen. */
  prompt?: boolean
  /** Scenes just added (flagged New) and Export all running. */
  jobs?: boolean
}

/** A scene's stand-in: its manifest says megabytes, its files are a byte each. */
function fakePackage(scene: MockScene, options: { mb: number; seed: string; modifiedAt?: string; sceneHash?: string; lines?: number }): ScenePackage {
  const hash = (n: number) => `${options.seed}${n}`.padEnd(64, options.seed.slice(-1)).slice(0, 64)
  const size = (share: number) => Math.round(options.mb * 1e6 * share)
  const media = scene.manifest.media
  const manifest: SceneManifest = {
    ...scene.manifest,
    media: {
      original: { ...media.original, sha256: hash(1), bytes: size(0.86) },
      voice: { ...media.voice, sha256: hash(2), bytes: size(0.07) },
      noVoice: { ...media.noVoice, sha256: hash(3), bytes: size(0.07) },
    },
    thumbnail: { ...scene.manifest.thumbnail!, sha256: hash(4), bytes: 20_000 },
    clips: options.lines ? scene.manifest.clips.slice(0, options.lines) : scene.manifest.clips,
    ...(options.modifiedAt && { modifiedAt: options.modifiedAt }),
  }
  const files = new Map([1, 2, 3, 4].map((n) => [hash(n), new Uint8Array(1)]))
  return { manifest, manifestBytes: encodeManifest(manifest), sceneHash: options.sceneHash ?? scene.selected.sceneHash, files }
}

/** The host's library: the two of the game's own scenes, and more. */
function hostScenes() {
  return [
    { pkg: fakePackage(SITCOM, { mb: 24, seed: "a1", modifiedAt: "2026-11-02T18:20:00Z" }), quality: "medium" as VideoQualityId, via: "upload" as const, at: "2026-11-03T09:00:00Z" },
    { pkg: fakePackage(PARLIAMENT, { mb: 31, seed: "a2", modifiedAt: "2026-11-20T11:00:00Z" }), quality: "high" as VideoQualityId, via: "upload" as const, at: "2026-11-21T09:00:00Z" },
    { pkg: fakePackage(SPACE_TEA, { mb: 12, seed: "a3", sceneHash: "f1".repeat(32) }), quality: "low" as VideoQualityId, via: "shared" as const, at: "2026-11-24T09:00:00Z", by: "Jo" },
    { pkg: fakePackage(DINER, { mb: 9, seed: "a4", sceneHash: "f2".repeat(32), modifiedAt: "2026-11-28T16:45:00Z" }), quality: "low" as VideoQualityId, via: "kept" as const, at: "2026-11-29T09:00:00Z" },
  ]
}

/** A player's library: one scene of the host's they already have, one of their own. */
function playerScenes() {
  return [
    { pkg: fakePackage(SPACE_TEA, { mb: 12, seed: "a3", sceneHash: "f1".repeat(32) }), quality: "low" as VideoQualityId, via: "shared" as const, at: "2026-11-24T09:00:00Z", by: "Olive" },
    { pkg: fakePackage(LIGHTHOUSE, { mb: 7, seed: "b1", sceneHash: "f3".repeat(32), modifiedAt: "2026-10-30T10:00:00Z" }), quality: "low" as VideoQualityId, via: "upload" as const, at: "2026-11-01T09:00:00Z" },
  ]
}

/** Another player's library: the lighthouse, which Jo has too. */
function bartyScenes() {
  return [playerScenes()[1]]
}

async function libraryOf(kind: MockLibrarySetup["scenes"] | "barty"): Promise<SceneLibrary> {
  const list = kind === "host" ? hostScenes() : kind === "player" ? playerScenes() : kind === "barty" ? bartyScenes() : []
  let at = ""
  const library = await SceneLibrary.open(new MemoryLibraryStorage("indexeddb"), { now: () => new Date(at) })
  for (const s of list) {
    at = s.at
    await library.add(s.pkg, { via: s.via, quality: s.quality, ...("by" in s && { sharedBy: s.by }) })
  }
  return library
}

/** A made-up thumbnail: a two-colour 16:9 landscape, its colour and sun different for each hash. */
export function mockThumbnailUrl(sha256: string): string {
  const n = Number.parseInt(sha256.slice(0, 2), 16) + Number.parseInt(sha256.slice(2, 4), 16)
  const hues = [200, 30, 140, 280, 350, 90, 250, 170]
  const hue = hues[n % hues.length]
  const sun = 80 + ((n * 97) % 320)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 270"><rect width="480" height="270" fill="hsl(${hue} 55% 45%)"/><circle cx="${sun}" cy="80" r="40" fill="hsl(${hue + 40} 80% 75%)"/><path d="M0 270 L150 140 L260 230 L340 170 L480 270 Z" fill="hsl(${hue} 50% 25%)"/></svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

/** Pokes a view straight in: the mocks show moments the real flow only reaches over a network. */
function setView<T>(target: object, change: Partial<T>): void {
  ;(target as unknown as { set(change: Partial<T>): void }).set(change)
}

/** The room's listing as one player sees it: everyone's scenes but their own, the host's first (as LibraryShareHost lists them). */
async function roomListing(forHost: boolean): Promise<RoomScene[]> {
  const libraries: [string, SceneLibrary][] = [
    ["olive", await libraryOf("host")],
    ["barty", await libraryOf("barty")],
    ["jo", await libraryOf("player")],
  ]
  const byHash = new Map<string, RoomScene>()
  for (const [owner, library] of libraries) {
    if (owner === (forHost ? "olive" : "jo")) continue
    for (const scene of library.getScenes()) {
      const listed = byHash.get(scene.sceneHash)
      if (listed) listed.owners.push(owner)
      else byHash.set(scene.sceneHash, { ...sharedInfoOf(scene), owners: [owner] })
    }
  }
  return [...byHash.values()]
}

/** The library UI a mock shows: an in-memory hub, and everyone else's scenes in the room. */
export async function mockLibraryUi(setup: MockLibrarySetup, isHost: boolean): Promise<LibraryUi> {
  const library = await libraryOf(setup.scenes)
  const hub = new LibraryHub(async () => library)
  await new Promise<void>((resolve) => {
    const off = hub.subscribe(() => {
      if (!hub.getView().library) return
      off()
      resolve()
    })
  })

  // Nothing is fetched in a mock: pictures come from mockThumbnailUrl, and gets are poked in below.
  const room = new RoomLibrary({ library: libraryPort(library), route: () => null })
  const theirs = await roomListing(isHost)
  room.setScenes(theirs)
  if (setup.gets) {
    const named = (title: string) => theirs.find((s) => s.title === title)!
    const coming = (scene: RoomScene, share: number) => ({ state: "getting" as const, received: Math.round(scene.bytes * share), total: scene.bytes })
    const gets: RoomLibraryView["gets"] = isHost
      ? { [named(LIGHTHOUSE.manifest.title).sceneHash]: coming(named(LIGHTHOUSE.manifest.title), 0.6) }
      : {
          [named(PARLIAMENT.manifest.title).sceneHash]: coming(named(PARLIAMENT.manifest.title), 0.4),
          [named(SITCOM.manifest.title).sceneHash]: { state: "queued" },
          [named(DINER.manifest.title).sceneHash]: { state: "failed", reason: "The host left" },
        }
    setView<RoomLibraryView>(room, { gets })
  }

  if (setup.jobs) {
    const scenes = library.getScenes()
    const total = scenes.reduce((n, s) => n + s.bytes, 0)
    setView<LibraryHubView>(hub, {
      exportJob: { state: "running", progress: { scenes: 1, totalScenes: scenes.length, bytes: Math.round(total * 0.35), totalBytes: total } },
      fresh: new Set(scenes.slice(0, 2).map((s) => s.sceneHash)),
    })
  }
  if (setup.prompt) {
    const mine = library.getScenes().find((s) => s.manifest.id === SITCOM.spec.id) ?? library.getScenes()[0]
    const incoming = { ...sideOfScene(mine), sceneHash: "09".repeat(32), modifiedAt: "2026-11-29T20:15:00Z", lines: mine.lines + 3, quality: "high" as VideoQualityId, bytes: mine.bytes + 21_000_000, addedAt: null }
    setView<LibraryHubView>(hub, { prompt: { incoming, mine: [sideOfScene(mine)], newer: "incoming", from: "Importing", more: 2 } })
  }

  return { hub, room, thumbnail: async (sha256) => mockThumbnailUrl(sha256) }
}
