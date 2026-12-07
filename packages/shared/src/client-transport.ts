/**
 * The client-side counterpart to HostTransport: a single connection to the
 * host. GameClient talks to the network only through this, so the same
 * client runs over PeerJS, in the host's own browser (LocalPeerTransport)
 * or in tests.
 */

import type { FileLink } from "./file-transfer.js"
import type { PeerMessage } from "./messages.js"

export interface ClientTransport {
  /** Registers the handler for messages from the host. Overwrites any previous handler. */
  onMessage(handler: (message: PeerMessage) => void): void

  /**
   * Registers the handler called once the file link to the host is open
   * (immediately, if it already is). Overwrites any previous handler.
   */
  onFileLink(handler: (link: FileLink) => void): void

  /** Sends a message to the host. No-ops if not connected. */
  send(message: PeerMessage): void

  /** Disconnects from the host and releases the transport's resources. */
  close(): void
}
