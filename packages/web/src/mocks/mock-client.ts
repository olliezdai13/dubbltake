/**
 * A GameClient with no network: it shows a fixed view, its clock is
 * whatever the mock says (frozen, usually), and intents only go to the
 * console. A real subclass rather than a lookalike, so the screens get
 * exactly the type they expect, and a change to GameClient's surface shows
 * up here at typecheck.
 */

import {
  GameClient,
  type ClientTransport,
  type ClientView,
  type Intent,
  type PreparedTake,
  type UploadStatus,
} from "@dubbltake/shared"

/** Goes nowhere. GameClient only talks to the network through this. */
const NO_TRANSPORT: ClientTransport = {
  onMessage: () => {},
  onFileLink: () => {},
  send: () => {},
  close: () => {},
}

export interface MockClientOptions {
  view: ClientView
  clock: () => number
  /** The bytes of every take this player has. */
  takeBytes: Uint8Array
  lostTakes?: readonly string[]
  uploads?: Readonly<Record<string, UploadStatus>>
}

export class MockClient extends GameClient {
  private mockView: ClientView
  private readonly mockListeners = new Set<() => void>()
  private readonly mockOptions: MockClientOptions
  private readonly mockLost: ReadonlySet<string>

  constructor(options: MockClientOptions) {
    super(NO_TRANSPORT)
    this.mockOptions = options
    this.mockView = options.view
    this.mockLost = new Set(options.lostTakes ?? [])
  }

  /** Shows a new view, as if the host had sent a new state. */
  setView(view: ClientView): void {
    this.mockView = view
    for (const listener of this.mockListeners) listener()
  }

  override getView(): ClientView {
    return this.mockView
  }

  override subscribe(listener: () => void): () => void {
    this.mockListeners.add(listener)
    return () => this.mockListeners.delete(listener)
  }

  override submit(intent: Intent): void {
    console.info("[mock] intent (ignored):", intent)
  }

  override readonly hostNow = (): number => this.mockOptions.clock()

  override readonly getTake = (sha256: string): Uint8Array | undefined => (this.mockLost.has(sha256) ? undefined : this.mockOptions.takeBytes)

  override readonly isTakeLost = (sha256: string): boolean => this.mockLost.has(sha256)

  override uploadStatus(clipId: string): UploadStatus | null {
    const given = this.mockOptions.uploads?.[clipId]
    if (given) return given
    const { state, ownId } = this.mockView
    return state && ownId && state.dubs[clipId]?.playerId === ownId ? { state: "sent", earlier: false } : null
  }

  override async sendTake(clipId: string, prepare: () => Promise<PreparedTake>): Promise<void> {
    const take = await prepare()
    console.info("[mock] take recorded (not sent):", clipId, `${take.file.byteLength} bytes`)
  }

  override retryTake(clipId: string): void {
    console.info("[mock] retry take (ignored):", clipId)
  }

  override retrySceneDownload(): void {
    console.info("[mock] retry scene download (ignored)")
  }

  override leave(): void {}

  override close(): void {}
}
