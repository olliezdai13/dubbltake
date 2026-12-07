import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_AVATAR, type PeerMessage } from "@dubbltake/shared"
import { JOIN_TIMEOUT_MS, type JoinProgress } from "./join-watch"
import type { ClientStatus } from "./peerjs-client-transport"

/** Stands in for PeerJsClientTransport, so a test plays PeerJS's part. */
class FakePeerTransport {
  static all: FakePeerTransport[] = []
  readonly sent: PeerMessage[] = []
  closed = false
  private messageHandler: ((message: PeerMessage) => void) | null = null
  readonly roomCode: string
  readonly onStatus: (status: ClientStatus) => void
  readonly onConnected: (ownId: string) => void
  readonly progress: JoinProgress

  constructor(
    roomCode: string,
    onStatus: (status: ClientStatus) => void,
    onConnected: (ownId: string) => void,
    progress: JoinProgress,
  ) {
    this.roomCode = roomCode
    this.onStatus = onStatus
    this.onConnected = onConnected
    this.progress = progress
    FakePeerTransport.all.push(this)
  }

  onMessage(handler: (message: PeerMessage) => void): void {
    this.messageHandler = handler
  }
  onFileLink(): void {}
  send(message: PeerMessage): void {
    this.sent.push(message)
  }
  close(): void {
    this.closed = true
  }

  /** The broker opens, the host answers and the channel opens. */
  connect(): void {
    this.progress.brokerOpened()
    this.progress.hostAnswered()
    this.progress.channelOpened()
    this.onConnected("me")
    this.onStatus("connected")
  }
  receive(message: PeerMessage): void {
    this.messageHandler?.(message)
  }
}

vi.mock("./peerjs-client-transport", () => ({ PeerJsClientTransport: FakePeerTransport }))
vi.mock("./hosted-room", () => ({ HostedRoom: class {} }))
vi.mock("../library/open-library", async () => {
  const { MemoryLibraryStorage, SceneLibrary } = await import("@dubbltake/shared")
  return { openLibrary: () => SceneLibrary.open(new MemoryLibraryStorage()), sceneQuality: async () => null }
})
vi.mock("./player-identity", () => ({
  claimIdentity: async () => ({ identity: { playerId: "p1", key: "k", keyHash: "h" }, release: () => {} }),
  rememberIdentity: () => {},
  forgetIdentity: () => {},
  newIdentity: async () => ({ playerId: "p1", key: "k", keyHash: "h" }),
}))

const { GameController } = await import("./game-controller")

/** The transport of the latest join, once the controller has got an identity for it. */
async function latestTransport(): Promise<FakePeerTransport> {
  await vi.advanceTimersByTimeAsync(0)
  const transport = FakePeerTransport.all.at(-1)
  if (!transport) throw new Error("no transport")
  return transport
}

describe("GameController joining", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    FakePeerTransport.all = []
  })
  afterEach(() => vi.useRealTimers())

  it("ends a join that PeerJS never answers, and lets the player try again", async () => {
    const controller = new GameController()
    controller.join("abcde", "Ann", DEFAULT_AVATAR)
    const transport = await latestTransport()
    transport.progress.brokerOpened()
    expect(controller.getView().connection).toBe("connecting")

    await vi.advanceTimersByTimeAsync(JOIN_TIMEOUT_MS)
    expect(controller.getView()).toMatchObject({ client: null, connection: null })
    expect(controller.getView().error).toMatch(/isn't answering/)
    expect(transport.closed).toBe(true)

    controller.join("abcde", "Ann", DEFAULT_AVATAR)
    expect(controller.getView()).toMatchObject({ connection: "connecting", error: null })
    expect((await latestTransport()).roomCode).toBe("ABCDE")
  })

  it("says when there's no room with that code", async () => {
    const controller = new GameController()
    controller.join("ZZZZZ", "Ann", DEFAULT_AVATAR)
    const transport = await latestTransport()
    transport.progress.brokerOpened()
    transport.progress.peerError("peer-unavailable")
    transport.onStatus("error")
    expect(controller.getView().connection).toBeNull()
    expect(controller.getView().error).toMatch(/no room with that code/)
  })

  it("says when it can't reach the broker", async () => {
    const controller = new GameController()
    controller.join("ABCDE", "Ann", DEFAULT_AVATAR)
    await latestTransport()
    await vi.advanceTimersByTimeAsync(JOIN_TIMEOUT_MS)
    expect(controller.getView().error).toMatch(/connection server/)
  })

  it("stays joining until the host accepts, then stops the clock", async () => {
    const controller = new GameController()
    controller.join("ABCDE", "Ann", DEFAULT_AVATAR)
    const transport = await latestTransport()
    transport.connect()
    expect(controller.getView().connection).toBe("connecting")
    expect(transport.sent.map((m) => m.type === "INTENT" && m.intent.type)).toContain("JOIN_LOBBY")

    transport.receive({ type: "JOINED", playerId: "p1" })
    await vi.advanceTimersByTimeAsync(0)
    expect(controller.getView()).toMatchObject({ connection: "connected", error: null })

    await vi.advanceTimersByTimeAsync(JOIN_TIMEOUT_MS * 2)
    expect(controller.getView()).toMatchObject({ connection: "connected", error: null })
    // A drop after joining is still shown as a drop.
    transport.onStatus("disconnected")
    expect(controller.getView().connection).toBe("disconnected")
    controller.reset()
  })

  it("ignores a stale join's deadline after a new join starts", async () => {
    const controller = new GameController()
    controller.join("AAAAA", "Ann", DEFAULT_AVATAR)
    await latestTransport()
    await vi.advanceTimersByTimeAsync(JOIN_TIMEOUT_MS / 2)
    controller.join("BBBBB", "Ann", DEFAULT_AVATAR)
    const second = await latestTransport()
    second.progress.brokerOpened()
    await vi.advanceTimersByTimeAsync(JOIN_TIMEOUT_MS / 2 + 1)
    expect(controller.getView()).toMatchObject({ connection: "connecting", error: null })
    controller.reset()
  })
})
