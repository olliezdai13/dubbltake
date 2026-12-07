/**
 * In-memory stand-in for ClientTransport, for tests. Like
 * FakeHostTransport, it's not exported from the package's index.
 */

import type { ClientTransport } from "../client-transport.js"
import type { PeerMessage } from "../messages.js"

export class FakeClientTransport implements ClientTransport {
  private messageHandler: ((message: PeerMessage) => void) | null = null

  /** Every message sent to the host, in order. */
  readonly sentLog: PeerMessage[] = []

  onMessage(handler: (message: PeerMessage) => void): void {
    this.messageHandler = handler
  }

  onFileLink(): void {}

  send(message: PeerMessage): void {
    this.sentLog.push(message)
  }

  close(): void {}

  simulateIncomingMessage(message: PeerMessage): void {
    this.messageHandler?.(message)
  }
}
