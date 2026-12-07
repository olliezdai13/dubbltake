/**
 * Running the reveal on one player's machine: gets the takes ready as they
 * arrive, and plays along the shared playback the host set. Takes stream in
 * while dubbing, so they're normally all here by the end of the lead-in; one
 * that's late joins in from wherever the scene is, and one given up on plays
 * silent. What plays comes from revealMix; the audio itself is up to a
 * RevealEngine, which the front end provides (in the browser, Web Audio). No UI
 * and no browser APIs here, so any front end can drive it.
 */

import type { Intent } from "./actions.js"
import { playbackPosition, type GameState, type SharedPlayback } from "./game-state.js"
import { revealMix, type RevealMix } from "./reveal.js"
import type { SceneClip } from "./scene.js"

export type RevealOutcome = "ended" | "stopped" | "blocked"

/** Plays a reveal. `L` is whatever the engine plays: in the browser, decoded audio layers. */
export interface RevealEngine<L> {
  /** Gets a mix ready to play, leaving out takes this player doesn't have (yet), which `missing` counts. */
  prepare(mix: RevealMix, getTake: (sha256: string) => Uint8Array | undefined): Promise<{ layers: L; missing: number }>
  /**
   * Plays along a shared playback on the host's clock, from wherever it is
   * now. Resolves "blocked" if it can't start until the player clicks.
   */
  play(layers: L, playback: SharedPlayback, hostNow: () => number): Promise<RevealOutcome>
  stop(): void
  /** Called from a click, so the engine is allowed to start. */
  unlock(): void
}

/** What a reveal needs of a GameClient. */
export interface RevealClient {
  getView(): { state: GameState | null; ownId: string | null }
  subscribe(listener: () => void): () => void
  submit(intent: Intent): void
  getTake(sha256: string): Uint8Array | undefined
  /** Whether this player has given up fetching a take, so its line will be silent. */
  isTakeLost(sha256: string): boolean
  hostNow(): number
}

export type RevealView =
  /** Not in the reveal. */
  | { stage: "idle" }
  /** The lead-in: the takes this player has so far, and any given up on, which won't arrive. */
  | { stage: "drumroll"; secondsToStart: number; have: number; lost: number; total: number }
  | { stage: "playing" }
  | { stage: "over" }

interface Prepared<L> {
  layers: L
  missing: number
  /** Which takes were here when it was got ready, as in `preparedFrom`. */
  takes: string
}

export class RevealCoordinator<L> {
  private readonly client: RevealClient
  private readonly clips: readonly SceneClip[]
  private readonly durationMs: number
  private readonly createEngine: () => RevealEngine<L>
  private engine: RevealEngine<L> | null = null
  private readonly listeners = new Set<() => void>()
  private unsubscribe: (() => void) | null = null

  private mixFor: { cast: GameState["cast"]; dubs: GameState["dubs"] } | null = null
  private mix: RevealMix | null = null
  /** Bumped per prepare, so only the latest one counts. */
  private prepareRun = 0
  private prepared: Prepared<L> | null = null
  /** What was last got ready, to tell when the takes have changed. */
  private preparedFrom: { mix: RevealMix; takes: string } | null = null
  /** What's playing, so it's only started again when something changes. */
  private playing: { playback: SharedPlayback; prepared: Prepared<L>; attempt: number } | null = null
  private attempt = 0
  private blocked = false
  private version = 0

  /**
   * @param durationMs the scene's length, for where the original voice plays.
   * @param createEngine called the first time the reveal needs it.
   */
  constructor(client: RevealClient, clips: readonly SceneClip[], durationMs: number, createEngine: () => RevealEngine<L>) {
    this.client = client
    this.clips = clips
    this.durationMs = durationMs
    this.createEngine = createEngine
  }

  /** Starts following the client. Returns a function that stops it, and any audio. Can be started again. */
  start(): () => void {
    this.unsubscribe?.()
    this.unsubscribe = this.client.subscribe(() => this.update())
    this.update()
    return () => {
      this.unsubscribe?.()
      this.unsubscribe = null
      this.playing = null
      this.engine?.stop()
    }
  }

  /** Called whenever what `view()` or `blocked` would say may have changed, apart from time passing. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Changes whenever a listener is called. */
  getVersion(): number {
    return this.version
  }

  /** Where the reveal is at, right now on the host's clock. */
  view(): RevealView {
    const state = this.client.getView().state
    const playback = state?.phase === "reveal" ? (state.reveal?.playback ?? null) : null
    if (!state || !playback) return { stage: "idle" }
    const position = playbackPosition(playback, this.client.hostNow())
    if (position.stage === "before") {
      const takes = this.mix?.takes ?? []
      const have = takes.filter((t) => this.client.getTake(t.sha256) !== undefined).length
      return { stage: "drumroll", secondsToStart: position.secondsToStart, have, lost: this.lostLines().length, total: takes.length }
    }
    return { stage: position.stage }
  }

  /**
   * Lines with a take this player gave up fetching, by clip id in scene
   * order: they play silent here. Empty outside the reveal.
   */
  lostLines(): string[] {
    const state = this.client.getView().state
    if (state?.phase !== "reveal" || !this.mix) return []
    return this.mix.takes
      .filter((t) => this.client.getTake(t.sha256) === undefined && this.client.isTakeLost(t.sha256))
      .map((t) => t.clipId)
  }

  /** Whether the engine is waiting for a click before it can play. */
  isBlocked(): boolean {
    return this.blocked && this.view().stage !== "over"
  }

  /** From a click, so the audio can start. */
  resume(): void {
    this.engine?.unlock()
    this.blocked = false
    this.attempt += 1
    this.update()
  }

  private getEngine(): RevealEngine<L> {
    this.engine ??= this.createEngine()
    return this.engine
  }

  private update(): void {
    const { state } = this.client.getView()
    const revealing = state?.phase === "reveal" && state.reveal !== null
    if (!state || !revealing) {
      // Back in the lobby, or not there yet: the next reveal starts afresh.
      this.prepared = null
      this.preparedFrom = null
      this.prepareRun += 1
      this.blocked = false
      this.stopPlaying()
      return this.changed()
    }
    const mix = this.mixOf(state)

    // Get the audio ready as takes arrive. Not before the reveal, so it doesn't compete with recording.
    const takes = mix.takes.map((t) => (this.client.getTake(t.sha256) ? t.sha256 : "")).join()
    if (this.preparedFrom?.mix !== mix || this.preparedFrom.takes !== takes) {
      this.preparedFrom = { mix, takes }
      const run = ++this.prepareRun
      void this.getEngine()
        .prepare(mix, (sha256) => this.client.getTake(sha256))
        .then((prepared) => {
          if (run !== this.prepareRun || !this.unsubscribe) return
          this.prepared = { ...prepared, takes }
          this.update()
        })
    }

    // Play along once it's ready. Takes that arrive late restart it from the same point, with them in.
    const playback = state.reveal!.playback
    if (!this.prepared) this.stopPlaying()
    else if (
      this.playing?.playback !== playback ||
      this.playing.prepared !== this.prepared ||
      this.playing.attempt !== this.attempt
    ) {
      this.stopPlaying()
      const playing = { playback, prepared: this.prepared, attempt: this.attempt }
      this.playing = playing
      void this.getEngine()
        .play(this.prepared.layers, playback, () => this.client.hostNow())
        .then((outcome) => {
          if (this.playing === playing && outcome === "blocked") {
            this.blocked = true
            this.changed()
          }
        })
    }
    this.changed()
  }

  /** The mix, worked out again only when the cast or the takes change. */
  private mixOf(state: GameState): RevealMix {
    if (!this.mix || this.mixFor?.cast !== state.cast || this.mixFor.dubs !== state.dubs) {
      this.mixFor = { cast: state.cast, dubs: state.dubs }
      this.mix = revealMix(this.clips, this.durationMs, state.cast, state.dubs)
    }
    return this.mix
  }

  private stopPlaying(): void {
    if (!this.playing) return
    this.playing = null
    this.engine?.stop()
  }

  private changed(): void {
    this.version += 1
    for (const listener of this.listeners) listener()
  }
}
