/**
 * In-memory ByteChannel pair for testing FileTransfer without WebRTC. Frames
 * queue up and are delivered asynchronously, `bytesPerTick` at a time, so
 * bufferedAmount and drained() behave like a real, bandwidth-limited data
 * channel. Not exported from the package index: test double only.
 */

import type { ByteChannel } from "../file-transfer.js"

/** setTimeout without DOM or Node types: this package is built against plain ES2022. */
export const later = (fn: () => void, ms = 0): void => {
  ;(globalThis as unknown as { setTimeout(fn: () => void, ms: number): unknown }).setTimeout(fn, ms)
}

const LOW_WATER_BYTES = 256 * 1024

export class FakeByteChannel implements ByteChannel {
  peer!: FakeByteChannel
  /** The largest bufferedAmount seen right after a send, for backpressure tests. */
  maxBuffered = 0
  /** Every frame sent, for inspecting the wire. */
  readonly sentFrames: Uint8Array[] = []
  /** The frame size limit this end reports, if set. */
  maxMessageSize?: number
  private queue: Uint8Array[] = []
  private queuedBytes = 0
  private messageHandler: (frame: Uint8Array) => void = () => {}
  private closeHandler: () => void = () => {}
  private drainWaiters: (() => void)[] = []
  private scheduled = false
  private isClosed = false
  private readonly bytesPerTick: number

  constructor(bytesPerTick: number) {
    this.bytesPerTick = bytesPerTick
  }

  get bufferedAmount(): number {
    return this.queuedBytes
  }

  send(frame: Uint8Array): void {
    if (this.isClosed) throw new Error("closed")
    // Copy, as a real channel does: the sender may reuse its buffer.
    const copy = frame.slice()
    this.sentFrames.push(copy)
    this.queue.push(copy)
    this.queuedBytes += copy.length
    this.maxBuffered = Math.max(this.maxBuffered, this.queuedBytes)
    this.schedule()
  }

  drained(): Promise<void> {
    if (this.queuedBytes <= LOW_WATER_BYTES) return Promise.resolve()
    return new Promise((resolve) => this.drainWaiters.push(resolve))
  }

  onMessage(handler: (frame: Uint8Array) => void): void {
    this.messageHandler = handler
  }

  onClose(handler: () => void): void {
    this.closeHandler = handler
  }

  /** Closes both ends, like a dropped connection. */
  close(): void {
    for (const end of [this, this.peer]) {
      if (end.isClosed) continue
      end.isClosed = true
      end.queue = []
      end.queuedBytes = 0
      for (const waiter of end.drainWaiters.splice(0)) waiter()
      end.closeHandler()
    }
  }

  private schedule(): void {
    if (this.scheduled) return
    this.scheduled = true
    later(() => this.tick())
  }

  private tick(): void {
    this.scheduled = false
    let budget = this.bytesPerTick
    while (this.queue.length > 0 && budget > 0 && !this.isClosed) {
      const frame = this.queue.shift()!
      this.queuedBytes -= frame.length
      budget -= frame.length
      this.peer.messageHandler(frame)
    }
    if (this.queuedBytes <= LOW_WATER_BYTES) for (const waiter of this.drainWaiters.splice(0)) waiter()
    if (this.queue.length > 0) this.schedule()
  }
}

export function createChannelPair(bytesPerTick = Infinity): [FakeByteChannel, FakeByteChannel] {
  const a = new FakeByteChannel(bytesPerTick)
  const b = new FakeByteChannel(bytesPerTick)
  a.peer = b
  b.peer = a
  return [a, b]
}
