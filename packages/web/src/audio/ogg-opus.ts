/**
 * Writes Opus packets into an Ogg Opus file (RFC 7845), the same format as
 * the scene stems, so a take is a small, standard file. Also reads one back
 * into its packets, for browsers whose decodeAudioData can't (Safari on
 * iPhone; see opus-decode.ts). Pure byte work, no Web Audio or WebCodecs.
 *
 * An Ogg file is a run of pages. The first holds the OpusHead header, the
 * second the OpusTags comments, then audio pages hold the Opus packets. Each
 * page records the "granule position": how many 48 kHz samples have been
 * decoded by the end of it, counted from the very first sample, including
 * the encoder's priming samples (pre-skip) that the decoder then drops. The
 * last page's granule position also trims the padding at the end, so the
 * decoded file is exactly as long as the take.
 */

export interface OpusPacket {
  data: Uint8Array
  /** Samples at 48 kHz this packet decodes to. */
  samples: number
}

export interface OggOpusOptions {
  /** Priming samples at 48 kHz the decoder drops from the start. */
  preSkip: number
  /** The sample rate the audio was recorded at, for information only. */
  inputSampleRate: number
  /** Samples at 48 kHz of real audio, after pre-skip. Trims padding from the end. */
  totalSamples: number
  /** Identifies the stream in the file. Any number works for a file with one stream. */
  serial?: number
}

/** Audio pages hold up to about a second of packets: few enough pages to keep the overhead small. */
const MAX_PACKETS_PER_PAGE = 50
/** A page's segment table can't hold more than 255 lacing values. */
const MAX_SEGMENTS = 255
const VENDOR = "dubbltake.io"

const FLAG_CONTINUED = 0x01
const FLAG_FIRST_PAGE = 0x02
const FLAG_LAST_PAGE = 0x04

export function writeOggOpus(packets: readonly OpusPacket[], options: OggOpusOptions): Uint8Array {
  const serial = options.serial ?? 1
  const pages: Uint8Array[] = []
  let sequence = 0
  const page = (flags: number, granule: number, contents: Uint8Array[]) =>
    pages.push(oggPage(flags, granule, serial, sequence++, contents))

  page(FLAG_FIRST_PAGE, 0, [opusHead(options.preSkip, options.inputSampleRate)])
  page(0, 0, [opusTags()])

  const end = options.preSkip + options.totalSamples
  // Packets that start past the end decode only padding.
  const kept: OpusPacket[] = []
  for (let start = 0, i = 0; i < packets.length && start < end; i++) {
    kept.push(packets[i])
    start += packets[i].samples
  }
  let granule = 0
  let batch: Uint8Array[] = []
  let segments = 0
  const flush = (last: boolean) => {
    page(last ? FLAG_LAST_PAGE : 0, last ? end : granule, batch)
    batch = []
    segments = 0
  }
  for (const [i, packet] of kept.entries()) {
    const lacing = lacingValues(packet.data.length)
    if (batch.length > 0 && (segments + lacing > MAX_SEGMENTS || batch.length >= MAX_PACKETS_PER_PAGE)) flush(false)
    batch.push(packet.data)
    segments += lacing
    granule += packet.samples
    if (i === kept.length - 1) flush(true)
  }
  // A take with no audio still needs a last page to be a valid stream.
  if (kept.length === 0) flush(true)

  return concat(pages)
}

/** The 19-byte identification header, for one channel. */
function opusHead(preSkip: number, inputSampleRate: number): Uint8Array {
  const head = new Uint8Array(19)
  const view = new DataView(head.buffer)
  head.set(ascii("OpusHead"), 0)
  head[8] = 1 // version
  head[9] = 1 // channels
  view.setUint16(10, preSkip, true)
  view.setUint32(12, inputSampleRate, true)
  view.setInt16(16, 0, true) // output gain
  head[18] = 0 // channel mapping family: mono or stereo, no table
  return head
}

/** The comment header: a vendor string and no comments. */
function opusTags(): Uint8Array {
  const vendor = ascii(VENDOR)
  const tags = new Uint8Array(8 + 4 + vendor.length + 4)
  const view = new DataView(tags.buffer)
  tags.set(ascii("OpusTags"), 0)
  view.setUint32(8, vendor.length, true)
  tags.set(vendor, 12)
  view.setUint32(12 + vendor.length, 0, true)
  return tags
}

/** One page holding whole packets. Packets never span pages here. */
function oggPage(flags: number, granule: number, serial: number, sequence: number, packets: Uint8Array[]): Uint8Array {
  const lacing: number[] = []
  for (const p of packets) {
    for (let left = p.length; ; left -= 255) {
      lacing.push(Math.min(left, 255))
      if (left < 255) break
    }
  }
  const bodyLength = packets.reduce((sum, p) => sum + p.length, 0)
  const out = new Uint8Array(27 + lacing.length + bodyLength)
  const view = new DataView(out.buffer)
  out.set(ascii("OggS"), 0)
  out[4] = 0 // version
  out[5] = flags
  view.setBigUint64(6, BigInt(granule), true)
  view.setUint32(14, serial, true)
  view.setUint32(18, sequence, true)
  // Bytes 22 to 25 are the checksum, filled in last.
  out[26] = lacing.length
  out.set(lacing, 27)
  let offset = 27 + lacing.length
  for (const p of packets) {
    out.set(p, offset)
    offset += p.length
  }
  view.setUint32(22, oggCrc(out), true)
  return out
}

/** Lacing values a packet of this many bytes takes: one per full 255 bytes, plus one ending below 255. */
function lacingValues(bytes: number): number {
  return Math.floor(bytes / 255) + 1
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let r = i << 24
    for (let j = 0; j < 8; j++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1
    table[i] = r >>> 0
  }
  return table
})()

/** Ogg's CRC-32: polynomial 0x04c11db7, not reflected, starting from 0. */
export function oggCrc(bytes: Uint8Array): number {
  let crc = 0
  for (const b of bytes) crc = ((crc << 8) ^ CRC_TABLE[((crc >>> 24) ^ b) & 0xff]) >>> 0
  return crc
}

/** What readOggOpus finds in a file: the header's fields and every audio packet, whole. */
export interface OggOpusStream {
  channels: number
  preSkip: number
  packets: Uint8Array[]
  /**
   * The last page's granule position: 48 kHz samples from the very first
   * one, pre-skip included, to the end of the real audio. Null if the file
   * doesn't say.
   */
  endGranule: number | null
}

/**
 * Reads an Ogg Opus file's first logical stream: its OpusHead and audio
 * packets, joining packets that run across pages. Checksums aren't checked,
 * as files are already checked against their SHA-256. Throws on anything
 * that isn't plain mono or stereo Ogg Opus.
 */
export function readOggOpus(file: Uint8Array): OggOpusStream {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength)
  const packets: Uint8Array[] = []
  let serial: number | null = null
  let head: { channels: number; preSkip: number } | null = null
  let headersSeen = 0
  let endGranule: number | null = null
  let partial: Uint8Array[] = []
  let offset = 0
  while (offset + 27 <= file.length) {
    if (String.fromCharCode(...file.subarray(offset, offset + 4)) !== "OggS") throw new Error("Not an Ogg file.")
    const flags = file[offset + 5]
    const granuleLow = view.getUint32(offset + 6, true)
    const granuleHigh = view.getInt32(offset + 10, true)
    const pageSerial = view.getUint32(offset + 14, true)
    const segmentCount = file[offset + 26]
    const lacing = file.subarray(offset + 27, offset + 27 + segmentCount)
    let body = offset + 27 + segmentCount
    const pageEnd = body + lacing.reduce((sum, value) => sum + value, 0)
    if (pageEnd > file.length) throw new Error("The Ogg file is cut short.")
    offset = pageEnd
    serial ??= pageSerial
    // Only the first stream: a chained or multiplexed file's others are ignored.
    if (pageSerial !== serial) continue
    // A page that doesn't continue a packet drops any half-read one (it was cut off).
    if (!(flags & FLAG_CONTINUED)) partial = []
    let size = 0
    let packetEnded = false
    for (const value of lacing) {
      size += value
      if (value === 255) continue
      partial.push(file.subarray(body, body + size))
      body += size
      size = 0
      packetEnded = true
      const packet = partial.length === 1 ? partial[0] : concat(partial)
      partial = []
      if (headersSeen === 0) head = parseOpusHead(packet)
      else if (headersSeen > 1) packets.push(packet)
      headersSeen++
    }
    if (size > 0) partial.push(file.subarray(body, body + size))
    // A page where no packet ends has granule position -1.
    const granule = granuleHigh * 2 ** 32 + granuleLow
    if (packetEnded && headersSeen > 2 && granule >= 0) endGranule = granule
  }
  if (!head) throw new Error("Not an Ogg Opus file.")
  return { ...head, packets, endGranule }
}

function parseOpusHead(packet: Uint8Array): { channels: number; preSkip: number } {
  if (packet.length < 19 || String.fromCharCode(...packet.subarray(0, 8)) !== "OpusHead") throw new Error("Not an Ogg Opus file.")
  const channels = packet[9]
  const mappingFamily = packet[18]
  if (mappingFamily !== 0 || channels < 1 || channels > 2) throw new Error("Only mono and stereo Opus is supported.")
  return { channels, preSkip: packet[10] | (packet[11] << 8) }
}

/**
 * The part of the decoded audio that's real: skip the pre-skip at the start,
 * and stop where the last granule position says (the encoder's padding is
 * past it). Without an end, keep everything after the pre-skip.
 */
export function trimmedSpan(decodedSamples: number, preSkip: number, endGranule: number | null): { start: number; length: number } {
  const start = Math.min(preSkip, decodedSamples)
  const available = decodedSamples - start
  const wanted = endGranule === null ? available : endGranule - preSkip
  return { start, length: Math.max(0, Math.min(available, wanted)) }
}

function ascii(text: string): Uint8Array {
  return Uint8Array.from(text, (c) => c.charCodeAt(0))
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0))
  let offset = 0
  for (const p of parts) {
    out.set(p, offset)
    offset += p.length
  }
  return out
}
