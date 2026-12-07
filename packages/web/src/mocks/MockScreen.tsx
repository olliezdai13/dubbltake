/**
 * One mock, alone on the page: the real GameRoom (or the Game ended
 * screen), fed a fixed state through a MockClient on a mock host clock.
 * The width viewer loads this in its iframes (`#mocks/<id>?bare`).
 */

import { useEffect, useMemo, useState } from "react"
import {
  CATALOG_FORMAT_VERSION,
  currentScene,
  describeSelectedScene,
  sceneFiles,
  keptDubsOf,
  MAX_SCENES,
  type Catalog,
  type CatalogEntry,
  type ClientView,
  type GameState,
  type LicenceId,
  type RightsRecord,
  type SceneManifest,
  type ScenePackage,
  reduce,
  votesBy,
  votesLeft,
} from "@dubbltake/shared"
import { DubDownloadsProvider } from "../download/DubDownloadsProvider"
import { DubList } from "../download/DubList"
import { GameRoom } from "../room/GameRoom"
import { GameEnded } from "../screens/GameEnded"
import { SceneBrowser, type SceneBrowserActions } from "../screens/lobby/browser/SceneBrowser"
import { LibraryProvider, useLibraryUi, type LibraryUi } from "../library/library-ui"
import { LibraryPromptDialog, LibraryRoomEffects } from "../screens/lobby/LibraryPrompt"
import { mockLibraryUi, mockThumbnailUrl } from "./mock-library"
import { holdSfxQuiet } from "../sfx"
import { mockFixture, type MockSetup } from "./fixtures"
import { MockClient } from "./mock-client"
import { manifestOnlyPackage } from "./mock-game"
import { LIGHTHOUSE, mockSceneByHash } from "./scenes"
import { placeholderPackage, SILENT_TAKE } from "./placeholder-media"
import type { MockRoute } from "./route"

const ROOM_CODE = "QK7PZ"

export function MockScreen({ route }: { route: MockRoute }) {
  const fixture = route.id ? mockFixture(route.id) : undefined
  // Built once per load: the route changes by reloading the iframe.
  const setup = useMemo(() => (fixture ? withRoute(fixture.build(), route) : null), [fixture, route])
  const packages = usePackages(setup)
  const library = useMockLibrary(setup)

  useEffect(() => (route.sound ? undefined : holdSfxQuiet()), [route.sound])

  if (!fixture || !setup) return <p className="mk-bare-note">No mock called "{route.id}". See #mocks for the list.</p>
  if (packages.status === "making" || !library) return <p className="mk-bare-note">Drawing the placeholder scene...</p>
  return (
    <LibraryProvider value={library}>
      <MockRoom setup={setup} packages={packages.map} error={packages.error} live={route.live} />
    </LibraryProvider>
  )
}

/** The mock's scene library: in memory, never this browser's own. */
function useMockLibrary(setup: MockSetup | null): LibraryUi | null {
  const [ui, setUi] = useState<LibraryUi | null>(null)
  useEffect(() => {
    if (!setup) return
    let current = true
    const isHost = setup.state.players.find((p) => p.id === setup.ownId)?.isHost ?? false
    const spec = setup.library ?? { scenes: setup.sceneBrowser ? "host" : isHost ? "host" : "player" }
    void mockLibraryUi(spec, isHost).then((made) => current && setUi(made))
    return () => {
      current = false
    }
  }, [setup])
  return ui
}

/** The mock with the route's moment and point of view applied. */
function withRoute(setup: MockSetup, route: MockRoute): MockSetup {
  const { state } = setup
  const ownId = route.as && state.players.some((p) => p.id === route.as) ? route.as : setup.ownId
  const timed = state.phase !== "lobby"
  const at = timed && route.t !== null ? state.phaseTiming.startsAt + route.t * 1000 : setup.at
  return { ...setup, ownId, at }
}

/** The host clock: stands still at `at`, or runs on from it. */
function useMockClock(at: number, live: boolean): () => number {
  const [start] = useState(() => performance.now())
  return useMemo(() => (live ? () => at + (performance.now() - start) : () => at), [at, live, start])
}

function MockRoom({ setup, packages, error, live }: { setup: MockSetup; packages: Map<string, ScenePackage>; error: string | null; live: boolean }) {
  const library = useLibraryUi()
  const clock = useMockClock(setup.at, live)
  const [state, setState] = useState(setup.state)
  const [client] = useState(() => new MockClient({ view: viewOf(setup.state, setup, packages), clock, takeBytes: SILENT_TAKE, lostTakes: setup.lostTakes, uploads: setup.uploads }))

  useEffect(() => {
    const next = setup.next
    if (!next) return
    const timer = window.setTimeout(() => {
      client.setView(viewOf(next.state, setup, packages))
      setState(next.state)
    }, next.afterMs)
    return () => window.clearTimeout(timer)
  }, [client, setup, packages])

  /** The open Scene Browser's adds and removes, kept on the mock's state only (the lobby behind doesn't follow). */
  const setScenes = (scenes: GameState["settings"]["scenes"]) => setState((s) => ({ ...s, settings: { ...s.settings, scenes } }))
  const browser: SceneBrowserActions = setup.sceneBrowser === "many-films" ? { ...MOCK_BROWSER, getCatalog: () => Promise.resolve(MOCK_CATALOGS["many-films"]) } : MOCK_BROWSER
  const view = client.getView()
  const own = state.players.find((p) => p.id === setup.ownId)
  const log = (what: string) => () => console.info(`[mock] ${what} (ignored)`)

  if (setup.ended) {
    return (
      <DubDownloadsProvider session={client} dubs={view.dubs}>
        <GameEnded
          hostLeft={setup.ended.hostLeft}
          onRejoin={log("re-join")}
          onBack={log("back")}
          download={setup.ended.download && view.dubs.length > 0 ? <DubList dubs={view.dubs} getTake={client.getTake} /> : undefined}
        />
      </DubDownloadsProvider>
    )
  }
  return (
    <DubDownloadsProvider session={client} dubs={view.dubs}>
      {error && <p className="mk-bare-error">Placeholder scene failed: {error}</p>}
      <GameRoom
        client={client}
        state={state}
        ownId={setup.ownId}
        scene={view.scene}
        scenes={view.scenes}
        roomCode={ROOM_CODE}
        onLeave={log("leave")}
        leaveLabel={own?.isHost ? "Close room" : "Leave room"}
        onAddScene={own?.isHost ? (pkg) => setScenes([...state.settings.scenes, describeSelectedScene(pkg.sceneHash, pkg.manifest)]) : undefined}
        onRetrySceneDownload={log("retry download")}
        sceneBrowser={browser}
        settingsOpen={setup.settingsOpen}
      />
      <LibraryRoomEffects state={state} />
      <LibraryPromptDialog />
      {(setup.sceneBrowser || setup.library?.browser) && (
        <SceneBrowser
          actions={browser}
          game={
            own?.isHost
              ? {
                  addPublic: async (hash: string) => setScenes([...state.settings.scenes, describeSelectedScene(hash, mockManifest(hash), "starter")]),
                  addOwn: async (hash: string) => {
                    const kept = library?.hub.getView().library?.get(hash)
                    if (kept) setScenes([...state.settings.scenes, describeSelectedScene(hash, kept.manifest)])
                  },
                  chosen: state.settings.scenes.map((s) => s.sceneHash),
                  room: MAX_SCENES - state.settings.scenes.length,
                  onRemove: (hash) => setScenes(state.settings.scenes.filter((s) => s.sceneHash !== hash)),
                }
              : undefined
          }
          inGame={state.settings.scenes.map((s) => s.sceneHash)}
          players={state.players}
          votes={{
            byScene: state.sceneVotes,
            mine:
              own && !own.isHost
                ? {
                    left: votesLeft(state.sceneVotes, own.id),
                    voted: new Set(votesBy(state.sceneVotes, own.id)),
                    onVote: (sceneHash, vote) => setState((s) => reduce(s, { type: "VOTE_SCENE", playerId: own.id, sceneHash, vote })),
                  }
                : null,
          }}
          seed={ROOM_CODE}
          initial={setup.library?.browser}
          onDone={log("close the Scene Browser")}
        />
      )}
    </DubDownloadsProvider>
  )
}

/** What this player's GameClient would show for a state. */
function viewOf(state: GameState, setup: MockSetup, packages: Map<string, ScenePackage>): ClientView {
  const own = state.players.find((p) => p.id === setup.ownId)
  // A player only has the scenes they've downloaded.
  const scenes = new Map([...packages].filter(([hash]) => own?.isHost || state.phase !== "lobby" || own?.scenes[hash]?.state === "ready"))
  const current = currentScene(state)
  // As GameClient: the game's rounds while it's on, the last game's back in the lobby.
  const game = state.phase === "lobby" ? setup.lastGame : state
  const dubs = game ? keptDubsOf(game, (hash) => packages.get(hash)) : []
  // Every player has the manifests early; the first scene gets made-up credits, so its (?) button shows.
  const manifests = new Map([...packages].map(([hash, pkg], i) => [hash, i === 0 ? { ...pkg.manifest, rights: MOCK_RIGHTS } : pkg.manifest]))
  return { ownId: setup.ownId, state, scenes, scene: (current && scenes.get(current.sceneHash)) ?? null, thumbnails: new Map(), manifests, roomClosed: false, dubs }
}

type Packages = { status: "making" } | { status: "ready"; map: Map<string, ScenePackage>; error: string | null }

/**
 * The scenes this mock needs. The lobby only reads manifests, so it gets
 * those. In a game, the scenes it plays get placeholder media: the round's
 * scene, or every round's on the final results (for the downloads).
 */
function usePackages(setup: MockSetup | null): Packages {
  const [result, setResult] = useState<Packages>({ status: "making" })
  useEffect(() => {
    if (!setup) return
    let live = true
    const { state } = setup
    const chosen = state.settings.scenes.map((s) => mockSceneByHash(s.sceneHash)).filter((s) => s !== undefined)
    // A byte standing in for each file, so a lobby scene is whole enough to keep in the library.
    const stand = (s: (typeof chosen)[number]): ScenePackage => ({
      ...manifestOnlyPackage(s.manifest, s.selected.sceneHash),
      files: new Map(sceneFiles(s.manifest).map((f) => [f.sha256, new Uint8Array(1)])),
    })
    const manifests = new Map(chosen.map((s) => [s.selected.sceneHash, stand(s)]))
    const current = currentScene(state)
    const played = state.phase === "final-results" ? state.rounds.map((r) => r.scene.sceneHash) : current ? [current.sceneHash] : []
    const toMake = chosen.filter((s) => played.includes(s.selected.sceneHash))
    Promise.all(toMake.map((s) => placeholderPackage(s))).then(
      (made) => {
        if (!live) return
        for (const pkg of made) manifests.set(pkg.sceneHash, pkg)
        setResult({ status: "ready", map: manifests, error: null })
      },
      (e: unknown) => {
        console.warn("[mock] couldn't make the placeholder scene", e)
        // Without media, the screens show their "opening the scene" states.
        if (live) setResult({ status: "ready", map: toMake.length ? new Map() : manifests, error: e instanceof Error ? e.message : String(e) })
      },
    )
    return () => {
      live = false
    }
  }, [setup])
  return result
}

/** Made-up credits, for the (?) buttons. */
const MOCK_RIGHTS: RightsRecord = {
  title: "Harbour Lights (1931)",
  sourceUrl: "https://example.org/harbour-lights",
  licence: "CC-BY-SA-4.0",
  attribution: "Example Studio. Voices removed and cut into a scene for dubbltake.",
  jurisdictionsChecked: ["US", "UK"],
  dateVerified: "2026-11-25",
}

/** Made-up public scenes for the Scene Browser, with the film each is cut from (`pack`). */
const MOCK_PUBLIC: readonly { title: string; pack?: string; seconds: number; roles: string[]; lines: number; mb: number; licence: LicenceId; thumb?: false; sceneHash?: string }[] = [
  { title: "Fog Bank", pack: "Harbour Lights (1931)", seconds: 75, roles: ["Captain", "Lookout", "Cook"], lines: 22, mb: 11, licence: "PD-US-UK" },
  { title: "Harbour Lights", pack: "Harbour Lights (1931)", seconds: 48, roles: ["Captain", "Harbourmaster"], lines: 14, mb: 6.2, licence: "PD-US-UK" },
  { title: "The Lighthouse Keeper's Very Long Night Shift", pack: "Harbour Lights (1931)", seconds: 114, roles: ["Keeper", "Gull", "Inspector", "Ghost", "Narrator"], lines: 36, mb: 18.5, licence: "PD-US-UK", sceneHash: LIGHTHOUSE.selected.sceneHash },
  { title: "Shipwreck Picnic", pack: "Harbour Lights (1931)", seconds: 160, roles: ["Captain", "Cook", "Lookout", "Parrot", "Stowaway", "Mermaid"], lines: 63, mb: 25.6, licence: "PD-US-UK" },
  { title: "The Tick and the Tock", pack: "The Clockmaker's Daughter (1924)", seconds: 52, roles: ["Clockmaker", "Daughter"], lines: 12, mb: 7.4, licence: "CC0-1.0" },
  { title: "Wound Too Tight", pack: "The Clockmaker's Daughter (1924)", seconds: 96, roles: ["Clockmaker", "Daughter", "Landlord", "Cuckoo"], lines: 31, mb: 14, licence: "CC0-1.0", thumb: false },
  { title: "Midnight Chimes", pack: "The Clockmaker's Daughter (1924)", seconds: 138, roles: ["Daughter", "Suitor", "Clockmaker"], lines: 27, mb: 21, licence: "CC0-1.0" },
  { title: "Moon Base Breakfast", pack: "Rocket Pals (open movie)", seconds: 71, roles: ["Pilot", "Robot", "Mission Control"], lines: 25, mb: 12.3, licence: "CC-BY-1.0" },
  { title: "Asteroid Parking", pack: "Rocket Pals (open movie)", seconds: 185, roles: ["Pilot", "Robot", "Traffic Warden", "Alien", "Alien's Mum"], lines: 48, mb: 29, licence: "CC-BY-1.0" },
  { title: "Garden Gnome Union", seconds: 64, roles: ["Gnome", "Gardener", "Hedgehog"], lines: 18, mb: 9.1, licence: "CC-BY-SA-4.0" },
]

/** More public scenes, each from a film of its own: with MOCK_PUBLIC, a catalog long enough to scroll, mixing films of many scenes and of one. */
const MOCK_SOLO_FILMS: typeof MOCK_PUBLIC = [
  { title: "The Lost Umbrella", pack: "Rainy Tuesday (1928)", seconds: 58, roles: ["Clerk", "Widow"], lines: 11, mb: 7, licence: "PD-US-UK" },
  { title: "Soup Strike", pack: "The Grand Hotel Kitchen (1934)", seconds: 102, roles: ["Chef", "Waiter", "Duchess"], lines: 29, mb: 15, licence: "PD-US-UK" },
  { title: "Two Left Feet", pack: "Dance Hall Nights (1930)", seconds: 66, roles: ["Dancer", "Bandleader", "Rival"], lines: 19, mb: 9.8, licence: "PD-US-UK" },
  { title: "The Getaway Tandem", pack: "Bicycle Bandits (1927)", seconds: 141, roles: ["Bandit", "Bandit's Twin", "Constable", "Baker"], lines: 37, mb: 22, licence: "PD-US-UK" },
  { title: "Snowed In", pack: "Cabin Fever (open movie)", seconds: 88, roles: ["Ranger", "Moose"], lines: 16, mb: 13, licence: "CC-BY-4.0" },
  { title: "Inventor's Big Day", pack: "Gears and Gadgets (1925)", seconds: 120, roles: ["Inventor", "Mayor", "Robot", "Reporter", "Pigeon"], lines: 41, mb: 19, licence: "PD-US-UK" },
  { title: "Opera Mishap", pack: "Curtain Call (1933)", seconds: 172, roles: ["Soprano", "Stagehand", "Conductor"], lines: 30, mb: 27, licence: "PD-US-UK" },
  { title: "Train Station Goodbye", pack: "Platform Nine (1929)", seconds: 45, roles: ["Traveller", "Porter"], lines: 9, mb: 5.5, licence: "PD-US-UK" },
]

function mockCatalog(list: typeof MOCK_PUBLIC): Catalog {
  return {
    formatVersion: CATALOG_FORMAT_VERSION,
    scenes: list.map(
      (s, i): CatalogEntry => ({
        sceneHash: s.sceneHash ?? (i + 1).toString(16).padStart(2, "0").repeat(32),
        id: `mock-${i + 1}`,
        title: s.title,
        durationMs: s.seconds * 1000,
        roles: s.roles.length,
        lines: s.lines,
        bytes: Math.round(s.mb * 1e6),
        licence: s.licence,
        addedAt: "2026-11-25",
        // One has no thumbnail, to show the placeholder.
        ...(s.thumb !== false && { thumbnailSha256: (i + 1).toString(16).padStart(2, "0").repeat(32) }),
        ...(s.pack && { pack: s.pack }),
      }),
    ),
  }
}

/** The Scene Browser's catalogs: a few films, or many (the second only adds to the first, so hashes match). */
const MOCK_ALL_PUBLIC = [...MOCK_PUBLIC, ...MOCK_SOLO_FILMS]
const MOCK_CATALOGS = { "few-films": mockCatalog(MOCK_PUBLIC), "many-films": mockCatalog(MOCK_ALL_PUBLIC) } as const

/** A made-up manifest for a public scene's details: its roles, with the lines spread unevenly, and credits. */
function mockManifest(sceneHash: string): SceneManifest {
  const i = MOCK_CATALOGS["many-films"].scenes.findIndex((s) => s.sceneHash === sceneHash)
  const scene = MOCK_ALL_PUBLIC[i]
  const entry = MOCK_CATALOGS["many-films"].scenes[i]
  const roles = scene.roles.map((name, r) => ({ id: `r${r}`, name }))
  // Each role gets fewer lines than the one before, and at least one.
  const weights = roles.map((_, r) => roles.length - r + 1)
  const total = weights.reduce((a, b) => a + b, 0)
  const counts = weights.map((w) => Math.max(1, Math.round((w / total) * scene.lines)))
  const clips = roles.flatMap((role, r) => Array.from({ length: counts[r] }, (_, c) => ({ id: `${role.id}-${c}`, roleId: role.id, startMs: (r * 100 + c) * 100, endMs: (r * 100 + c) * 100 + 90, line: "..." })))
  return {
    ...LIGHTHOUSE.manifest,
    id: entry.id,
    title: entry.title,
    roles,
    clips,
    rights: { ...MOCK_RIGHTS, title: scene.pack ?? scene.title, licence: scene.licence },
  }
}

const MOCK_BROWSER: SceneBrowserActions = {
  getCatalog: () => Promise.resolve(MOCK_CATALOGS["few-films"]),
  addPublic: async (sceneHash) => console.info("[mock] public scene picked (ignored):", sceneHash),
  thumbnailUrl: mockThumbnailUrl,
  getManifest: async (sceneHash) => mockManifest(sceneHash),
  addOwn: async (sceneHash) => console.info("[mock] library scene picked (ignored):", sceneHash),
}



