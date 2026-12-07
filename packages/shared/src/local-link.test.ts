import { describe, expect, it } from "vitest"
import type { FileLink } from "./file-transfer.js"
import type { PeerMessage } from "./messages.js"
import { LOCAL_PEER_ID, LocalPeerTransport } from "./local-link.js"
import { FakeHostTransport } from "./testing/fake-host-transport.js"

const chat = (text: string): PeerMessage => ({ type: "INTENT", intent: { type: "SEND_CHAT", text } })
const tick = () => new Promise<void>((resolve) => void Promise.resolve().then(resolve))

function setup() {
  const remote = new FakeHostTransport()
  const link = new LocalPeerTransport(remote)
  const events: string[] = []
  const toHost: [string, PeerMessage][] = []
  const toClient: PeerMessage[] = []
  const hostLinks: [string, FileLink][] = []
  link.onPeerConnected((id) => events.push(`connected ${id}`))
  link.onPeerDisconnected((id) => events.push(`disconnected ${id}`))
  link.onMessage((id, message) => toHost.push([id, message]))
  link.onFileLink((id, files) => hostLinks.push([id, files]))
  link.client.onMessage((message) => toClient.push(message))
  let clientLink: FileLink | null = null
  link.client.onFileLink((files) => (clientLink = files))
  return { remote, link, events, toHost, toClient, hostLinks, clientLink: () => clientLink }
}

describe("LocalPeerTransport", () => {
  it("adds the local player as a peer alongside the remote ones", () => {
    const { remote, link, events } = setup()
    remote.simulateConnect("far")
    link.connect()
    expect(events).toEqual(["connected far", `connected ${LOCAL_PEER_ID}`])
    expect(link.listPeers()).toEqual([LOCAL_PEER_ID, "far"])
  })

  it("hands messages over both ways a microtask later, in order", async () => {
    const { link, toHost, toClient } = setup()
    link.connect()
    link.client.send(chat("a"))
    link.client.send(chat("b"))
    link.sendTo(LOCAL_PEER_ID, chat("c"))
    expect(toHost).toEqual([])
    await tick()
    expect(toHost).toEqual([
      [LOCAL_PEER_ID, chat("a")],
      [LOCAL_PEER_ID, chat("b")],
    ])
    expect(toClient).toEqual([chat("c")])
  })

  it("broadcasts to the local player and every remote one", async () => {
    const { remote, link, toClient } = setup()
    remote.simulateConnect("far")
    link.connect()
    link.broadcast(chat("all"))
    await tick()
    expect(toClient).toEqual([chat("all")])
    expect(remote.sentLog).toEqual([{ peerId: "far", message: chat("all") }])
  })

  it("passes files across by reference, either way, within the size cap", async () => {
    const { link, hostLinks, clientLink } = setup()
    link.connect()
    const [[id, hostEnd]] = hostLinks
    expect(id).toBe(LOCAL_PEER_ID)
    const take = new Uint8Array(10)
    const scene = new Uint8Array(20)
    clientLink()!.serve((sha256) => (sha256 === "take" ? take : undefined))
    hostEnd.serve((sha256) => (sha256 === "scene" ? scene : undefined))
    expect(await hostEnd.request("take", { maxBytes: 10 })).toBe(take)
    expect(await clientLink()!.request("scene", { maxBytes: 100 })).toBe(scene)
    await expect(hostEnd.request("take", { maxBytes: 9 })).rejects.toThrow()
    await expect(hostEnd.request("nope", { maxBytes: 100 })).rejects.toThrow()
  })

  it("disconnects the local player when either end hangs up, closing their file link", async () => {
    const { link, events, toHost, hostLinks } = setup()
    link.connect()
    let closed = false
    hostLinks[0][1].onClose(() => (closed = true))
    link.client.send(chat("late"))
    link.client.close()
    await tick()
    expect(events.at(-1)).toBe(`disconnected ${LOCAL_PEER_ID}`)
    expect(closed).toBe(true)
    expect(toHost).toEqual([])
    expect(link.listPeers()).toEqual([])
  })
})
