/**
 * Everything a front end needs to play, on any machine: the host's own browser
 * joins its room through one of these too, over a LocalPeerTransport. A UI
 * renders `getView()` and calls the methods below; it never sees a transport, a
 * session or a file.
 *
 * Underneath it mirrors the host's state (ClientSession), fetches every chosen
 * scene and reports progress (SceneFetcher), fetches every player's takes as
 * they arrive (TakeFetcher), and keeps and sends this player's own takes
 * (TakeStore, TakeUploader). Takes are kept until the next game starts: back in
 * the lobby, the last game's rounds and their takes are kept here (`lastGame`),
 * so every round's dub can still be downloaded.
 *
 * Environment-agnostic, like the rest of this package: encoding audio is the
 * front end's job, handed in as a function.
 */

import { Canceller } from "./abort.js"
import type { Intent } from "./actions.js"
import type { AvatarSpec } from "./avatar.js"
import { ClientSession } from "./client-session.js"
import type { ClientTransport } from "./client-transport.js"
import { fallbackSource, type FileSource } from "./file-source.js"
import type { FileLink, FileLookup } from "./file-transfer.js"
import { allDubs, currentScene, type GameState, type PlayerId, type SceneStatus, type SelectedScene } from "./game-state.js"
import { keptDubsOf, type KeptDub } from "./kept-dubs.js"
import type { JoinedMessage, JoinRejectedMessage } from "./messages.js"
import { SceneCache, SceneFetcher } from "./scene-fetch.js"
import type { SceneManifest } from "./scene.js"
import { sha256Hex, thumbnailOf, type ScenePackage } from "./scene-package.js"
import { defaultScheduler, type Scheduler } from "./scheduler.js"
import { TakeFetcher } from "./take-fetch.js"
import { TakeStore } from "./take-store.js"
import { takeIntent, TakeUploader, type TakeUpload, type UploadStatus } from "./take-uploader.js"

/** Download progress goes to the host at most this often, since every report is broadcast to all players. */
export const PROGRESS_REPORT_MS = 500
/** How long a leaving client waits for LEAVE_ROOM to go out before hanging up. The host usually hangs up first. */
export const LEAVE_GRACE_MS = 1000

/** Who a player joins as: a name and avatar, and an id and a secret key, of which the host only keeps the hash. */
export interface JoinRequest {
  name: string
  avatar: AvatarSpec
  playerId: string
  key: string
  keyHash: string
}

export type JoinOutcome = JoinedMessage | JoinRejectedMessage

/** A take as the front end hands it over, once it has encoded it. */
export type PreparedTake = Omit<TakeUpload, "clipId" | "sha256">

export interface ClientView {
  /** Set once the host accepts our join. */
  ownId: PlayerId | null
  /** The room's state. Null until the host accepts our join, as until then it isn't ours to show. */
  state: GameState | null
  /** The chosen scenes this player has all of, by scene hash. */
  scenes: ReadonlyMap<string, ScenePackage>
  /** The round in progress's scene, once this player has all of it. Null in the lobby. */
  scene: ScenePackage | null
  /**
   * Each chosen scene's thumbnail this player has, by scene hash: here as
   * soon as it arrives, well before the rest of the scene. Version 2
   * scenes have none.
   */
  thumbnails: ReadonlyMap<string, Uint8Array>
  /** Each chosen scene's manifest this player has (its lines, its rights), by scene hash: here as soon as it arrives. */
  manifests: ReadonlyMap<string, SceneManifest>
  /** The host closed the room on purpose: the game is over, so there's nothing to re-join. */
  roomClosed: boolean
  /**
   * The dubs this player can download: the game's rounds so far while it's
   * on, then the last game's in the lobby, until the next game starts.
   */
  dubs: readonly KeptDub[]
}

export interface GameClientOptions {
  /** Scenes already on this machine. Kept across rooms, so re-joining with the same scene costs nothing. */
  sceneCache?: SceneCache
  now?: () => number
  schedule?: Scheduler
  hashFile?: (bytes: Uint8Array) => Promise<string>
  /**
   * Where starter scenes come from (the starter scenes host), tried before
   * the host. Without it they come from the host like any other scene.
   */
  starterSource?: FileSource
  /**
   * Files this player already has on their own machine (their scene
   * library), tried before anywhere else, so a scene they keep is never
   * downloaded again.
   */
  localSource?: FileSource
  /** Other files this player hands the host when asked, besides their takes: their library's scenes (library-share.ts). */
  serveFiles?: FileLookup
}

/** The last game, kept from the return to the lobby until the next game starts. */
interface LastGame {
  dubs: KeptDub[]
  /** Copies of every take its dubs name that this player had, by sha256. */
  takes: Map<string, Uint8Array>
}

/** A scene fetch in progress. A newer one stops it reporting. */
interface SceneJob {
  fetcher: SceneFetcher
  attempt: number
  current: boolean
  failed: boolean
  /** Stops the download, when the scene is removed or a newer fetch replaces this one. */
  canceller: Canceller
}

export class GameClient {
  private readonly transport: ClientTransport
  private readonly session: ClientSession
  private readonly cache: SceneCache
  private readonly now: () => number
  private readonly schedule: Scheduler
  private readonly hashFile: (bytes: Uint8Array) => Promise<string>
  private readonly starterSource: FileSource | undefined
  private readonly localSource: FileSource | undefined
  private readonly serveFiles: FileLookup | undefined
  private readonly listeners = new Set<() => void>()
  private view: ClientView = { ownId: null, state: null, scenes: new Map(), scene: null, thumbnails: new Map(), manifests: new Map(), roomClosed: false, dubs: [] }
  private ownId: PlayerId | null = null
  private joinWaiter: ((outcome: JoinOutcome) => void) | null = null
  private closed = false

  /** This player's own takes, for the host to fetch, by `<round>:<clip id>`. Kept until the game ends. */
  private readonly ownTakes = new TakeStore()
  private uploader: TakeUploader<TakeUpload>
  /** How to get each line's latest take ready, so one that failed before it was ready can be got ready again. Only for the current round. */
  private preparers = new Map<string, () => Promise<PreparedTake>>()
  /** The host's file link, and a fetcher of our own for each, so a dropped link's downloads never hold up the new one's. */
  private fileLink: FileLink | null = null
  private sceneFetcher: SceneFetcher | null = null
  private takeFetcher: TakeFetcher | null = null
  /** The fetch of each chosen scene, by scene hash. */
  private readonly sceneJobs = new Map<string, SceneJob>()
  private sceneAttempt = 0
  /** Every scene fetched, by hash. Only offered while it's still chosen. */
  private readonly loaded = new Map<string, ScenePackage>()
  /** Thumbnails and manifests that arrived ahead of their scenes, by scene hash. */
  private readonly thumbnails = new Map<string, Uint8Array>()
  private readonly manifests = new Map<string, SceneManifest>()
  /** Which round own takes belong to: a new one starts with each watch-along. */
  private round: string | null = null
  /** The round's index, for keying own takes. */
  private roundIndex = 0
  /** The latest state of the game in progress, to keep once it's over. Null in the lobby. */
  private gameState: GameState | null = null
  private lastGame: LastGame | null = null

  constructor(transport: ClientTransport, options: GameClientOptions = {}) {
    this.transport = transport
    this.cache = options.sceneCache ?? new SceneCache()
    this.now = options.now ?? Date.now
    this.schedule = options.schedule ?? defaultScheduler
    this.hashFile = options.hashFile ?? sha256Hex
    this.starterSource = options.starterSource
    this.localSource = options.localSource
    this.serveFiles = options.serveFiles
    this.session = new ClientSession(transport, this.now)
    this.uploader = this.newUploader()
    this.session.onJoin((outcome) => this.joined(outcome))
    this.session.subscribe(() => this.update())
    transport.onFileLink((link) => this.useFileLink(link))
  }

  /** What to render. A new object whenever anything in it, or an upload's status, changes. */
  getView(): ClientView {
    return this.view
  }

  /** Called on every change to the view. Returns an unsubscribe function. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Asks the host to let us in. Call once the transport is connected. Resolves with the host's answer. */
  join(request: JoinRequest): Promise<JoinOutcome> {
    return new Promise((resolve) => {
      this.joinWaiter = resolve
      this.session.submit({ type: "JOIN_LOBBY", ...request })
    })
  }

  submit(intent: Intent): void {
    if (!this.closed) this.session.submit(intent)
  }

  /** The host's clock, for countdowns to host-clock deadlines. */
  readonly hostNow = (): number => this.session.hostNow()

  /** A take's file, if this player has it: their own, or one fetched from the host. */
  readonly getTake = (sha256: string): Uint8Array | undefined =>
    this.ownTakes.get(sha256) ?? this.takeFetcher?.get(sha256) ?? this.lastGame?.takes.get(sha256)

  /**
   * Whether this player has given up fetching a take after several tries,
   * so its line will be silent here. Re-joining tries again.
   */
  readonly isTakeLost = (sha256: string): boolean => this.getTake(sha256) === undefined && (this.takeFetcher?.isLost(sha256) ?? false)

  /** Tries the scene downloads that failed again. */
  retrySceneDownload(): void {
    this.sceneAttempt += 1
    this.syncScenes()
  }

  /**
   * Sends a new take of one of this player's lines, replacing any earlier
   * one: `prepare` encodes it, then it's hashed, kept for the host to
   * fetch, and offered (and offered again if the host doesn't confirm it).
   * If encoding and hashing take longer than PREPARE_TIMEOUT_MS the take is
   * marked failed, and whatever they come back with later is ignored.
   */
  async sendTake(clipId: string, prepare: () => Promise<PreparedTake>): Promise<void> {
    const uploader = this.uploader
    this.preparers.set(clipId, prepare)
    const ticket = uploader.begin(clipId)
    try {
      const take = await prepare()
      const sha256 = await this.hashFile(take.file)
      uploader.send(ticket, { ...take, clipId, sha256 })
    } catch (e) {
      uploader.fail(clipId, ticket, e instanceof Error ? e.message : String(e))
    }
  }

  /** Offers a take that failed to send again, getting it ready again first if it never got that far. */
  retryTake(clipId: string): void {
    if (this.closed || this.uploader.retry(clipId)) return
    const prepare = this.preparers.get(clipId)
    if (prepare && this.uploadStatus(clipId)?.state === "failed") void this.sendTake(clipId, prepare)
  }

  /** Where one of this player's lines is at: encoding, sending, sent or failed. Null if there's no take. */
  uploadStatus(clipId: string): UploadStatus | null {
    return this.uploader.statusOf(clipId, this.view.state?.dubs ?? {}, this.ownId)
  }

  /**
   * Leaving on purpose: the host removes us for good and stops waiting for
   * us, unlike a dropped connection, which leaves us in the game to re-join.
   */
  leave(): void {
    if (this.closed) return
    this.session.submit({ type: "LEAVE_ROOM" })
    this.shutDown()
    this.schedule(() => this.transport.close(), LEAVE_GRACE_MS)
  }

  /** Hangs up without telling the host anything, and drops this player's takes. */
  close(): void {
    if (this.closed) return
    this.shutDown()
    this.transport.close()
  }

  private shutDown(): void {
    this.closed = true
    for (const job of this.sceneJobs.values()) {
      job.current = false
      job.canceller.abort()
    }
    this.takeFetcher?.close()
    this.uploader.close()
    this.preparers.clear()
    this.ownTakes.clear()
    this.lastGame = null
    this.gameState = null
  }

  private joined(outcome: JoinOutcome): void {
    if (outcome.type === "JOINED") this.ownId = outcome.playerId
    this.joinWaiter?.(outcome)
    this.joinWaiter = null
    this.update()
  }

  private useFileLink(link: FileLink): void {
    // The host fetches this player's takes over the same link.
    link.serve((sha256) => this.ownTakes.get(sha256) ?? this.serveFiles?.(sha256))
    this.takeFetcher?.close()
    this.fileLink = link
    this.sceneFetcher = new SceneFetcher(this.cache)
    this.takeFetcher = new TakeFetcher({
      fetchFile: (sha256, maxBytes) => link.request(sha256, { maxBytes }),
      local: (sha256) => this.ownTakes.get(sha256),
      onChange: () => this.emit(),
      schedule: this.schedule,
    })
    this.update()
  }

  private newUploader(): TakeUploader<TakeUpload> {
    const roundIndex = this.roundIndex
    const uploader: TakeUploader<TakeUpload> = new TakeUploader<TakeUpload>({
      submit: (take) => {
        // From a round that has since ended.
        if (uploader !== this.uploader || this.closed) return
        this.ownTakes.put(`${roundIndex}:${take.clipId}`, take.sha256, take.file)
        this.session.submit(takeIntent(take))
      },
      onChange: () => this.emit(),
      schedule: this.schedule,
    })
    return uploader
  }

  /** Brings everything in line with the latest state. */
  private update(): void {
    if (this.closed) return
    const state = this.ownId !== null ? this.session.getState() : null
    if (state) {
      const round = state.phase === "lobby" ? "lobby" : state.watch ? `${state.roundIndex}@${state.watch.startsAt}` : this.round
      if (round !== this.round) {
        // Kept before this game's takes are dropped below; dropped when the next game starts.
        if (round === "lobby") this.keepLastGame()
        else if (this.round === "lobby") this.lastGame = null
        this.round = round
        this.roundIndex = state.roundIndex
        // The game's takes are kept until it's over.
        if (round === "lobby" || state.roundIndex === 0) this.ownTakes.clear()
        this.uploader.close()
        this.preparers = new Map()
        this.uploader = this.newUploader()
      }
      this.gameState = state.phase === "lobby" ? null : state
      this.uploader.sync(state.dubs)
      // Everyone's takes, as the host gets them. Back in the lobby there are none, which drops the game's.
      this.takeFetcher?.sync(allDubs(state))
    }
    this.syncScenes()
    this.emit()
  }

  /** Keeps the game that just ended, with copies of its takes, as this player had them. */
  private keepLastGame(): void {
    const game = this.gameState
    if (!game) return
    const dubs = keptDubsOf(game, (sceneHash) => this.loaded.get(sceneHash))
    const takes = new Map<string, Uint8Array>()
    for (const dub of dubs) {
      for (const { sha256 } of Object.values(dub.dubs)) {
        const bytes = this.getTake(sha256)
        if (bytes) takes.set(sha256, bytes)
      }
    }
    this.lastGame = { dubs, takes }
  }

  /** Fetches every chosen scene once we've joined (the host serves files only to players). */
  private syncScenes(): void {
    if (this.closed) return
    const state = this.ownId !== null ? this.session.getState() : null
    const chosen = new Map(state?.settings.scenes.map((s) => [s.sceneHash, s]) ?? [])
    const fetcher = this.sceneFetcher
    const link = this.fileLink
    // A removed scene's download stops (except files a chosen scene also needs), and it stops reporting.
    for (const [sceneHash, job] of this.sceneJobs) {
      if (chosen.has(sceneHash) && job.fetcher === fetcher) continue
      job.current = false
      job.canceller.abort()
      this.sceneJobs.delete(sceneHash)
    }
    if (!fetcher || !link) return
    for (const [sceneHash, scene] of chosen) {
      const job = this.sceneJobs.get(sceneHash)
      if (job && !(job.failed && job.attempt !== this.sceneAttempt)) continue
      if (job) {
        job.current = false
        job.canceller.abort()
      }
      this.fetchScene(sceneHash, fetcher, this.sourceFor(scene, link))
    }
  }

  /**
   * Starter scenes from the starter scenes host first, then the host if
   * that fails. The host's own scenes only from the host, so their hashes
   * never reach our servers. Either way, this player's own library first.
   */
  private sourceFor(scene: Pick<SelectedScene, "origin">, link: FileLink): FileSource {
    const remote = scene.origin === "starter" && this.starterSource ? fallbackSource(this.starterSource, link) : link
    return this.localSource ? fallbackSource(this.localSource, remote) : remote
  }

  private fetchScene(sceneHash: string, fetcher: SceneFetcher, source: FileSource): void {
    const job: SceneJob = { fetcher, attempt: this.sceneAttempt, current: true, failed: false, canceller: new Canceller() }
    this.sceneJobs.set(sceneHash, job)
    const report = (status: SceneStatus) => {
      if (job.current) this.session.submit({ type: "REPORT_SCENE_STATUS", sceneHash, status })
    }
    let lastReportAt = -Infinity
    let settled = false
    fetcher
      .fetch(sceneHash, source, {
        signal: job.canceller.signal,
        onManifest: (manifest) => {
          if (!job.current) return
          this.manifests.set(sceneHash, manifest)
          this.emit()
        },
        onThumbnail: (bytes) => {
          if (!job.current) return
          this.thumbnails.set(sceneHash, bytes)
          this.emit()
        },
        onProgress: ({ received, total }) => {
          const now = this.now()
          // Files still arriving after another failed mustn't hide the failure.
          if (settled || now - lastReportAt < PROGRESS_REPORT_MS) return
          lastReportAt = now
          report({ state: "downloading", percent: total ? (100 * received) / total : 100 })
        },
      })
      .then(
        (pkg) => {
          settled = true
          if (!job.current) return
          this.loaded.set(sceneHash, pkg)
          report({ state: "ready" })
          this.emit()
        },
        // The host shows everyone it failed, and the player can try again.
        () => {
          settled = true
          job.failed = true
          report({ state: "failed" })
        },
      )
  }

  private emit(): void {
    if (this.closed) return
    const state = this.ownId !== null ? this.session.getState() : null
    const scenes = new Map<string, ScenePackage>()
    const thumbnails = new Map<string, Uint8Array>()
    const manifests = new Map<string, SceneManifest>()
    for (const { sceneHash } of state?.settings.scenes ?? []) {
      const pkg = this.loaded.get(sceneHash)
      if (pkg) scenes.set(sceneHash, pkg)
      const thumbnail = (pkg && thumbnailOf(pkg)) ?? this.thumbnails.get(sceneHash)
      if (thumbnail) thumbnails.set(sceneHash, thumbnail)
      const manifest = pkg?.manifest ?? this.manifests.get(sceneHash)
      if (manifest) manifests.set(sceneHash, manifest)
    }
    const current = state && currentScene(state)
    const inGame = state !== null && state.phase !== "lobby"
    this.view = {
      ownId: this.ownId,
      state,
      scenes,
      scene: (current && scenes.get(current.sceneHash)) ?? null,
      thumbnails,
      manifests,
      roomClosed: this.session.isRoomClosed(),
      dubs: inGame ? keptDubsOf(state, (sceneHash) => this.loaded.get(sceneHash)) : (this.lastGame?.dubs ?? []),
    }
    for (const listener of this.listeners) listener()
  }
}
