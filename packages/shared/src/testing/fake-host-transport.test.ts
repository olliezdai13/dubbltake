import { beforeEach, describe, expect, it } from "vitest"
import { createInitialState } from "../game-state.js"
import type { PeerMessage, StateMessage } from "../messages.js"
import { FakeHostTransport } from "./fake-host-transport.js"

function stateMessage(phase: StateMessage["state"]["phase"]): StateMessage {
  return { type: "STATE", state: { ...createInitialState(), phase }, seq: 0, hostTime: 0 }
}

describe("FakeHostTransport", () => {
  let transport: FakeHostTransport

  beforeEach(() => {
    transport = new FakeHostTransport()
  })

  it("tracks a peer after it connects", () => {
    transport.simulateConnect("peer-1")
    expect(transport.listPeers()).toEqual(["peer-1"])
  })

  it("notifies the onPeerConnected handler when a peer connects", () => {
    const connected: string[] = []
    transport.onPeerConnected((id) => connected.push(id))
    transport.simulateConnect("peer-1")
    expect(connected).toEqual(["peer-1"])
  })

  it("tracks multiple simultaneous peers independently", () => {
    transport.simulateConnect("peer-1")
    transport.simulateConnect("peer-2")
    transport.simulateConnect("peer-3")
    expect(transport.listPeers().sort()).toEqual(["peer-1", "peer-2", "peer-3"])
  })

  it("broadcast reaches every currently connected peer", () => {
    transport.simulateConnect("peer-1")
    transport.simulateConnect("peer-2")
    const message = stateMessage("lobby")
    transport.broadcast(message)
    expect(transport.sentLog).toEqual([
      { peerId: "peer-1", message },
      { peerId: "peer-2", message },
    ])
  })

  it("sendTo reaches only the targeted peer, not others", () => {
    transport.simulateConnect("peer-1")
    transport.simulateConnect("peer-2")
    const message = stateMessage("lobby")
    transport.sendTo("peer-2", message)
    expect(transport.sentLog).toEqual([{ peerId: "peer-2", message }])
  })

  it("removes a disconnected peer from the tracked set", () => {
    transport.simulateConnect("peer-1")
    transport.simulateConnect("peer-2")
    transport.simulateDisconnect("peer-1")
    expect(transport.listPeers()).toEqual(["peer-2"])
  })

  it("notifies the onPeerDisconnected handler exactly once per disconnect", () => {
    const disconnected: string[] = []
    transport.onPeerDisconnected((id) => disconnected.push(id))
    transport.simulateConnect("peer-1")
    transport.simulateDisconnect("peer-1")
    expect(disconnected).toEqual(["peer-1"])
  })

  it("a subsequent broadcast no longer reaches a disconnected peer", () => {
    transport.simulateConnect("peer-1")
    transport.simulateConnect("peer-2")
    transport.simulateDisconnect("peer-1")
    const message = stateMessage("lobby")
    transport.broadcast(message)
    expect(transport.sentLog).toEqual([{ peerId: "peer-2", message }])
  })

  it("sendTo to a peer that already disconnected is silently ignored", () => {
    transport.simulateConnect("peer-1")
    transport.simulateDisconnect("peer-1")
    transport.sendTo("peer-1", stateMessage("lobby"))
    expect(transport.sentLog).toEqual([])
  })

  it("delivers an incoming message to onMessage tagged with the sender's peer id", () => {
    const received: Array<{ peerId: string; message: PeerMessage }> = []
    transport.onMessage((peerId, message) => received.push({ peerId, message }))
    transport.simulateConnect("peer-1")
    const intent: PeerMessage = { type: "INTENT", intent: { type: "START_GAME" } }
    transport.simulateIncomingMessage("peer-1", intent)
    expect(received).toEqual([{ peerId: "peer-1", message: intent }])
  })

  it("close() disconnects every tracked peer", () => {
    const disconnected: string[] = []
    transport.onPeerDisconnected((id) => disconnected.push(id))
    transport.simulateConnect("peer-1")
    transport.simulateConnect("peer-2")
    transport.close()
    expect(transport.listPeers()).toEqual([])
    expect(disconnected.sort()).toEqual(["peer-1", "peer-2"])
  })
})
