/**
 * Zip files the way scenes need them: written as a stream, with nothing
 * compressed (scene media already is) and nothing that changes from one run to
 * the next, so the same entries always make the same bytes; and read one entry
 * at a time, from the zip's directory at its end, so a big archive is never in
 * memory at once.
 *
 * Writing is fflate's streaming Zip (each entry followed by a data descriptor).
 * Reading is our own, since fflate's streaming reader can't find where a stored
 * entry ends when its size comes after it. Any ordinary zip reads, stored or
 * deflated, without zip64 (so under 4 GB).
 */

import { inflateSync, strFromU8, strToU8, Zip, ZipPassThrough } from "fflate"

/**
 * Every entry's modification time. Zip times are local times, so this is
 * built from local fields to give the same bytes in every time zone.
 */
function fixedTime(): Date {
  return new Date(2000, 0, 1, 12, 0, 0)
}

/** Bytes a stored entry adds to a zip: local header, data, data descriptor, central directory entry. */
function entryOverhead(name: string): number {
  const nameBytes = strToU8(name).length
  return 30 + nameBytes + 16 + 46 + nameBytes
}

/** The end of central directory record. */
const END_RECORD_BYTES = 22

/** The exact size of the zip ZipWriter makes from entries with these names and sizes. */
export function zipSize(entries: readonly { name: string; bytes: number }[]): number {
  return entries.reduce((sum, e) => sum + entryOverhead(e.name) + e.bytes, END_RECORD_BYTES)
}

/** The largest zip ZipWriter may make: past 4 GB a zip needs zip64, which it doesn't write. */
export const MAX_ZIP_BYTES = 0xffff_ffff

/**
 * A zip written as a stream. Chunks go to `onChunk` as soon as they're
 * made, synchronously. Entries are written one after another: finish one
 * (push with final) before starting the next.
 */
export class ZipWriter {
  private readonly zip: Zip
  private error: Error | null = null

  constructor(onChunk: (chunk: Uint8Array) => void) {
    this.zip = new Zip((error, chunk) => {
      if (error) this.error = error
      else onChunk(chunk)
    })
  }

  /** Starts an entry. Push its bytes in any number of pieces; the last push says final. */
  entry(name: string): (chunk: Uint8Array, final: boolean) => void {
    const file = new ZipPassThrough(name)
    file.mtime = fixedTime()
    this.zip.add(file)
    this.check()
    return (chunk, final) => {
      file.push(chunk, final)
      this.check()
    }
  }

  /** Writes the zip's directory. Call once, after the last entry. */
  end(): void {
    this.zip.end()
    this.check()
  }

  private check(): void {
    if (this.error) throw this.error
  }
}

/** Joins chunks into one array. */
export function concatChunks(chunks: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((sum, c) => sum + c.length, 0))
  let at = 0
  for (const chunk of chunks) {
    out.set(chunk, at)
    at += chunk.length
  }
  return out
}

// --- Reading ---

/** Reads `length` bytes at `offset` of the archive, e.g. a File's slice. */
export type ReadAt = (offset: number, length: number) => Promise<Uint8Array>

export interface ZipEntry {
  name: string
  /** 0 is stored, 8 is deflated. */
  method: number
  compressedBytes: number
  bytes: number
  /** Where the entry's local header starts. */
  headerOffset: number
}

const END_SIGNATURE = 0x06054b50
const CENTRAL_SIGNATURE = 0x02014b50
const LOCAL_SIGNATURE = 0x04034b50
/** The end record, plus the longest comment a zip can have. */
const END_SEARCH_BYTES = END_RECORD_BYTES + 0xffff

/** Lists a zip's entries from its central directory. Throws if `size` bytes read through `readAt` aren't a zip this can read. */
export async function readZipDirectory(size: number, readAt: ReadAt): Promise<ZipEntry[]> {
  if (size < END_RECORD_BYTES) throw new Error("This isn't a zip file")
  const tailStart = Math.max(0, size - END_SEARCH_BYTES)
  const tail = await readAt(tailStart, size - tailStart)
  const view = new DataView(tail.buffer, tail.byteOffset, tail.byteLength)
  let end = -1
  for (let i = tail.length - END_RECORD_BYTES; i >= 0; i--) {
    if (view.getUint32(i, true) === END_SIGNATURE) {
      end = i
      break
    }
  }
  if (end < 0) throw new Error("This isn't a zip file")
  const count = view.getUint16(end + 10, true)
  const directoryBytes = view.getUint32(end + 12, true)
  const directoryOffset = view.getUint32(end + 16, true)
  if (count === 0xffff || directoryOffset === 0xffff_ffff) throw new Error("This zip is too big to read here (zip64)")
  if (directoryOffset + directoryBytes > size) throw new Error("This zip is damaged")

  const dir = await readAt(directoryOffset, directoryBytes)
  const d = new DataView(dir.buffer, dir.byteOffset, dir.byteLength)
  const entries: ZipEntry[] = []
  let at = 0
  for (let i = 0; i < count; i++) {
    if (at + 46 > dir.length || d.getUint32(at, true) !== CENTRAL_SIGNATURE) throw new Error("This zip is damaged")
    const method = d.getUint16(at + 10, true)
    const compressedBytes = d.getUint32(at + 20, true)
    const bytes = d.getUint32(at + 24, true)
    const nameLength = d.getUint16(at + 28, true)
    const extraLength = d.getUint16(at + 30, true)
    const commentLength = d.getUint16(at + 32, true)
    const headerOffset = d.getUint32(at + 42, true)
    const name = strFromU8(dir.subarray(at + 46, at + 46 + nameLength))
    entries.push({ name, method, compressedBytes, bytes, headerOffset })
    at += 46 + nameLength + extraLength + commentLength
  }
  return entries
}

/** One entry's bytes, unpacked. Throws past `maxBytes`, or for a compression this can't read. */
export async function readZipEntry(entry: ZipEntry, readAt: ReadAt, maxBytes: number): Promise<Uint8Array> {
  if (entry.bytes > maxBytes || entry.compressedBytes > maxBytes) throw new Error("It's larger than the scene size limit")
  const header = await readAt(entry.headerOffset, 30)
  const h = new DataView(header.buffer, header.byteOffset, header.byteLength)
  if (header.length < 30 || h.getUint32(0, true) !== LOCAL_SIGNATURE) throw new Error("This zip is damaged")
  const start = entry.headerOffset + 30 + h.getUint16(26, true) + h.getUint16(28, true)
  const data = await readAt(start, entry.compressedBytes)
  if (data.length !== entry.compressedBytes) throw new Error("This zip is cut short")
  if (entry.method === 0) return data
  if (entry.method === 8) {
    const out = inflateSync(data, { out: new Uint8Array(entry.bytes) })
    if (out.length !== entry.bytes) throw new Error("This zip is damaged")
    return out
  }
  throw new Error("This zip uses a kind of compression that can't be read here")
}

/** A ReadAt over bytes already in memory. */
export function readAtBytes(bytes: Uint8Array): ReadAt {
  return async (offset, length) => bytes.subarray(offset, offset + length)
}
