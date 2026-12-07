/**
 * Turns files a player picks or drops into scenes to bring into the
 * library: each .dubbl, and each .dubbl inside a .zip (what Export all
 * makes, or one zipped by hand). A zip is read one entry at a time from
 * its directory, so a big one is never in memory at once.
 */

import { DUBBL_EXTENSION, readZipDirectory, readZipEntry, SCENE_LIMITS, unpackDubbl, type ImportItem, type ReadAt } from "@dubbltake/shared"

const ZIP_EXTENSION = ".zip"
/** A .dubbl's headroom over the media limit, as unpackDubbl allows. */
const MAX_DUBBL_BYTES = SCENE_LIMITS.maxTotalBytes + 1024 * 1024

export function isSceneFile(file: { name: string }): boolean {
  const name = file.name.toLowerCase()
  return name.endsWith(DUBBL_EXTENSION) || name.endsWith(ZIP_EXTENSION)
}

/** What the file picker takes. */
export const SCENE_FILE_ACCEPT = `${DUBBL_EXTENSION},${ZIP_EXTENSION},application/zip`

function readAtFile(file: Blob): ReadAt {
  return async (offset, length) => new Uint8Array(await file.slice(offset, offset + length).arrayBuffer())
}

/** Every scene in these files, in order. A zip that can't be read is one failing item. */
export async function* sceneItems(files: readonly File[]): AsyncGenerator<ImportItem> {
  for (const file of files) {
    if (file.name.toLowerCase().endsWith(DUBBL_EXTENSION)) {
      yield { name: file.name, load: async () => unpackDubbl(new Uint8Array(await file.arrayBuffer())) }
      continue
    }
    if (!file.name.toLowerCase().endsWith(ZIP_EXTENSION)) continue
    const read = readAtFile(file)
    let entries
    try {
      entries = await readZipDirectory(file.size, read)
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      yield { name: file.name, load: () => Promise.reject(new Error(reason)) }
      continue
    }
    const scenes = entries.filter((e) => e.name.toLowerCase().endsWith(DUBBL_EXTENSION) && !e.name.startsWith("__MACOSX/") && !e.name.split("/").pop()!.startsWith("._"))
    if (scenes.length === 0) {
      yield { name: file.name, load: () => Promise.reject(new Error(`there are no ${DUBBL_EXTENSION} files in it`)) }
      continue
    }
    for (const entry of scenes) {
      const name = entry.name.split("/").pop()!
      yield { name, load: async () => unpackDubbl(await readZipEntry(entry, read, MAX_DUBBL_BYTES)) }
    }
  }
}
