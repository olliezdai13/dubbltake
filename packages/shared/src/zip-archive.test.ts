import { strFromU8, strToU8, zipSync } from "fflate"
import { describe, expect, it } from "vitest"
import { concatChunks, readAtBytes, readZipDirectory, readZipEntry, ZipWriter, zipSize } from "./zip-archive.js"

function writeZip(files: Record<string, string>): Uint8Array {
  const chunks: Uint8Array[] = []
  const zip = new ZipWriter((c) => chunks.push(c))
  for (const [name, text] of Object.entries(files)) zip.entry(name)(strToU8(text), true)
  zip.end()
  return concatChunks(chunks)
}

describe("ZipWriter", () => {
  it("is exactly as big as zipSize says", () => {
    const files = { "a.dubbl": "hello", "b c.dubbl": "", "ü.txt": "x".repeat(1000) }
    expect(writeZip(files).length).toBe(zipSize(Object.entries(files).map(([name, t]) => ({ name, bytes: strToU8(t).length }))))
  })
})

describe("reading zips one entry at a time", () => {
  it("reads back what ZipWriter wrote", async () => {
    const zip = writeZip({ "one.dubbl": "first", "two.dubbl": "second scene" })
    const read = readAtBytes(zip)
    const entries = await readZipDirectory(zip.length, read)
    expect(entries.map((e) => e.name)).toEqual(["one.dubbl", "two.dubbl"])
    expect(strFromU8(await readZipEntry(entries[1], read, 1000))).toBe("second scene")
  })

  it("reads deflated zips made by other tools, in folders", async () => {
    const zip = zipSync({ "My scenes": { "a.dubbl": strToU8("aaaaaaaaaaaaaaaaaaaaaaaaa") } }, { level: 9 })
    const read = readAtBytes(zip)
    const entries = await readZipDirectory(zip.length, read)
    const entry = entries.find((e) => e.name.endsWith("a.dubbl"))!
    expect(entry.method).toBe(8)
    expect(strFromU8(await readZipEntry(entry, read, 1000))).toBe("aaaaaaaaaaaaaaaaaaaaaaaaa")
  })

  it("refuses an entry past the limit before reading it", async () => {
    const zip = writeZip({ "big.dubbl": "0123456789" })
    const read = readAtBytes(zip)
    const [entry] = await readZipDirectory(zip.length, read)
    await expect(readZipEntry(entry, read, 5)).rejects.toThrow(/limit/)
  })

  it("says plainly when something isn't a zip", async () => {
    const junk = strToU8("not a zip at all, just some text that goes on for a while")
    await expect(readZipDirectory(junk.length, readAtBytes(junk))).rejects.toThrow(/isn't a zip/)
  })
})
