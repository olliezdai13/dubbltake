/**
 * Content-addressed file transfer over a reliable, ordered byte channel.
 *
 * Files are named by SHA-256, never by scene: a peer asks only for the hashes
 * it lacks and checks each file against its hash on arrival. A scene's manifest
 * travels the same way, named by the scene hash, so one mechanism carries
 * manifests, media and (later) dubs.
 *
 * Kept apart from game state: it runs on its own channel, so a large file never
 * delays game messages. And like the game transports, it only sees a small
 * ByteChannel interface, so it has no WebRTC or browser dependency.
 *
 * Wire format: every message is one binary frame.
 *   0x01 + UTF-8 JSON           a ControlMessage
 *   0x02 + 32-byte sha256 + uint32 offset (big endian) + bytes   a chunk
 */

import { strFromU8, strToU8 } from "fflate"
import { abortError, onAbort, type AbortSignalLike } from "./abort.js"
import { sha256Hex } from "./scene-package.js"

/** The minimum a transport must provide. Messages arrive whole and in order. */
export interface ByteChannel {
  send(frame: Uint8Array): void
  /** Bytes queued for sending but not yet handed to the network. */
  readonly bufferedAmount: number
  /** Resolves once bufferedAmount has dropped to a low level again. */
  drained(): Promise<void>
  onMessage(handler: (frame: Uint8Array) => void): void
  onClose(handler: () => void): void
  /** The largest frame the other end accepts, if the transport knows (WebRTC's SCTP max-message-size). */
  readonly maxMessageSize?: number
}

type ControlMessage =
  /** Receiver to sender: please send this file. */
  | { type: "want"; sha256: string }
  /** Sender to receiver: chunks of this file follow. */
  | { type: "start"; sha256: string; bytes: number }
  /** Sender to receiver: I can't send this file. */
  | { type: "unavailable"; sha256: string }
  /** Receiver to sender: stop sending this file, it's no longer wanted. */
  | { type: "cancel"; sha256: string }

/**
 * What an end hands over when asked for a file: its bytes, or undefined if
 * it won't. May answer later, say after reading the file from storage.
 */
export type FileLookup = (sha256: string) => Uint8Array | undefined | Promise<Uint8Array | undefined>

/**
 * Files exchanged with one peer, by sha256, in either direction. A
 * FileTransfer over a byte channel is one. Two ends on the same machine are
 * joined directly instead, so nothing is copied (LocalPeerTransport).
 */
export interface FileLink {
  /** Fetches a file from the other end. Rejects if they don't have it, or it's over maxBytes. */
  request(sha256: string, options: RequestOptions): Promise<Uint8Array>
  /** What this end hands over when the other end asks for a file. Replaces any earlier lookup. */
  serve(lookup: FileLookup): void
  /** Called once the link closes (straight away, if it already has). */
  onClose(handler: () => void): void
}

export interface TransferProgress {
  received: number
  total: number
}

export interface RequestOptions {
  /** Reject if the sender announces a larger file, so a peer can't make us allocate huge buffers. */
  maxBytes: number
  onProgress?: (progress: TransferProgress) => void
  /** Cancels the download: the request rejects with an AbortError, and the sender is told to stop. */
  signal?: AbortSignalLike
}

/**
 * Chunk payload size. 64 KiB frames are safe between Chrome, Firefox and
 * Safari, which all accept at least 256 KiB; a channel that says it takes
 * less gets smaller chunks (chunkPayloadBytes).
 */
export const CHUNK_BYTES = 64 * 1024 - 64
/** Pause sending while more than this is queued in the channel. */
export const HIGH_WATER_BYTES = 1024 * 1024

const CONTROL = 0x01
const CHUNK = 0x02
const HASH_BYTES = 32
const CHUNK_HEADER_BYTES = 1 + HASH_BYTES + 4
/** WebRTC's guaranteed minimum message size, for a limit too small to believe. */
const MIN_MESSAGE_BYTES = 16 * 1024

/**
 * The chunk payload for a channel whose frames can be at most
 * `maxMessageSize` bytes: CHUNK_BYTES, or less so that a chunk and its
 * header fit. An unknown, unlimited (Infinity or 0) or nonsense limit
 * leaves CHUNK_BYTES.
 */
export function chunkPayloadBytes(maxMessageSize: number | undefined): number {
  if (maxMessageSize === undefined || !Number.isFinite(maxMessageSize) || maxMessageSize <= 0) return CHUNK_BYTES
  return Math.min(CHUNK_BYTES, Math.max(MIN_MESSAGE_BYTES, Math.floor(maxMessageSize)) - CHUNK_HEADER_BYTES)
}

interface Incoming {
  options: RequestOptions
  buffer: Uint8Array | null
  received: number
  resolve: (bytes: Uint8Array) => void
  reject: (error: Error) => void
  /** Stops listening for the request's signal. */
  release: () => void
}

/**
 * One end of a file channel. Either side can request files and serve them,
 * so the same class sends scenes host to client and dubs client to host.
 */
export class FileTransfer implements FileLink {
  private readonly channel: ByteChannel
  private lookup: FileLookup
  private readonly closeHandlers: (() => void)[] = []
  private readonly incoming = new Map<string, Incoming>()
  /** Files to send, one at a time, in the order asked for. */
  private readonly sendQueue: string[] = []
  private sending = false
  /** The file being sent right now, until it's done or the receiver cancels it. */
  private current: string | null = null
  private closed = false

  /** @param lookup returns the bytes of a file this end can serve, by sha256. */
  constructor(channel: ByteChannel, lookup: FileLookup = () => undefined) {
    this.channel = channel
    this.lookup = lookup
    channel.onMessage((frame) => this.handleFrame(frame))
    channel.onClose(() => this.handleClose())
  }

  serve(lookup: FileLookup): void {
    this.lookup = lookup
  }

  onClose(handler: () => void): void {
    if (this.closed) handler()
    else this.closeHandlers.push(handler)
  }

  /** Fetches a file from the other end. Resolves with its bytes once they match the hash. */
  request(sha256: string, options: RequestOptions): Promise<Uint8Array> {
    if (this.closed) return Promise.reject(new Error("File channel is closed"))
    if (this.incoming.has(sha256)) return Promise.reject(new Error(`Already requesting ${sha256}`))
    if (options.signal?.aborted) return Promise.reject(abortError())
    return new Promise((resolve, reject) => {
      const job: Incoming = { options, buffer: null, received: 0, resolve, reject, release: () => {} }
      job.release = onAbort(options.signal, () => {
        if (this.incoming.get(sha256) !== job) return
        this.fail(sha256, abortError())
        if (!this.closed) this.sendControl({ type: "cancel", sha256 })
      })
      this.incoming.set(sha256, job)
      this.sendControl({ type: "want", sha256 })
    })
  }

  // --- Receiving ---

  private handleFrame(frame: Uint8Array): void {
    if (frame[0] === CONTROL) this.handleControl(JSON.parse(strFromU8(frame.subarray(1))) as ControlMessage)
    else if (frame[0] === CHUNK) this.handleChunk(frame)
  }

  private handleControl(message: ControlMessage): void {
    switch (message.type) {
      case "want":
        this.sendQueue.push(message.sha256)
        void this.pumpSendQueue()
        return
      case "start": {
        const job = this.incoming.get(message.sha256)
        if (!job) return
        if (message.bytes > job.options.maxBytes) {
          return this.fail(message.sha256, new Error(`File is ${message.bytes} bytes, over the ${job.options.maxBytes} byte limit`))
        }
        job.buffer = new Uint8Array(message.bytes)
        job.options.onProgress?.({ received: 0, total: message.bytes })
        if (message.bytes === 0) void this.finish(message.sha256, job)
        return
      }
      case "unavailable":
        return this.fail(message.sha256, new Error("The other peer doesn't have this file"))
      case "cancel": {
        const queued = this.sendQueue.indexOf(message.sha256)
        if (queued >= 0) this.sendQueue.splice(queued, 1)
        else if (this.current === message.sha256) this.current = null
        return
      }
    }
  }

  private handleChunk(frame: Uint8Array): void {
    const sha256 = bytesToHex(frame.subarray(1, 1 + HASH_BYTES))
    const job = this.incoming.get(sha256)
    if (!job?.buffer) return
    const offset = new DataView(frame.buffer, frame.byteOffset + 1 + HASH_BYTES, 4).getUint32(0)
    const data = frame.subarray(CHUNK_HEADER_BYTES)
    if (offset + data.length > job.buffer.length) {
      return this.fail(sha256, new Error("Received more data than the file's announced size"))
    }
    job.buffer.set(data, offset)
    job.received += data.length
    job.options.onProgress?.({ received: job.received, total: job.buffer.length })
    if (job.received === job.buffer.length) void this.finish(sha256, job)
  }

  private async finish(sha256: string, job: Incoming): Promise<void> {
    this.incoming.delete(sha256)
    job.release()
    const bytes = job.buffer!
    if ((await sha256Hex(bytes)) === sha256) job.resolve(bytes)
    else job.reject(new Error("Received file doesn't match its hash"))
  }

  private fail(sha256: string, error: Error): void {
    const job = this.incoming.get(sha256)
    if (!job) return
    this.incoming.delete(sha256)
    job.release()
    job.reject(error)
  }

  private handleClose(): void {
    this.closed = true
    for (const sha256 of [...this.incoming.keys()]) this.fail(sha256, new Error("File channel closed"))
    this.sendQueue.length = 0
    for (const handler of this.closeHandlers.splice(0)) handler()
  }

  // --- Sending ---

  private async pumpSendQueue(): Promise<void> {
    if (this.sending) return
    this.sending = true
    try {
      while (this.sendQueue.length > 0 && !this.closed) await this.sendFile(this.sendQueue.shift()!)
    } finally {
      this.sending = false
    }
  }

  private async sendFile(sha256: string): Promise<void> {
    // Marked current before looking it up, so a cancel that comes while it's being read stops it too.
    this.current = sha256
    let bytes: Uint8Array | undefined
    try {
      bytes = isSha256Hex(sha256) ? await this.lookup(sha256) : undefined
    } catch {
      bytes = undefined
    }
    if (this.closed) return
    if (this.current !== sha256) return
    if (!bytes) {
      this.current = null
      return this.sendControl({ type: "unavailable", sha256 })
    }
    this.sendControl({ type: "start", sha256, bytes: bytes.length })
    const hash = hexToBytes(sha256)
    const chunkBytes = chunkPayloadBytes(this.channel.maxMessageSize)
    for (let offset = 0; offset < bytes.length; offset += chunkBytes) {
      // Backpressure: let the channel drain instead of queueing the whole file in memory.
      while (this.channel.bufferedAmount > HIGH_WATER_BYTES) {
        await this.channel.drained()
        if (this.closed) return
      }
      // The receiver cancelled it.
      if (this.current !== sha256) return
      const data = bytes.subarray(offset, offset + chunkBytes)
      const frame = new Uint8Array(CHUNK_HEADER_BYTES + data.length)
      frame[0] = CHUNK
      frame.set(hash, 1)
      new DataView(frame.buffer).setUint32(1 + HASH_BYTES, offset)
      frame.set(data, CHUNK_HEADER_BYTES)
      this.channel.send(frame)
    }
    if (this.current === sha256) this.current = null
  }

  private sendControl(message: ControlMessage): void {
    const json = strToU8(JSON.stringify(message))
    const frame = new Uint8Array(1 + json.length)
    frame[0] = CONTROL
    frame.set(json, 1)
    this.channel.send(frame)
  }
}

// --- Hex helpers ---

function isSha256Hex(value: string): boolean {
  return /^[0-9a-f]{64}$/.test(value)
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  return out
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")
}
