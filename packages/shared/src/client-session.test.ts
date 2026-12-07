import { beforeEach, describe, expect, it } from "vitest"
import { DEFAULT_AVATAR } from "./avatar.js"
import { ClientSession } from "./client-session.js"
import { createInitialState } from "./game-state.js"
import { HostSession } from "./host-session.js"
import type { ChatMessage } from "./game-state.js"
import type { ActionMessage } from "./messages.js"
import { FakeClientTransport } from "./testing/fake-client-transport.js"
import { FakeHostTransport } from "./testing/fake-host-transport.js"

function chatMessage(seq: number): ChatMessage {
  return { id: seq, senderId: "host", senderName: "Hosty", text: `#${seq}`, sentAt: 0 }
}

function chatAction(seq: number): ActionMessage {
  return { type: "ACTION", seq, hostTime: 0, action: { type: "SEND_CHAT", message: chatMessage(seq) } }
}

describe("ClientSession", () => {
  let transport: FakeClientTransport
  let session: ClientSession

  beforeEach(() => {
    transport = new FakeClientTransport()
    session = new ClientSession(transport, () => 5000)
    transport.simulateIncomingMessage({ type: "STATE", state: createInitialState(), seq: 0, hostTime: 0 })
  })

  const chatTexts = () => session.getState()?.chat.map((m) => m.text)

  it("applies actions in order", () => {
    transport.simulateIncomingMessage(chatAction(1))
    transport.simulateIncomingMessage(chatAction(2))
    expect(chatTexts()).toEqual(["#1", "#2"])
  })

  it("ignores an action it already has", () => {
    transport.simulateIncomingMessage(chatAction(1))
    transport.simulateIncomingMessage(chatAction(1))
    expect(chatTexts()).toEqual(["#1"])
  })

  it("asks for a resync once when an action is skipped, and recovers from the snapshot", () => {
    transport.simulateIncomingMessage(chatAction(2))
    transport.simulateIncomingMessage(chatAction(3))
    expect(transport.sentLog).toEqual([{ type: "RESYNC_REQUEST" }])
    expect(chatTexts()).toEqual([])

    const snapshot = { ...createInitialState(), chat: [1, 2, 3].map(chatMessage) }
    transport.simulateIncomingMessage({ type: "STATE", state: snapshot, seq: 3, hostTime: 0 })
    transport.simulateIncomingMessage(chatAction(4))
    expect(chatTexts()).toEqual(["#1", "#2", "#3", "#4"])
  })

  it("tracks the host's clock from the latest message", () => {
    // Our clock says 5000; the host's said 8000 when it sent this.
    transport.simulateIncomingMessage({ ...chatAction(1), hostTime: 8000 })
    expect(session.hostNow()).toBe(8000)
  })
})

describe("HostSession and ClientSession together", () => {
  it("a client's copy of the state ends up identical to the host's", () => {
    const hostTransport = new FakeHostTransport()
    const host = new HostSession(hostTransport, "host", { now: () => 1000 })
    const clientTransport = new FakeClientTransport()
    const client = new ClientSession(clientTransport)

    // Wire the fakes together: deliver everything each side sends.
    const flush = () => {
      for (const { peerId, message } of hostTransport.sentLog.splice(0)) {
        if (peerId === "peer-1") clientTransport.simulateIncomingMessage(message)
      }
      for (const message of clientTransport.sentLog.splice(0)) {
        hostTransport.simulateIncomingMessage("peer-1", message)
      }
    }

    hostTransport.simulateConnect("host")
    hostTransport.simulateIncomingMessage("host", { type: "INTENT", intent: { type: "JOIN_LOBBY", name: "Hosty", avatar: DEFAULT_AVATAR, playerId: "hosty", key: "hk", keyHash: "hh" } })
    hostTransport.simulateConnect("peer-1")
    client.submit({ type: "JOIN_LOBBY", name: "Sam", avatar: DEFAULT_AVATAR, playerId: "sam", key: "k", keyHash: "h" })
    flush()
    hostTransport.simulateIncomingMessage("host", { type: "INTENT", intent: { type: "SEND_CHAT", text: "welcome" } })
    client.submit({ type: "SEND_CHAT", text: "thanks" })
    flush()
    flush()

    expect(client.getState()).toEqual(host.getState())
    expect(host.getState().players.map((p) => p.name)).toEqual(["Hosty", "Sam"])
    expect(host.getState().chat.map((m) => m.text)).toEqual(["welcome", "thanks"])
  })
})
