/**
 * Every mock the #mocks page shows: a game state, whose eyes it's seen
 * through, and the host-clock moment it's frozen at. Each is played through
 * the real reducer and phase machine (mock-game.ts), so a change to the
 * GameState shape or the actions breaks them at typecheck, and
 * fixtures.test.ts checks they still build valid states.
 */

import { LEAD_IN_MS, randomCastTimeline, VOTE_CAST_SETTLE_MS, type GameState, type PlayerId, type UploadStatus } from "@dubbltake/shared"
import { MockGame, mockPlayer, type MockScene, type PlayerSpec } from "./mock-game"
import type { MockLibrarySetup } from "./mock-library"
import { DINER, LIGHTHOUSE, PARLIAMENT, SITCOM, SPACE_TEA } from "./scenes"

export const MOCK_GROUPS = [
  "Lobby",
  "Watch original",
  "Role assignment",
  "Splashes",
  "Dubbing",
  "Reveal",
  "Voting",
  "Round results",
  "Final results",
  "Game ended",
] as const
export type MockGroup = (typeof MOCK_GROUPS)[number]

export interface MockSetup {
  state: GameState
  /** Whose screen it is. */
  ownId: PlayerId
  /** The host-clock moment to show, frozen unless the viewer lets the clock run. */
  at: number
  /** Takes this player gave up fetching, by sha256: their lines play silent. */
  lostTakes?: string[]
  /** How this player's own takes are getting on, by clip id. Lines with no entry and a take in the state show as sent. */
  uploads?: Record<string, UploadStatus>
  /** A later state, swapped in `afterMs` after the mock loads (e.g. a dubber finishing, for "That's a wrap!"). */
  next?: { afterMs: number; state: GameState }
  /** Shown as the "Game ended" screen instead of the room (the connection dropped). */
  ended?: { hostLeft: boolean; download: boolean }
  /** The host has the Scene Browser open over the lobby, with a few films' scenes or many. */
  sceneBrowser?: "few-films" | "many-films"
  /** In the lobby: the game just played, whose dubs this player still has. */
  lastGame?: GameState
  /** The settings cog's popover is open. */
  settingsOpen?: boolean
  /** This player's scene library and what it's doing. Without it, a host's or a player's ordinary library. */
  library?: MockLibrarySetup
}

export interface MockFixture {
  id: string
  group: MockGroup
  title: string
  /** What to look at, for the index. */
  notes?: string
  build: () => MockSetup
}

// --- The cast of players ---

const PLAYERS = {
  olive: { id: "olive", name: "Olive", avatar: { shape: "oval", skin: "peach", hair: "bun", hairColor: "ginger", eyes: "sparkly", mouth: "big-grin" } },
  barty: {
    id: "barty",
    name: "Bartholomew Wigglesworth",
    avatar: { shape: "square", skin: "porcelain", hair: "quiff", hairColor: "grey", eyes: "specs", mouth: "tache" },
  },
  jo: { id: "jo", name: "Jo", avatar: { shape: "square", skin: "cocoa", hair: "spikes", hairColor: "purple", eyes: "happy", mouth: "smile" } },
  priya: { id: "priya", name: "Priya", avatar: { shape: "oval", skin: "caramel", hair: "long", hairColor: "black", eyes: "lashes", mouth: "lipstick" } },
  wendy: {
    id: "wendy",
    name: "Wendy Wowzers Wellington",
    avatar: { shape: "oval", skin: "lilac", hair: "medusa", hairColor: "mint", eyes: "smitten", mouth: "fangs" },
  },
  sam: { id: "sam", name: "Sam", avatar: { shape: "square", skin: "sand", hair: "beanie", hairColor: "red", eyes: "shades", mouth: "smirk" } },
  kenji: { id: "kenji", name: "Kenji", avatar: { shape: "oval", skin: "butter", hair: "mohawk", hairColor: "blue", eyes: "googly", mouth: "gasp" } },
  ana: { id: "ana", name: "Ana", avatar: { shape: "oval", skin: "chestnut", hair: "pigtails", hairColor: "brown", eyes: "dots", mouth: "blep" } },
} as const satisfies Record<string, PlayerSpec>

const ORDER = [PLAYERS.olive, PLAYERS.barty, PLAYERS.jo, PLAYERS.priya, PLAYERS.wendy, PLAYERS.sam, PLAYERS.kenji, PLAYERS.ana]

/** The first `count` players, Olive hosting. */
function room(count: number) {
  return ORDER.slice(0, count).map((spec, i) => mockPlayer(spec, { isHost: i === 0 }))
}

/** A started game: everyone has every scene, and there's some chat. */
function game(count: number, scenes: MockScene[], settings: ConstructorParameters<typeof MockGame>[0]["settings"] = {}): MockGame {
  const g = new MockGame({ players: room(count), scenes, settings }).allScenesReady()
  g.chat("olive", "Everyone got the scenes? Starting in a sec")
  g.chat("jo", "ready!!")
  if (count > 2) g.chat("barty", "I was born for the role of Stranger. I have been training my whole life for this exact moment, mostly in the shower.")
  return g
}

// Who plays what in the usual rounds.
const DINER_CAST = { waitress: "jo", detective: "olive", stranger: "barty" }
const SPACE_CAST = { captain: "barty", narrator: "barty", robot: "jo", mum: "olive" }
const LIGHTHOUSE_CAST = { keeper: "priya", gull: "olive" }
const PARLIAMENT_CAST = { speaker: "olive", pm: "barty", opposition: "wendy", backbencher: "sam", seal: "jo" }

// --- The mocks ---

export const MOCK_FIXTURES: readonly MockFixture[] = [
  // Lobby
  {
    id: "lobby-host-empty",
    group: "Lobby",
    title: "Host, no scenes",
    notes: "3 players, Collaborate picked automatically, Solo disabled (1 player only). Start is blocked until a scene is added.",
    build: () => {
      const g = new MockGame({ players: room(3) })
      g.chat("jo", "hiii")
      return { state: g.state, ownId: "olive", at: g.now }
    },
  },
  {
    id: "lobby-host-3",
    group: "Lobby",
    title: "Host, 3 scenes",
    notes: "4 players, downloads part done: one waiting, one at 45%.",
    build: () => {
      const g = new MockGame({ players: room(4), scenes: [DINER, SPACE_TEA, LIGHTHOUSE] })
      for (const s of [DINER, SPACE_TEA, LIGHTHOUSE]) g.sceneStatus("barty", s.selected.sceneHash, { state: "ready" })
      g.sceneStatus("jo", DINER.selected.sceneHash, { state: "ready" })
      g.sceneStatus("jo", SPACE_TEA.selected.sceneHash, { state: "downloading", percent: 45 })
      g.chat("barty", "downloading is taking ages on the train wifi")
      return { state: g.state, ownId: "olive", at: g.now }
    },
  },
  {
    id: "lobby-host-5",
    group: "Lobby",
    title: "Host, 5 scenes (the most), 8 players",
    notes: "Long names and titles, a failed download, random roles, untimed recording. The lighthouse is from the starter pack (a box on Butter); the rest are custom scenes, with Save on their rows.",
    build: () => {
      const scenes = [DINER, SPACE_TEA, LIGHTHOUSE, PARLIAMENT, SITCOM]
      const g = new MockGame({ players: room(8), scenes, settings: { roleAssignment: "random", dubbingTime: "unlimited" } }).allScenesReady()
      g.apply({ type: "UPDATE_SETTINGS", settings: { scenes: g.state.settings.scenes.map((s) => (s.sceneHash === LIGHTHOUSE.selected.sceneHash ? { ...s, origin: "starter" as const } : s)) } })
      g.sceneStatus("wendy", SITCOM.selected.sceneHash, { state: "failed" })
      g.sceneStatus("kenji", PARLIAMENT.selected.sceneHash, { state: "downloading", percent: 12 })
      g.sceneStatus("kenji", SITCOM.selected.sceneHash, { state: "waiting" })
      return { state: g.state, ownId: "olive", at: g.now }
    },
  },
  {
    id: "lobby-host-browser",
    group: "Lobby",
    title: "Host, Scene library shelves",
    notes: "3 players, 2 scenes in (both in the In the game tray). Shelves: Good for 3 players, Short, quick scenes, Your custom scenes (with the upload card). One public scene has no thumbnail. Tap a card for its details.",
    build: () => {
      const g = new MockGame({ players: room(3), scenes: [LIGHTHOUSE, SITCOM] })
      return { state: g.state, ownId: "olive", at: g.now, sceneBrowser: "few-films" }
    },
  },
  {
    id: "lobby-host-browser-films",
    group: "Lobby",
    title: "Host, Scene library with many scenes",
    notes: "As above, plus 8 public scenes each from a film of its own: shelves long enough to swipe, and See all. Browse all scenes has search, filters and sorting.",
    build: () => {
      const g = new MockGame({ players: room(3), scenes: [LIGHTHOUSE, SITCOM] })
      return { state: g.state, ownId: "olive", at: g.now, sceneBrowser: "many-films" }
    },
  },
  {
    id: "lobby-host-all",
    group: "Lobby",
    title: "Host, All scenes",
    notes: "Browse all scenes: search, All / Public / Custom, players, length, and the order on the right. Every scene, public, the host's own and other players', in one grid.",
    build: () => {
      const g = new MockGame({ players: room(4), scenes: [LIGHTHOUSE] })
      return { state: g.state, ownId: "olive", at: g.now, sceneBrowser: "many-films", library: { scenes: "host", browser: { view: { kind: "all" } } } }
    },
  },
  {
    id: "lobby-host-yours",
    group: "Lobby",
    title: "Host, players' votes and their scenes",
    notes: "4 players. Players' votes first (avatars on the cards), then Good for 4 players and Short, quick scenes mixing public, the host's own and other players' scenes, then Your custom scenes (two just added, New) and Other players' scenes with Get.",
    build: () => {
      const g = new MockGame({ players: room(4), scenes: [LIGHTHOUSE, SITCOM] })
        .voteScenes("barty", "01".repeat(32), "02".repeat(32))
        .voteScenes("jo", "01".repeat(32))
        .voteScenes("priya", "01".repeat(32), "f2".repeat(32))
      return { state: g.state, ownId: "olive", at: g.now, library: { scenes: "host", browser: {}, jobs: true } }
    },
  },
  {
    id: "lobby-host-yours-empty",
    group: "Lobby",
    title: "Host, no custom scenes yet",
    notes: "Your custom scenes with nothing in it: the upload card, and what the page is for.",
    build: () => {
      const g = new MockGame({ players: room(3) })
      return { state: g.state, ownId: "olive", at: g.now, library: { scenes: "empty", browser: { view: { kind: "yours" } } } }
    },
  },
  {
    id: "lobby-host-yours-detail",
    group: "Lobby",
    title: "Host, one of their scenes' details",
    notes: "Size, quality, dates and where it came from, then Download .dubbl and Remove (which asks first).",
    build: () => {
      const g = new MockGame({ players: room(3), scenes: [SITCOM] })
      return { state: g.state, ownId: "olive", at: g.now, library: { scenes: "host", browser: { detail: PARLIAMENT.selected.sceneHash } } }
    },
  },
  {
    id: "lobby-host-manager",
    group: "Lobby",
    title: "Your custom scenes",
    notes: "Behind Your custom scenes' See all and manage (and the landing page's Your scenes): kept in this browser only, with storage and Download all (.zip, running here with Stop), a search, the upload card, and a ⋯ menu on each card (Download, Remove).",
    build: () => {
      const g = new MockGame({ players: room(3), scenes: [SITCOM] })
      return { state: g.state, ownId: "olive", at: g.now, library: { scenes: "host", browser: { view: { kind: "yours" } }, jobs: true } }
    },
  },
  {
    id: "lobby-host-version",
    group: "Lobby",
    title: "Another version of a scene",
    notes: "Adding a newer cut of a scene the host has: both side by side, the differences picked out, the newer marked, and Do the same for the rest.",
    build: () => {
      const g = new MockGame({ players: room(3), scenes: [SITCOM] })
      return { state: g.state, ownId: "olive", at: g.now, library: { scenes: "host", prompt: true } }
    },
  },
  {
    id: "lobby-host-room",
    group: "Lobby",
    title: "Host, getting a player's scene",
    notes: "Other players' scenes' See all: someone else's scene has a Red origin circle and Red Save to library; the lighthouse is on its way. Once it's here it's the host's, with Add like the rest. Get all gets every one the host lacks.",
    build: () => {
      const g = new MockGame({ players: room(4), scenes: [SITCOM] })
      return { state: g.state, ownId: "olive", at: g.now, library: { scenes: "host", browser: { view: { kind: "shelf", id: "others" } }, gets: true } }
    },
  },
  {
    id: "lobby-guest-library",
    group: "Lobby",
    title: "Player, with the Scene library",
    notes: "Scene library by the Scenes heading: every scene, the player's own and everyone else's. Each custom scene in the list has a Keep button (filled once kept).",
    build: () => {
      const g = new MockGame({ players: room(4), scenes: [SPACE_TEA, SITCOM] }).allScenesReady()
      return { state: g.state, ownId: "jo", at: g.now, library: { scenes: "player" } }
    },
  },
  {
    id: "lobby-guest-browser",
    group: "Lobby",
    title: "Player, getting the room's scenes",
    notes: "A player's shelves: Vote stars instead of Add (two used, one left, in the bar along the bottom), and the scene already in the game marked. Other players' scenes: one coming in (a ring), one next, one that failed. Only the host picks.",
    build: () => {
      const g = new MockGame({ players: room(4), scenes: [SITCOM] }).voteScenes("jo", "01".repeat(32), "03".repeat(32)).voteScenes("barty", "01".repeat(32))
      return { state: g.state, ownId: "jo", at: g.now, library: { scenes: "player", browser: {}, gets: true } }
    },
  },
  {
    id: "lobby-guest-browser-detail",
    group: "Lobby",
    title: "Player, someone else's scene's details",
    notes: "Whose it is, what a listing knows (size, quality, date), and Save to library.",
    build: () => {
      const g = new MockGame({ players: room(4), scenes: [SITCOM] })
      return { state: g.state, ownId: "jo", at: g.now, library: { scenes: "player", browser: { detail: "f2".repeat(32) } } }
    },
  },
  {
    id: "lobby-settings",
    group: "Lobby",
    title: "Settings cog open",
    notes: "Sound mix, then the mic: picker (only with 2+ mics, so this browser's own), Test mic, Volume and Latency correction, Run mic setup. Then Privacy: the usage stats opt-out.",
    build: () => {
      const g = new MockGame({ players: room(3), scenes: [DINER] })
      return { state: g.state, ownId: "olive", at: g.now, settingsOpen: true }
    },
  },
  {
    id: "lobby-host-alone",
    group: "Lobby",
    title: "Host on their own",
    notes: "1 scene, 1 player: Solo is picked, Collaborate is disabled (2+ players), ready to start.",
    build: () => {
      const g = new MockGame({ players: room(1), scenes: [DINER] })
      return { state: g.state, ownId: "olive", at: g.now }
    },
  },
  {
    id: "lobby-host-solo",
    group: "Lobby",
    title: "Solo, on their own",
    notes: "2 scenes, Solo picked: ready to start.",
    build: () => {
      const g = new MockGame({ players: room(1), scenes: [DINER, LIGHTHOUSE], settings: { mode: "solo", dubbingTime: "unlimited" } })
      return { state: g.state, ownId: "olive", at: g.now }
    },
  },
  {
    id: "lobby-guest-empty",
    group: "Lobby",
    title: "Player, no scenes",
    notes: "Waiting for the host to pick.",
    build: () => {
      const g = new MockGame({ players: room(3) })
      return { state: g.state, ownId: "jo", at: g.now }
    },
  },
  {
    id: "lobby-guest-3",
    group: "Lobby",
    title: "Player, 3 scenes downloading",
    notes: "Own downloads: one ready, one at 62%, one waiting.",
    build: () => {
      const g = new MockGame({ players: room(4), scenes: [DINER, SPACE_TEA, LIGHTHOUSE] })
      g.sceneStatus("barty", DINER.selected.sceneHash, { state: "ready" })
      g.sceneStatus("barty", SPACE_TEA.selected.sceneHash, { state: "downloading", percent: 62 })
      return { state: g.state, ownId: "barty", at: g.now }
    },
  },
  {
    id: "lobby-guest-5",
    group: "Lobby",
    title: "Player, 5 scenes, all ready",
    notes: "8 players, everyone ready, waiting for the host to start.",
    build: () => {
      const g = new MockGame({ players: room(8), scenes: [DINER, SPACE_TEA, LIGHTHOUSE, PARLIAMENT, SITCOM] }).allScenesReady()
      return { state: g.state, ownId: "wendy", at: g.now }
    },
  },
  {
    id: "lobby-host-last-game",
    group: "Lobby",
    title: "Host, back after a game",
    notes: "The last game's 3 dubs are on the shelf, bottom left. Open it to see them.",
    build: () => {
      const g = finalFour()
      const lastGame = g.state
      g.enter("lobby")
      return { state: g.state, ownId: "olive", at: g.now, lastGame }
    },
  },
  {
    id: "lobby-guest-last-game",
    group: "Lobby",
    title: "Player, back after a game",
    notes: "The shelf beside the wait for the host.",
    build: () => {
      const g = finalFour()
      const lastGame = g.state
      g.enter("lobby")
      return { state: g.state, ownId: "jo", at: g.now, lastGame }
    },
  },
  {
    id: "lobby-guest-failed",
    group: "Lobby",
    title: "Player, a download failed",
    notes: "Shows the retry.",
    build: () => {
      const g = new MockGame({ players: room(3), scenes: [DINER, SPACE_TEA] })
      g.sceneStatus("jo", DINER.selected.sceneHash, { state: "ready" })
      g.sceneStatus("jo", SPACE_TEA.selected.sceneHash, { state: "failed" })
      return { state: g.state, ownId: "jo", at: g.now }
    },
  },

  // Watch original
  {
    id: "watch-mid",
    group: "Watch original",
    title: "Mid-scene, 2 skip votes",
    notes: "4 players, own skip vote in.",
    build: () => {
      const g = game(4, [DINER]).enter("watching").skipWatch("jo", "olive")
      return { state: g.state, ownId: "olive", at: g.afterStart(10_000) }
    },
  },
  {
    id: "watch-8",
    group: "Watch original",
    title: "8 players, long title, one dropped",
    notes: "Sam has dropped, so the skip count is out of 7.",
    build: () => {
      const g = game(8, [SITCOM]).enter("watching").drop("sam").skipWatch("jo", "priya", "kenji", "ana", "wendy")
      return { state: g.state, ownId: "barty", at: g.afterStart(16_000) }
    },
  },
  {
    id: "watch-curtains",
    group: "Watch original",
    title: "Curtains closing",
    notes: "The lead-in, before the film leader.",
    build: () => {
      const g = game(4, [DINER]).enter("watching")
      return { state: g.state, ownId: "olive", at: g.timing.enteredAt + 800 }
    },
  },
  {
    id: "watch-leader",
    group: "Watch original",
    title: "Film leader",
    notes: "The 3, 2, 1 before the scene.",
    build: () => {
      const g = game(4, [DINER]).enter("watching")
      return { state: g.state, ownId: "olive", at: g.timing.enteredAt + LEAD_IN_MS.curtains + 1_300 }
    },
  },

  // Role assignment
  {
    id: "roles-vote-open",
    group: "Role assignment",
    title: "Vote open",
    notes: "4 players: one locked in, one still picking two roles, two yet to vote.",
    build: () => {
      const g = game(4, [DINER]).enter("watching").enter("role-selection")
      g.ballot("jo", ["waitress"]).ballot("barty", ["stranger", "waitress"], false)
      return { state: g.state, ownId: "olive", at: g.afterStart(9_000) }
    },
  },
  {
    id: "roles-vote-open-8",
    group: "Role assignment",
    title: "Vote open, 8 players, long role names",
    notes: "Everyone wants the Captain, a tie for the Narrator, Sam dropped, own picks not locked in.",
    build: () => {
      const g = game(8, [SPACE_TEA]).enter("watching").enter("role-selection").drop("sam")
      g.ballot("olive", ["captain", "mum"])
        .ballot("barty", ["captain"])
        .ballot("jo", ["captain", "narrator"])
        .ballot("priya", ["narrator"])
        .ballot("kenji", ["robot", "captain"], false)
        .ballot("wendy", ["narrator", "robot"], false)
      return { state: g.state, ownId: "wendy", at: g.beforeEnd(4_000) }
    },
  },
  {
    id: "roles-vote-closed",
    group: "Role assignment",
    title: "Vote closed, cast shown",
    notes: "The cast has settled on the cards, before the splash.",
    build: () => {
      const g = game(4, [DINER]).enter("watching").enter("role-selection")
      g.ballot("jo", ["waitress"]).ballot("barty", ["stranger"]).ballot("olive", ["detective", "stranger"])
      g.closeRoleVote({ cast: DINER_CAST })
      return { state: g.state, ownId: "olive", at: g.now + VOTE_CAST_SETTLE_MS + 300 }
    },
  },
  {
    id: "roles-vote-closed-8",
    group: "Role assignment",
    title: "Vote closed, 8 players, 3 spectate",
    build: () => {
      const g = game(8, [PARLIAMENT]).enter("watching").enter("role-selection")
      g.ballot("olive", ["speaker"]).ballot("barty", ["pm"]).ballot("wendy", ["opposition", "pm"]).ballot("jo", ["seal"])
      g.closeRoleVote({ cast: PARLIAMENT_CAST })
      return { state: g.state, ownId: "kenji", at: g.now + VOTE_CAST_SETTLE_MS + 300 }
    },
  },
  {
    id: "roles-random-dealing",
    group: "Role assignment",
    title: "Random deal, mid-deal",
    notes: "Two of four roles dealt.",
    build: () => {
      const g = game(4, [SPACE_TEA], { roleAssignment: "random" }).enter("watching").enter("role-selection", { cast: SPACE_CAST })
      const { perRoleMs } = randomCastTimeline(SPACE_TEA.selected.roles.length)
      return { state: g.state, ownId: "olive", at: g.afterStart(perRoleMs * 2 + 200) }
    },
  },
  {
    id: "roles-random-dealt",
    group: "Role assignment",
    title: "Random deal, all dealt",
    notes: "Long role names, one player with two roles.",
    build: () => {
      const g = game(4, [SPACE_TEA], { roleAssignment: "random" }).enter("watching").enter("role-selection", { cast: SPACE_CAST })
      const { dealMs } = randomCastTimeline(SPACE_TEA.selected.roles.length)
      return { state: g.state, ownId: "barty", at: g.afterStart(dealMs + 300) }
    },
  },
  {
    id: "roles-random-8",
    group: "Role assignment",
    title: "Random deal, 8 players",
    build: () => {
      const g = game(8, [PARLIAMENT], { roleAssignment: "random" }).enter("watching").enter("role-selection", { cast: PARLIAMENT_CAST })
      const { dealMs } = randomCastTimeline(PARLIAMENT.selected.roles.length)
      return { state: g.state, ownId: "ana", at: g.afterStart(dealMs + 300) }
    },
  },

  // Splashes
  {
    id: "splash-cast",
    group: "Splashes",
    title: "\"You're playing ...\"",
    notes: "After the role vote.",
    build: () => {
      const g = game(4, [DINER]).enter("watching").enter("role-selection").closeRoleVote({ cast: DINER_CAST })
      return { state: g.state, ownId: "olive", at: g.beforeEnd(1_200) }
    },
  },
  {
    id: "splash-cast-two-roles",
    group: "Splashes",
    title: "\"You're playing ...\" two long roles",
    build: () => {
      const g = game(4, [SPACE_TEA], { roleAssignment: "random" }).enter("watching").enter("role-selection", { cast: SPACE_CAST })
      return { state: g.state, ownId: "barty", at: g.beforeEnd(1_200) }
    },
  },
  {
    id: "splash-spectate",
    group: "Splashes",
    title: "\"You're spectating this one!\"",
    build: () => {
      const g = game(8, [PARLIAMENT], { roleAssignment: "random" }).enter("watching").enter("role-selection", { cast: PARLIAMENT_CAST })
      return { state: g.state, ownId: "kenji", at: g.beforeEnd(1_200) }
    },
  },
  {
    id: "splash-wrap",
    group: "Splashes",
    title: "\"That's a wrap!\"",
    notes: "The desk, then this player finishes a moment after it loads.",
    build: () => {
      const g = game(4, [DINER]).enter("watching").enter("role-selection", { cast: DINER_CAST }).closeRoleVote({ cast: DINER_CAST })
      g.enter("dubbing").takes("all").doneDubbing("jo")
      const before = g.state
      g.doneDubbing("olive")
      return { state: before, ownId: "olive", at: g.afterStart(30_000), next: { afterMs: 1_500, state: g.state } }
    },
  },
  {
    id: "splash-voting",
    group: "Splashes",
    title: "\"Voting time!\"",
    notes: "At the end of the reveal.",
    build: () => {
      const g = game(4, [DINER]).enter("watching").enter("role-selection", { cast: DINER_CAST }).closeRoleVote({ cast: DINER_CAST })
      g.enter("dubbing").takes("all").enter("reveal")
      return { state: g.state, ownId: "olive", at: g.beforeEnd(1_200) }
    },
  },
  {
    id: "splash-round-complete",
    group: "Splashes",
    title: "\"Round 1 complete!\" (Solo)",
    notes: "At the end of a Solo reveal, in place of the vote, before the curtains close for round 2.",
    build: () => {
      const g = new MockGame({ players: room(1), scenes: [DINER, LIGHTHOUSE], settings: { mode: "solo" } }).allScenesReady()
      g.enter("watching").enter("dubbing").takes("all").enter("reveal")
      return { state: g.state, ownId: "olive", at: g.beforeEnd(1_200) }
    },
  },

  // Dubbing
  {
    id: "desk",
    group: "Dubbing",
    title: "Dubbing desk",
    notes: "3 lines, the first one sent.",
    build: () => {
      const g = dinerDubbing(4)
      const first = DINER.selected.roles.find((r) => r.id === "detective")!.clipIds[0]
      g.takes([first])
      return { state: g.state, ownId: "olive", at: g.afterStart(25_000) }
    },
  },
  {
    id: "desk-solo",
    group: "Dubbing",
    title: "Solo, no time limit",
    notes: "Every role is the player's; no timer bar.",
    build: () => {
      const g = new MockGame({ players: room(1), scenes: [DINER], settings: { mode: "solo", dubbingTime: "unlimited" } }).allScenesReady()
      g.enter("watching").enter("dubbing")
      return { state: g.state, ownId: "olive", at: g.afterStart(25_000) }
    },
  },
  {
    id: "desk-settings",
    group: "Dubbing",
    title: "Settings cog while dubbing",
    notes: "Mic tests and setup are off; sliders still work.",
    build: () => {
      const g = dinerDubbing(4)
      return { state: g.state, ownId: "olive", at: g.afterStart(25_000), settingsOpen: true }
    },
  },
  {
    id: "desk-long",
    group: "Dubbing",
    title: "Desk, two long roles, long lines",
    notes: "Narrator and Captain: long script lines. One take failed to send, one still sending. Under 10 seconds left.",
    build: () => {
      const g = game(4, [SPACE_TEA], { roleAssignment: "random" }).enter("watching").enter("role-selection", { cast: SPACE_CAST }).enter("dubbing")
      const [narrator1] = SPACE_TEA.selected.roles.find((r) => r.id === "narrator")!.clipIds
      const [captain1, captain2] = SPACE_TEA.selected.roles.find((r) => r.id === "captain")!.clipIds
      g.takes([narrator1, captain1])
      return {
        state: g.state,
        ownId: "barty",
        at: g.beforeEnd(8_000),
        uploads: { [captain2]: { state: "failed", message: "The host didn't answer" }, [captain1]: { state: "sending" } },
      }
    },
  },
  {
    id: "waiting-dubber",
    group: "Dubbing",
    title: "Waiting room, done dubbing",
    notes: "Two done, Bartholomew still on his lines.",
    build: () => {
      const g = dinerDubbing(4)
      const [olive1, olive2, olive3] = DINER.selected.roles.find((r) => r.id === "detective")!.clipIds
      const [jo1, jo2, jo3, jo4] = DINER.selected.roles.find((r) => r.id === "waitress")!.clipIds
      const [barty1] = DINER.selected.roles.find((r) => r.id === "stranger")!.clipIds
      g.takes([olive1, olive2, olive3, jo1, jo2, jo3, jo4, barty1]).doneDubbing("olive", "jo")
      return { state: g.state, ownId: "olive", at: g.beforeEnd(25_000) }
    },
  },
  {
    id: "waiting-spectator-8",
    group: "Dubbing",
    title: "Waiting room, spectator, 8 players",
    notes: "Sam (a dubber) has dropped.",
    build: () => {
      const g = game(8, [PARLIAMENT], { roleAssignment: "random" }).enter("watching").enter("role-selection", { cast: PARLIAMENT_CAST }).enter("dubbing")
      const clips = (role: string) => PARLIAMENT.selected.roles.find((r) => r.id === role)!.clipIds
      g.takes([...clips("speaker"), ...clips("seal"), clips("pm")[0], clips("backbencher")[0]]).doneDubbing("olive", "jo").drop("sam")
      return { state: g.state, ownId: "kenji", at: g.afterStart(40_000) }
    },
  },

  // Reveal
  {
    id: "reveal-leader",
    group: "Reveal",
    title: "Film leader before the dub",
    build: () => {
      const g = dinerReveal(4)
      return { state: g.state, ownId: "olive", at: g.timing.enteredAt + LEAD_IN_MS.curtains + 1_300 }
    },
  },
  {
    id: "reveal-playing",
    group: "Reveal",
    title: "Playing, with reactions",
    build: () => {
      const g = dinerReveal(4)
      const at = g.afterStart(5_000)
      g.now = at
      g.react("jo", "😂", 1_800).react("barty", "🔥", 900).react("priya", "💀", 300).react("jo", "🤣", 100)
      return { state: g.state, ownId: "olive", at }
    },
  },
  {
    id: "reveal-8-lost",
    group: "Reveal",
    title: "8 players, lost takes",
    notes: "Two of Bartholomew's takes didn't arrive, so they play silent. Sam has dropped.",
    build: () => {
      const g = game(8, [PARLIAMENT], { roleAssignment: "random" }).enter("watching").enter("role-selection", { cast: PARLIAMENT_CAST })
      g.enter("dubbing").takes("all").enter("reveal").drop("sam")
      const pm = PARLIAMENT.selected.roles.find((r) => r.id === "pm")!.clipIds
      const lostTakes = pm.map((clipId) => g.state.dubs[clipId].sha256)
      const at = g.afterStart(15_000)
      g.now = at
      g.react("kenji", "👏", 600).react("ana", "😮", 200)
      return { state: g.state, ownId: "wendy", at, lostTakes }
    },
  },

  // Voting
  {
    id: "voting-open",
    group: "Voting",
    title: "Vote open",
    notes: "One vote in, own not yet.",
    build: () => {
      const g = dinerReveal(4).enter("voting").votes({ jo: "barty" })
      return { state: g.state, ownId: "olive", at: g.afterStart(6_000) }
    },
  },
  {
    id: "voting-voted",
    group: "Voting",
    title: "Own vote in",
    build: () => {
      const g = dinerReveal(4).enter("voting").votes({ jo: "barty", olive: "jo", priya: "olive" })
      return { state: g.state, ownId: "olive", at: g.afterStart(9_000) }
    },
  },
  {
    id: "voting-8-spectator",
    group: "Voting",
    title: "8 players, spectator voting",
    notes: "5 candidates, long names, Sam dropped.",
    build: () => {
      const g = game(8, [PARLIAMENT], { roleAssignment: "random" }).enter("watching").enter("role-selection", { cast: PARLIAMENT_CAST })
      g.enter("dubbing").takes("all").enter("reveal").enter("voting").drop("sam").votes({ olive: "barty", jo: "wendy", ana: "barty" })
      return { state: g.state, ownId: "kenji", at: g.afterStart(5_000) }
    },
  },
  {
    id: "voting-two",
    group: "Voting",
    title: "2 players",
    notes: "Each can only vote for the other.",
    build: () => {
      const g = game(2, [LIGHTHOUSE]).enter("watching").enter("role-selection", { cast: { keeper: "jo", gull: "olive" } }).closeRoleVote()
      g.enter("dubbing").takes("all").enter("reveal").enter("voting")
      return { state: g.state, ownId: "olive", at: g.afterStart(3_000) }
    },
  },

  // Round results
  {
    id: "round-results",
    group: "Round results",
    title: "Round 1 of 3",
    build: () => {
      const g = game(4, [DINER, SPACE_TEA, LIGHTHOUSE]).playRound({ cast: DINER_CAST, votes: { olive: "barty", jo: "barty", priya: "jo", barty: "olive" } })
      return { state: g.state, ownId: "olive", at: g.beforeEnd(1_000) }
    },
  },
  {
    id: "round-results-tie",
    group: "Round results",
    title: "Tie at the top, 0 points",
    notes: "Olive and Jo tie, Bartholomew got no votes, two skipped.",
    build: () => {
      const g = game(5, [DINER, LIGHTHOUSE]).playRound({ cast: DINER_CAST, votes: { olive: "jo", jo: "olive", barty: null, priya: null, wendy: null } })
      return { state: g.state, ownId: "barty", at: g.beforeEnd(1_000) }
    },
  },
  {
    id: "round-results-counting",
    group: "Round results",
    title: "Mid count-up",
    build: () => {
      const g = game(4, [DINER, SPACE_TEA]).playRound({ cast: DINER_CAST, votes: { olive: "barty", jo: "barty", priya: "jo", barty: "olive" } })
      return { state: g.state, ownId: "olive", at: g.afterStart(1_400) }
    },
  },
  {
    id: "round-results-8",
    group: "Round results",
    title: "8 players, round 2",
    notes: "Running totals from round 1, Sam dropped.",
    build: () => {
      const g = game(8, [DINER, PARLIAMENT, SITCOM], { roleAssignment: "random" })
      g.playRound({ cast: { waitress: "ana", detective: "kenji", stranger: "priya" }, votes: { olive: "ana", barty: "kenji", jo: "ana", wendy: "priya", sam: "ana" } })
      g.playRound({
        cast: PARLIAMENT_CAST,
        votes: { olive: "barty", barty: "wendy", jo: "wendy", priya: "olive", kenji: "wendy", ana: "jo", wendy: "barty" },
      })
      g.drop("sam")
      return { state: g.state, ownId: "olive", at: g.beforeEnd(1_000) }
    },
  },

  // Final results
  {
    id: "final-drumroll",
    group: "Final results",
    title: "Drumroll",
    build: () => {
      const g = finalFour()
      return { state: g.state, ownId: "olive", at: g.afterStart(900) }
    },
  },
  {
    id: "final-marquee",
    group: "Final results",
    title: "Winner in the marquee",
    build: () => {
      const g = finalFour()
      return { state: g.state, ownId: "olive", at: g.afterStart(2_800) }
    },
  },
  {
    id: "final-board",
    group: "Final results",
    title: "Board, trophies and downloads",
    notes: "3 rounds, some players ready.",
    build: () => {
      const g = finalFour().ready("jo", "priya")
      return { state: g.state, ownId: "olive", at: g.afterStart(12_000) }
    },
  },
  {
    id: "final-solo",
    group: "Final results",
    title: "Solo: that's a wrap",
    notes: "2 rounds played alone: no board or trophies, just the dubs.",
    build: () => {
      const g = new MockGame({ players: room(1), scenes: [DINER, LIGHTHOUSE], settings: { mode: "solo" } }).allScenesReady()
      g.enter("watching").enter("dubbing").takes("all").enter("reveal")
      g.enter("watching").enter("dubbing").takes("all").enter("reveal")
      g.enter("final-results")
      return { state: g.state, ownId: "olive", at: g.afterStart(3_000) }
    },
  },
  {
    id: "final-tie",
    group: "Final results",
    title: "Tie at the top",
    build: () => {
      const g = game(4, [DINER, LIGHTHOUSE])
      g.playRound({ cast: DINER_CAST, votes: { olive: "jo", jo: "olive", barty: "jo", priya: "olive" } })
      g.playRound({ cast: LIGHTHOUSE_CAST, votes: { olive: "priya", priya: "olive", jo: "olive", barty: "priya" } })
      g.enter("final-results")
      return { state: g.state, ownId: "barty", at: g.afterStart(12_000) }
    },
  },
  {
    id: "final-8",
    group: "Final results",
    title: "8 players, someone on 0",
    notes: "Sam dropped, Ana never scored, own player ready.",
    build: () => {
      const g = game(8, [PARLIAMENT, SITCOM, DINER], { roleAssignment: "random" })
      g.playRound({
        cast: PARLIAMENT_CAST,
        votes: { olive: "barty", barty: "wendy", jo: "wendy", priya: "olive", kenji: "wendy", ana: "jo", sam: "barty", wendy: "barty" },
      })
      g.playRound({ cast: { king: "kenji", jester: "priya", knight: "ana" }, votes: { olive: "priya", barty: "priya", jo: "kenji", wendy: "kenji", sam: "priya" } })
      g.playRound({ cast: { waitress: "sam", detective: "jo", stranger: "olive" }, votes: { barty: "jo", priya: "olive", kenji: "jo", ana: "sam", wendy: "jo" } })
      g.enter("final-results").drop("sam").ready("wendy", "kenji")
      return { state: g.state, ownId: "wendy", at: g.afterStart(12_000) }
    },
  },

  // Game ended
  {
    id: "ended-dropped",
    group: "Game ended",
    title: "Disconnected, with the game's downloads",
    build: () => {
      const g = dinerDubbing(4).takes("all")
      return { state: g.state, ownId: "jo", at: g.afterStart(20_000), ended: { hostLeft: false, download: true } }
    },
  },
  {
    id: "ended-host-left",
    group: "Game ended",
    title: "The host left",
    build: () => {
      const g = game(4, [DINER])
      return { state: g.state, ownId: "jo", at: g.now, ended: { hostLeft: true, download: false } }
    },
  },
]

/** The Diner, cast and dubbing. */
function dinerDubbing(count: number): MockGame {
  return game(count, [DINER]).enter("watching").enter("role-selection").closeRoleVote({ cast: DINER_CAST }).enter("dubbing")
}

/** The Diner, every line taken, at the reveal. */
function dinerReveal(count: number): MockGame {
  return dinerDubbing(count).takes("all").doneDubbing("olive", "jo", "barty").enter("reveal")
}

/** 4 players, 3 rounds, on the final results. */
function finalFour(): MockGame {
  const g = game(4, [DINER, SPACE_TEA, LIGHTHOUSE])
  g.playRound({ cast: DINER_CAST, votes: { olive: "barty", jo: "barty", priya: "jo", barty: "olive" } })
  g.playRound({ cast: SPACE_CAST, votes: { olive: "barty", jo: "olive", priya: "barty", barty: "jo" } })
  g.playRound({ cast: LIGHTHOUSE_CAST, votes: { olive: "priya", jo: "priya", priya: "olive", barty: "priya" } })
  return g.enter("final-results")
}

export function mockFixture(id: string): MockFixture | undefined {
  return MOCK_FIXTURES.find((f) => f.id === id)
}
