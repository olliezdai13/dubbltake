import { describe, expect, it } from "vitest"
import { oggCrc, readOggOpus, trimmedSpan, writeOggOpus, type OpusPacket } from "./ogg-opus"

interface Page {
  flags: number
  granule: number
  sequence: number
  packets: Uint8Array[]
  crcOk: boolean
}

/** Reads the pages back, checking each one's checksum. */
function readPages(file: Uint8Array): Page[] {
  const pages: Page[] = []
  let offset = 0
  while (offset < file.length) {
    const view = new DataView(file.buffer, file.byteOffset + offset)
    expect(String.fromCharCode(...file.subarray(offset, offset + 4))).toBe("OggS")
    const count = file[offset + 26]
    const lacing = Array.from(file.subarray(offset + 27, offset + 27 + count))
    const bodyLength = lacing.reduce((a, b) => a + b, 0)
    const pageLength = 27 + count + bodyLength
    const copy = file.slice(offset, offset + pageLength)
    copy.fill(0, 22, 26)
    const packets: Uint8Array[] = []
    let start = offset + 27 + count
    let size = 0
    for (const value of lacing) {
      size += value
      if (value < 255) {
        packets.push(file.slice(start, start + size))
        start += size
        size = 0
      }
    }
    pages.push({
      flags: file[offset + 5],
      granule: Number(view.getBigUint64(6, true)),
      sequence: view.getUint32(18, true),
      packets,
      crcOk: oggCrc(copy) === view.getUint32(22, true),
    })
    offset += pageLength
  }
  return pages
}

const packet = (bytes: number, fill = 1): OpusPacket => ({ data: new Uint8Array(bytes).fill(fill), samples: 960 })

describe("oggCrc", () => {
  it("matches the CRC-32 Ogg uses (poly 0x04c11db7, no reflection, starting at 0)", () => {
    expect(oggCrc(Uint8Array.from("123456789", (c) => c.charCodeAt(0)))).toBe(0x89a1897f)
  })
})

describe("writeOggOpus", () => {
  it("writes the Opus headers, then the packets, with valid checksums", () => {
    const packets = [packet(80, 1), packet(90, 2), packet(70, 3)]
    const pages = readPages(writeOggOpus(packets, { preSkip: 312, inputSampleRate: 48000, totalSamples: 2500 }))
    expect(pages.every((p) => p.crcOk)).toBe(true)
    expect(pages.map((p) => p.sequence)).toEqual([0, 1, 2])

    const head = pages[0].packets[0]
    expect(String.fromCharCode(...head.subarray(0, 8))).toBe("OpusHead")
    expect(head[9]).toBe(1)
    expect(new DataView(head.buffer).getUint16(10, true)).toBe(312)
    expect(pages[0].flags).toBe(0x02)
    expect(String.fromCharCode(...pages[1].packets[0].subarray(0, 8))).toBe("OpusTags")

    expect(pages[2].packets.map((p) => p[0])).toEqual([1, 2, 3])
    expect(pages[2].packets.map((p) => p.length)).toEqual([80, 90, 70])
  })

  it("ends on a last page whose granule position trims the encoder's padding", () => {
    const pages = readPages(writeOggOpus([packet(10), packet(10)], { preSkip: 312, inputSampleRate: 48000, totalSamples: 1500 }))
    const last = pages.at(-1)!
    expect(last.flags).toBe(0x04)
    expect(last.granule).toBe(312 + 1500)
  })

  it("splits long takes over pages, each ending on the samples so far", () => {
    const packets = Array.from({ length: 120 }, () => packet(40))
    const pages = readPages(writeOggOpus(packets, { preSkip: 312, inputSampleRate: 48000, totalSamples: 120 * 960 - 312 - 100 }))
    const audio = pages.slice(2)
    expect(audio.map((p) => p.packets.length)).toEqual([50, 50, 20])
    // Counted from the first decoded sample, pre-skip included.
    expect(audio.map((p) => p.granule)).toEqual([50 * 960, 100 * 960, 120 * 960 - 100])
    expect(audio.map((p) => p.flags)).toEqual([0, 0, 0x04])
  })

  it("laces packets of 255 bytes or more over several segments", () => {
    const sizes = [255, 600, 1]
    const pages = readPages(writeOggOpus(sizes.map((n) => packet(n)), { preSkip: 0, inputSampleRate: 48000, totalSamples: 2880 }))
    expect(pages[2].packets.map((p) => p.length)).toEqual(sizes)
  })

  it("leaves out packets that start after the end, which hold only padding", () => {
    const packets = Array.from({ length: 5 }, (_, i) => packet(10, i + 1))
    // 312 + 2000 samples end inside the third packet.
    const pages = readPages(writeOggOpus(packets, { preSkip: 312, inputSampleRate: 48000, totalSamples: 2000 }))
    expect(pages[2].packets.map((p) => p[0])).toEqual([1, 2, 3])
    expect(pages[2].granule).toBe(2312)
  })

  it("still makes a valid stream with no packets", () => {
    const pages = readPages(writeOggOpus([], { preSkip: 312, inputSampleRate: 48000, totalSamples: 0 }))
    expect(pages).toHaveLength(3)
    expect(pages[2].flags).toBe(0x04)
  })
})

/** One raw page, segments given as lacing values, for streams writeOggOpus wouldn't make. */
function rawPage(flags: number, granule: number, lacing: number[], body: Uint8Array, serial = 1): Uint8Array {
  const page = new Uint8Array(27 + lacing.length + body.length)
  const view = new DataView(page.buffer)
  page.set(Uint8Array.from("OggS", (c) => c.charCodeAt(0)))
  page[5] = flags
  view.setBigInt64(6, BigInt(granule), true)
  view.setUint32(14, serial, true)
  page[26] = lacing.length
  page.set(lacing, 27)
  page.set(body, 27 + lacing.length)
  return page
}

function opusHead(channels: number, preSkip: number, mapping = 0): Uint8Array {
  const head = new Uint8Array(19)
  head.set(Uint8Array.from("OpusHead", (c) => c.charCodeAt(0)))
  head[8] = 1
  head[9] = channels
  new DataView(head.buffer).setUint16(10, preSkip, true)
  head[18] = mapping
  return head
}

function join(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

const ascii = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0))

describe("readOggOpus", () => {
  it("reads back what writeOggOpus wrote", () => {
    const packets = Array.from({ length: 120 }, (_, i) => packet(40 + i * 3, i % 250))
    const stream = readOggOpus(writeOggOpus(packets, { preSkip: 312, inputSampleRate: 44100, totalSamples: 120 * 960 - 400 }))
    expect(stream.channels).toBe(1)
    expect(stream.preSkip).toBe(312)
    expect(stream.endGranule).toBe(312 + 120 * 960 - 400)
    expect(stream.packets.map((p) => p.length)).toEqual(packets.map((p) => p.data.length))
    expect(stream.packets.map((p) => p[0])).toEqual(packets.map((p) => p.data[0]))
  })

  it("joins a packet that runs on to the next page", () => {
    const tags = ascii("OpusTags\0\0\0\0\0\0\0\0")
    const big = new Uint8Array(600).map((_, i) => i % 256)
    const file = join(
      rawPage(0x02, 0, [19], opusHead(2, 120)),
      rawPage(0, 0, [tags.length], tags),
      // 510 bytes of the packet and no packet end on this page, so granule position -1.
      rawPage(0, -1, [255, 255], big.subarray(0, 510)),
      // The last 90 bytes, then a small packet.
      rawPage(0x01 | 0x04, 1990, [90, 3], join(big.subarray(510), new Uint8Array([7, 7, 7]))),
    )
    const stream = readOggOpus(file)
    expect(stream.channels).toBe(2)
    expect(stream.preSkip).toBe(120)
    expect(stream.packets.map((p) => p.length)).toEqual([600, 3])
    expect(Array.from(stream.packets[0])).toEqual(Array.from(big))
    expect(stream.endGranule).toBe(1990)
  })

  it("ignores pages of other streams", () => {
    const file = join(
      rawPage(0x02, 0, [19], opusHead(1, 0)),
      rawPage(0x02, 0, [4], new Uint8Array(4), 2),
      rawPage(0, 0, [8], ascii("OpusTags")),
      rawPage(0, 960, [5], new Uint8Array(5).fill(9), 2),
      rawPage(0x04, 960, [2], new Uint8Array([1, 1])),
    )
    expect(readOggOpus(file).packets.map((p) => p.length)).toEqual([2])
  })

  it("rejects files it can't decode", () => {
    expect(() => readOggOpus(new Uint8Array(40))).toThrow(/Ogg/)
    expect(() => readOggOpus(rawPage(0x02, 0, [19], opusHead(6, 0, 1)))).toThrow(/mono and stereo/)
    const file = writeOggOpus([packet(100)], { preSkip: 0, inputSampleRate: 48000, totalSamples: 960 })
    expect(() => readOggOpus(file.subarray(0, file.length - 10))).toThrow(/cut short/)
  })
})

describe("trimmedSpan", () => {
  it("skips the pre-skip and stops at the end position", () => {
    expect(trimmedSpan(9600, 312, 312 + 8000)).toEqual({ start: 312, length: 8000 })
  })

  it("keeps everything after the pre-skip when the end isn't known, or is past what decoded", () => {
    expect(trimmedSpan(9600, 312, null)).toEqual({ start: 312, length: 9288 })
    expect(trimmedSpan(9600, 312, 20_000)).toEqual({ start: 312, length: 9288 })
  })

  it("never goes negative", () => {
    expect(trimmedSpan(100, 312, 312)).toEqual({ start: 100, length: 0 })
    expect(trimmedSpan(9600, 312, 100)).toEqual({ start: 312, length: 0 })
  })
})
