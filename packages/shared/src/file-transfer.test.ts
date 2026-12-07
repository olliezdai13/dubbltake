import { describe, expect, it } from "vitest"
import { Canceller } from "./abort.js"
import { CHUNK_BYTES, chunkPayloadBytes, FileTransfer, HIGH_WATER_BYTES } from "./file-transfer.js"
import { sha256Hex } from "./scene-package.js"
import { createChannelPair, later } from "./testing/fake-byte-channel.js"

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length)
  for (let i = 0; i < length; i++) bytes[i] = (i * 2654435761) >>> 24
  return bytes
}

async function setup(files: Uint8Array[], bytesPerTick = Infinity) {
  const byHash = new Map<string, Uint8Array>()
  for (const bytes of files) byHash.set(await sha256Hex(bytes), bytes)
  const [senderEnd, receiverEnd] = createChannelPair(bytesPerTick)
  const sender = new FileTransfer(senderEnd, (h) => byHash.get(h))
  const receiver = new FileTransfer(receiverEnd)
  return { sender, receiver, senderEnd, receiverEnd, hashes: [...byHash.keys()] }
}

describe("FileTransfer", () => {
  it("sends a multi-chunk file intact", async () => {
    const file = randomBytes(CHUNK_BYTES * 3 + 123)
    const { receiver, hashes } = await setup([file])
    const got = await receiver.request(hashes[0], { maxBytes: 1e9 })
    expect(got).toEqual(file)
  })

  it("sends an empty file", async () => {
    const { receiver, hashes } = await setup([new Uint8Array(0)])
    expect((await receiver.request(hashes[0], { maxBytes: 10 })).length).toBe(0)
  })

  it("serves several requests made at once", async () => {
    const files = [randomBytes(100_000), randomBytes(5), randomBytes(CHUNK_BYTES)]
    const { receiver, hashes } = await setup(files)
    const got = await Promise.all(hashes.map((h) => receiver.request(h, { maxBytes: 1e9 })))
    expect(got).toEqual(files)
  })

  it("reports progress up to the full size", async () => {
    const file = randomBytes(CHUNK_BYTES * 2 + 1)
    const { receiver, hashes } = await setup([file])
    const seen: number[] = []
    await receiver.request(hashes[0], { maxBytes: 1e9, onProgress: (p) => seen.push(p.received) })
    expect(seen[0]).toBe(0)
    expect(seen.at(-1)).toBe(file.length)
  })

  it("keeps every frame within a channel's message size limit", async () => {
    const file = randomBytes(100_000)
    const { receiver, senderEnd, hashes } = await setup([file])
    senderEnd.maxMessageSize = 20_000
    expect(await receiver.request(hashes[0], { maxBytes: 1e9 })).toEqual(file)
    expect(Math.max(...senderEnd.sentFrames.map((f) => f.length))).toBeLessThanOrEqual(20_000)
  })

  it("keeps the channel buffer bounded on a slow link", async () => {
    const file = randomBytes(8 * 1024 * 1024)
    const { receiver, senderEnd, hashes } = await setup([file], 512 * 1024)
    await receiver.request(hashes[0], { maxBytes: 1e9 })
    expect(senderEnd.maxBuffered).toBeLessThanOrEqual(HIGH_WATER_BYTES + CHUNK_BYTES + 100)
  })

  it("cancels a download part way, and the sender stops sending it", async () => {
    const file = randomBytes(8 * 1024 * 1024)
    const { receiver, senderEnd, hashes } = await setup([file], 512 * 1024)
    const canceller = new Canceller()
    const download = receiver.request(hashes[0], {
      maxBytes: 1e9,
      signal: canceller.signal,
      onProgress: (p) => {
        if (p.received > 1024 * 1024) canceller.abort()
      },
    })
    await expect(download).rejects.toThrow("cancelled")
    await new Promise<void>((resolve) => later(resolve, 50))
    const chunks = senderEnd.sentFrames.filter((f) => f[0] === 0x02).length
    expect(chunks).toBeLessThan(file.length / CHUNK_BYTES / 2)

    // Asking again afterwards gets the whole file.
    expect(await receiver.request(hashes[0], { maxBytes: 1e9 })).toEqual(file)
  })

  it("rejects straight away when already cancelled, asking for nothing", async () => {
    const { receiver, receiverEnd, hashes } = await setup([randomBytes(10)])
    const canceller = new Canceller()
    canceller.abort()
    await expect(receiver.request(hashes[0], { maxBytes: 100, signal: canceller.signal })).rejects.toThrow("cancelled")
    expect(receiverEnd.sentFrames).toHaveLength(0)
  })

  it("rejects a file the sender doesn't have", async () => {
    const { receiver } = await setup([])
    await expect(receiver.request("a".repeat(64), { maxBytes: 1e9 })).rejects.toThrow("doesn't have")
  })

  it("rejects a file over maxBytes", async () => {
    const { receiver, hashes } = await setup([randomBytes(1000)])
    await expect(receiver.request(hashes[0], { maxBytes: 999 })).rejects.toThrow("limit")
  })

  it("rejects bytes that don't match the hash", async () => {
    const file = randomBytes(1000)
    const hash = await sha256Hex(file)
    const [a, b] = createChannelPair()
    // A dishonest sender that serves different bytes under this hash.
    new FileTransfer(a, () => randomBytes(1000).map((x) => x ^ 1))
    await expect(new FileTransfer(b).request(hash, { maxBytes: 1e9 })).rejects.toThrow("match its hash")
  })

  it("rejects pending requests when the channel closes", async () => {
    const { receiver, receiverEnd, hashes } = await setup([randomBytes(4 * 1024 * 1024)], 64 * 1024)
    const pending = receiver.request(hashes[0], { maxBytes: 1e9 })
    later(() => receiverEnd.close(), 5)
    await expect(pending).rejects.toThrow("closed")
  })

  it("works in both directions on one channel", async () => {
    const [a, b] = createChannelPair()
    const fromA = randomBytes(70_000)
    const fromB = randomBytes(30_000)
    const [hashA, hashB] = [await sha256Hex(fromA), await sha256Hex(fromB)]
    const endA = new FileTransfer(a, (h) => (h === hashA ? fromA : undefined))
    const endB = new FileTransfer(b, (h) => (h === hashB ? fromB : undefined))
    const [gotA, gotB] = await Promise.all([endB.request(hashA, { maxBytes: 1e9 }), endA.request(hashB, { maxBytes: 1e9 })])
    expect(gotA).toEqual(fromA)
    expect(gotB).toEqual(fromB)
  })
})

describe("chunkPayloadBytes", () => {
  it("uses the usual chunk when the limit is unknown, unlimited or roomy", () => {
    expect(chunkPayloadBytes(undefined)).toBe(CHUNK_BYTES)
    expect(chunkPayloadBytes(Infinity)).toBe(CHUNK_BYTES)
    expect(chunkPayloadBytes(0)).toBe(CHUNK_BYTES)
    expect(chunkPayloadBytes(262_144)).toBe(CHUNK_BYTES)
    expect(chunkPayloadBytes(CHUNK_BYTES + 37)).toBe(CHUNK_BYTES)
  })

  it("shrinks chunks so a chunk and its header fit a smaller limit", () => {
    expect(chunkPayloadBytes(20_000)).toBe(20_000 - 37)
  })

  it("never goes below WebRTC's guaranteed 16 KiB", () => {
    expect(chunkPayloadBytes(100)).toBe(16 * 1024 - 37)
  })
})
