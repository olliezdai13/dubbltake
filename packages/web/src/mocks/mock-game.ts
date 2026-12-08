/**
 * Builds mock game states by playing a scripted game through the real
 * reducer and phase machine (shared: reduce, enterPhase, wrapUpPhase), so
 * every mock is a state the host could really broadcast. Pure, with no
 * browser APIs, so the fixtures can be checked in unit tests.
 *
 * Time is on a fixed host clock starting at MOCK_EPOCH, so states (and the
 * moment each mock is frozen at) are the same on every load.
 */

import {
  createInitialState,
  defaultThumbnailMs,
  describeSelectedScene,
  enterPhase,
  MEDIA_TYPES,
  reduce,
  SCENE_FORMAT_VERSION,
  THUMBNAIL,
  wrapUpPhase,
  type Action,
  type AvatarSpec,
  type DubRef,
  type GameSettings,
  type GameState,
  type Phase,
  type Player,
  type PlayerId,
  type ReactionEmoji,
  type RoleCasting,
  type SceneManifest,
  type ScenePackage,
  type SelectedScene,
} from "@dubbltake/shared"

/** The mock host clock's start: noon, 12 November 2026, UTC. */
export const MOCK_EPOCH = Date.UTC(2026, 10, 12, 12, 0, 0)

// --- Players ---

export interface PlayerSpec {
  id: PlayerId
  name: string
  avatar: AvatarSpec
}

export function mockPlayer(spec: PlayerSpec, overrides: Partial<Player> = {}): Player {
  return { ...spec, isHost: false, connected: true, keyHash: spec.id === "host" ? null : `key-${spec.id}`, scenes: {}, ...overrides }
}

// --- Scenes ---

export interface LineSpec {
  role: string
  startMs: number
  endMs: number
  line: string
}

export interface SceneSpec {
  /** One hex character: the scene's hash is 64 of it, so scenes are told apart. */
  hashChar: string
  id: string
  title: string
  durationMs: number
  /** Role id to name, in scene order. */
  roles: Record<string, string>
  lines: LineSpec[]
}

/**
 * A scene as the mocks need it: the manifest every player would have once
 * it's downloaded, and what the game state says about it. The media
 * entries describe placeholder files, made in the browser when a mock
 * needs to play the scene (placeholder-media.ts). No media file is ever
 * committed.
 */
export interface MockScene {
  spec: SceneSpec
  manifest: SceneManifest
  selected: SelectedScene
}

export function mockScene(spec: SceneSpec): MockScene {
  const media = (char: string, file: string, type: string) => ({ file, type, sha256: char.repeat(64), bytes: 1, durationMs: spec.durationMs })
  const manifest: SceneManifest = {
    formatVersion: SCENE_FORMAT_VERSION,
    id: spec.id,
    title: spec.title,
    media: {
      original: media("1", "original.mp4", MEDIA_TYPES.video),
      voice: media("2", "voice.opus", MEDIA_TYPES.opus),
      noVoice: media("3", "no-voice.opus", MEDIA_TYPES.opus),
    },
    // A stand-in: no screen shows mock thumbnails yet.
    thumbnail: { file: THUMBNAIL.file, type: THUMBNAIL.type, sha256: "4".repeat(64), bytes: 1, width: 480, height: 270, atMs: defaultThumbnailMs(spec.durationMs) },
    roles: Object.entries(spec.roles).map(([id, name]) => ({ id, name })),
    clips: spec.lines.map((l, i) => ({ id: `${spec.id}-c${i + 1}`, roleId: l.role, startMs: l.startMs, endMs: l.endMs, line: l.line })),
  }
  const sceneHash = spec.hashChar.repeat(64)
  return { spec, manifest, selected: describeSelectedScene(sceneHash, manifest) }
}

/** The scene as a package with no media in it, for what only reads the manifest (the lobby's scene rows). */
export function manifestOnlyPackage(manifest: SceneManifest, sceneHash: string): ScenePackage {
  return { manifest, manifestBytes: new Uint8Array(), sceneHash, files: new Map() }
}

// --- The scripted game ---

/** A seeded random, so casting and shuffles come out the same on every load. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export interface MockGameOptions {
  players: Player[]
  scenes?: MockScene[]
  settings?: Partial<Omit<GameSettings, "scenes">>
  seed?: number
}

/** Who plays what: role id to player id. Players not named spectate. */
export type CastSpec = Record<string, PlayerId>

/** A scripted game. Each step applies real actions to the state and moves the host clock on. */
export class MockGame {
  state: GameState
  /** The host clock, as the script has it. */
  now = MOCK_EPOCH
  readonly scenes: MockScene[]
  private readonly random: () => number
  private takeSerial = 0
  private reactionSerial = 0
  private chatSerial = 0

  constructor({ players, scenes = [], settings = {}, seed = 7 }: MockGameOptions) {
    this.scenes = scenes
    this.random = seededRandom(seed)
    let state: GameState = createInitialState()
    for (const player of players) state = reduce(state, { type: "JOIN_LOBBY", player })
    // A new room starts in Solo; mocks with a group play Collaborate unless they say otherwise.
    const mode = players.length > 1 ? "collaborate" : state.settings.mode
    state = reduce(state, { type: "UPDATE_SETTINGS", settings: { mode, ...settings, scenes: scenes.map((s) => s.selected) } })
    this.state = state
  }

  apply(...actions: Action[]): this {
    this.state = actions.reduce(reduce, this.state)
    return this
  }

  /** Moves the host clock on. */
  wait(ms: number): this {
    this.now += ms
    return this
  }

  get timing() {
    return this.state.phaseTiming
  }

  /** A player votes for scenes in the lobby (scene-votes.ts). */
  voteScenes(playerId: string, ...sceneHashes: string[]): this {
    for (const sceneHash of sceneHashes) this.apply({ type: "VOTE_SCENE", playerId, sceneHash, vote: true })
    return this
  }

  /** Every player has every scene. */
  allScenesReady(): this {
    for (const p of this.state.players) {
      for (const s of this.state.settings.scenes) {
        this.apply({ type: "REPORT_SCENE_STATUS", playerId: p.id, sceneHash: s.sceneHash, status: { state: "ready" } })
      }
    }
    return this
  }

  sceneStatus(playerId: PlayerId, sceneHash: string, status: Player["scenes"][string]): this {
    return this.apply({ type: "REPORT_SCENE_STATUS", playerId, sceneHash, status })
  }

  chat(senderId: PlayerId, text: string): this {
    const sender = this.state.players.find((p) => p.id === senderId)
    this.chatSerial += 1
    return this.apply({
      type: "SEND_CHAT",
      message: { id: this.chatSerial, senderId, senderName: sender?.name ?? senderId, text, sentAt: this.now - 60_000 + this.chatSerial * 1000 },
    })
  }

  /** Enters the next phase, as the host would when the one in progress ends. */
  enter(phase: Phase, { cast }: { cast?: CastSpec } = {}): this {
    const ends = this.state.phaseTiming.endsAt
    if (ends !== null && ends > this.now) this.now = ends
    this.now += 250
    const actions = enterPhase(this.state, phase, this.now, this.random)
    return this.apply(...withCast(actions, this.state, cast))
  }

  /** Ends the role vote: the roles are cast (from the ballots, or as given) and shown before dubbing. */
  closeRoleVote({ cast }: { cast?: CastSpec } = {}): this {
    const ends = this.state.phaseTiming.endsAt
    if (ends !== null && ends > this.now) this.now = ends
    const actions = wrapUpPhase(this.state, this.now, this.random)
    if (!actions) throw new Error("No open role vote to close")
    return this.apply(...withCast(actions, this.state, cast))
  }

  /** A role ballot. `done` locks it in. */
  ballot(playerId: PlayerId, roleIds: string[], done = true): this {
    return this.apply({ type: "CAST_VOTE", playerId, ballot: { roleIds, done } })
  }

  skipWatch(...playerIds: PlayerId[]): this {
    return this.apply(...playerIds.map((playerId): Action => ({ type: "VOTE_SKIP_WATCH", playerId, skip: true })))
  }

  /** The host gets a take for each clip given, from whoever voices its role. */
  takes(clipIds: string[] | "all", options: { takeCount?: number; complete?: boolean } = {}): this {
    const scene = this.state.settings.scenes[this.state.roundIndex]
    const holder = new Map(this.state.cast.map((c) => [c.roleId, c.playerId]))
    const ids = clipIds === "all" ? scene.roles.flatMap((r) => r.clipIds) : clipIds
    for (const clipId of ids) {
      const role = scene.roles.find((r) => r.clipIds.includes(clipId))
      const playerId = role && holder.get(role.id)
      if (!playerId) throw new Error(`No one voices ${clipId}`)
      this.takeSerial += 1
      const dub: DubRef = {
        playerId,
        sha256: takeHash(this.takeSerial),
        bytes: 4_000,
        sceneStartMs: clipStart(this.scenes[this.state.roundIndex], clipId),
        takeCount: options.takeCount ?? 1 + (this.takeSerial % 3),
        complete: options.complete ?? true,
      }
      this.apply({ type: "TAKE_RECEIVED", clipId, dub })
    }
    return this
  }

  doneDubbing(...playerIds: PlayerId[]): this {
    return this.apply(...playerIds.map((playerId): Action => ({ type: "SET_DONE_DUBBING", playerId })))
  }

  /** Reactions, `msAgo` before the clock's current time. */
  react(playerId: PlayerId, emoji: ReactionEmoji, msAgo = 0): this {
    this.reactionSerial += 1
    return this.apply({ type: "SEND_REACTION", reaction: { id: this.reactionSerial, playerId, emoji, sentAt: this.now - msAgo } })
  }

  /** Round votes: voter to candidate (null skips). */
  votes(ballots: Record<PlayerId, PlayerId | null>): this {
    return this.apply(
      ...Object.entries(ballots).map(([playerId, candidateId]): Action => ({ type: "CAST_ROUND_VOTE", playerId, candidateId })),
    )
  }

  /** Drops a player's connection, as the host sees it. */
  drop(playerId: PlayerId): this {
    return this.apply({ type: "PLAYER_LEFT", playerId })
  }

  ready(...playerIds: PlayerId[]): this {
    return this.apply(...playerIds.map((playerId): Action => ({ type: "SET_READY", playerId, ready: true })))
  }

  /**
   * A whole round, from watching to its results: roles dealt as given, every
   * line taken unless `takes` says which, and the votes as given.
   */
  playRound({ cast, takes = "all", votes }: { cast: CastSpec; takes?: string[] | "all"; votes: Record<PlayerId, PlayerId | null> }): this {
    return this.enter("watching")
      .enter("role-selection", { cast })
      .enter("dubbing")
      .takes(takes)
      .enter("reveal")
      .enter("voting")
      .votes(votes)
      .enter("round-results")
  }

  /** A host-clock moment `ms` after the phase's content started. */
  afterStart(ms: number): number {
    return this.state.phaseTiming.startsAt + ms
  }

  /** A host-clock moment `ms` before the phase ends. */
  beforeEnd(ms: number): number {
    const ends = this.state.phaseTiming.endsAt
    if (ends === null) throw new Error(`${this.state.phase} has no end`)
    return ends - ms
  }
}

/** The actions with any random cast swapped for the one given. */
function withCast(actions: Action[], state: GameState, cast: CastSpec | undefined): Action[] {
  if (!cast) return actions
  return actions.map((action) => (action.type === "CAST_ROLES" ? castAction(state, cast) : action))
}

function castAction(state: GameState, spec: CastSpec): Action {
  const scene = state.settings.scenes[state.roundIndex]
  const cast: RoleCasting[] = scene.roles.map((role) => {
    const playerId = spec[role.id]
    if (!playerId) throw new Error(`No one cast as ${role.id}`)
    return { roleId: role.id, playerId }
  })
  const dubbers = new Set(cast.map((c) => c.playerId))
  const spectators = state.players.filter((p) => p.connected && !dubbers.has(p.id)).map((p) => p.id)
  return { type: "CAST_ROLES", cast, spectators }
}

function clipStart(scene: MockScene | undefined, clipId: string): number {
  return scene?.manifest.clips.find((c) => c.id === clipId)?.startMs ?? 0
}

/** A distinct, valid-looking SHA-256 for each mock take. */
export function takeHash(serial: number): string {
  return serial.toString(16).padStart(8, "0").repeat(8)
}

