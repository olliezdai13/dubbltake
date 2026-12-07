/**
 * Splits a side channel off a transport: messages `wanted` picks go to
 * `onTapped`, and everything else carries on to whoever registers with the
 * transport this returns, as if nothing were there. So the scene library's
 * messages (library-share.ts) share the game channel without the game's
 * sessions ever seeing them, and nothing else about the transports changes.
 */

import type { ClientTransport } from "./client-transport.js"
import type { FileLink } from "./file-transfer.js"
import type { HostTransport, PeerId } from "./host-transport.js"
import type { PeerMessage } from "./messages.js"

export function tapHostTransport(
  inner: HostTransport,
  wanted: (message: unknown) => boolean,
  onTapped: (peerId: PeerId, message: unknown) => void,
): HostTransport {
  return {
    onMessage: (handler) => inner.onMessage((peerId, message) => (wanted(message) ? onTapped(peerId, message) : handler(peerId, message))),
    onPeerConnected: (handler) => inner.onPeerConnected(handler),
    onPeerDisconnected: (handler) => inner.onPeerDisconnected(handler),
    onFileLink: (handler) => inner.onFileLink(handler),
    listPeers: () => inner.listPeers(),
    sendTo: (peerId, message) => inner.sendTo(peerId, message),
    disconnect: (peerId) => inner.disconnect(peerId),
    broadcast: (message) => inner.broadcast(message),
    close: () => inner.close(),
  }
}

/**
 * The client's version. The file link is handed to `onFileLink` as well as
 * to whoever registers, since both sides fetch over it.
 */
export function tapClientTransport(
  inner: ClientTransport,
  wanted: (message: unknown) => boolean,
  onTapped: (message: unknown) => void,
  onFileLink: (link: FileLink) => void,
): ClientTransport {
  let gameHandler: ((link: FileLink) => void) | null = null
  let link: FileLink | null = null
  inner.onFileLink((next) => {
    link = next
    onFileLink(next)
    gameHandler?.(next)
  })
  return {
    onMessage: (handler) => inner.onMessage((message: PeerMessage) => (wanted(message) ? onTapped(message) : handler(message))),
    onFileLink: (handler) => {
      gameHandler = handler
      if (link) handler(link)
    },
    send: (message) => inner.send(message),
    close: () => inner.close(),
  }
}
