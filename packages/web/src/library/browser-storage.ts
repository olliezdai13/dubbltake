/**
 * Where the scene library keeps its bytes in the browser: records in IndexedDB,
 * files in OPFS where the page can write it, else in IndexedDB too. Nothing
 * here ever leaves the browser.
 */

import { LibraryFullError, type LibraryRecord, type LibraryStorage } from "@dubbltake/shared"

/** Bumped when stores are added. Upgrades only ever add. */
const DB_VERSION = 1
const RECORDS = "scenes"
const FILES = "files"

/** The browser's out-of-space error, as the library's. */
function translate(error: unknown): unknown {
  if (error instanceof DOMException && (error.name === "QuotaExceededError" || error.code === 22)) return new LibraryFullError()
  return error
}

/** Runs `work` in a transaction and resolves once it has committed (or rejects if it didn't). */
function transact<T>(db: IDBDatabase, store: string, mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode)
    const req = work(tx.objectStore(store))
    tx.oncomplete = () => resolve(req.result)
    tx.onabort = () => reject(translate(tx.error ?? req.error))
    tx.onerror = () => reject(translate(tx.error ?? req.error))
  })
}

export function openDatabase(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(RECORDS)) db.createObjectStore(RECORDS, { keyPath: "sceneHash" })
      if (!db.objectStoreNames.contains(FILES)) db.createObjectStore(FILES)
    }
    req.onsuccess = () => {
      const db = req.result
      // Another tab upgrading closes this one's connection, so it can.
      db.onversionchange = () => db.close()
      resolve(db)
    }
    req.onerror = () => reject(req.error)
    req.onblocked = () => reject(new Error("The library is being upgraded in another tab"))
  })
}

/** Files by sha256. */
interface FileStore {
  list(): Promise<string[]>
  read(sha256: string): Promise<Uint8Array | undefined>
  readRange(sha256: string, offset: number, length: number): Promise<Uint8Array | undefined>
  write(sha256: string, bytes: Uint8Array): Promise<void>
  remove(sha256: string): Promise<void>
}

class IdbFiles implements FileStore {
  private readonly db: IDBDatabase
  constructor(db: IDBDatabase) {
    this.db = db
  }
  async list(): Promise<string[]> {
    const keys = await transact(this.db, FILES, "readonly", (s) => s.getAllKeys())
    return keys.map(String)
  }
  async read(sha256: string): Promise<Uint8Array | undefined> {
    const value: unknown = await transact(this.db, FILES, "readonly", (s) => s.get(sha256))
    return value instanceof Uint8Array ? value : value instanceof ArrayBuffer ? new Uint8Array(value) : undefined
  }
  async readRange(sha256: string, offset: number, length: number): Promise<Uint8Array | undefined> {
    return (await this.read(sha256))?.subarray(offset, offset + length)
  }
  async write(sha256: string, bytes: Uint8Array): Promise<void> {
    await transact(this.db, FILES, "readwrite", (s) => s.put(bytes, sha256))
  }
  async remove(sha256: string): Promise<void> {
    await transact(this.db, FILES, "readwrite", (s) => s.delete(sha256))
  }
}

/** The parts of the OPFS API used here, typed narrowly so older DOM typings don't matter. */
interface Dir {
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FileHandle>
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<Dir>
  removeEntry(name: string): Promise<void>
  keys(): AsyncIterable<string>
}
interface FileHandle {
  getFile(): Promise<File>
  createWritable(): Promise<{ write(data: BufferSource): Promise<void>; close(): Promise<void>; abort(): Promise<void> }>
}

class OpfsFiles implements FileStore {
  private readonly dir: Dir
  constructor(dir: Dir) {
    this.dir = dir
  }
  async list(): Promise<string[]> {
    const names: string[] = []
    for await (const name of this.dir.keys()) if (/^[0-9a-f]{64}$/.test(name)) names.push(name)
    return names
  }
  private async file(sha256: string): Promise<File | undefined> {
    try {
      return await (await this.dir.getFileHandle(sha256)).getFile()
    } catch {
      return undefined
    }
  }
  async read(sha256: string): Promise<Uint8Array | undefined> {
    const file = await this.file(sha256)
    return file && new Uint8Array(await file.arrayBuffer())
  }
  async readRange(sha256: string, offset: number, length: number): Promise<Uint8Array | undefined> {
    const file = await this.file(sha256)
    return file && new Uint8Array(await file.slice(offset, offset + length).arrayBuffer())
  }
  async write(sha256: string, bytes: Uint8Array): Promise<void> {
    // Written to the side and swapped in on close, so a half-written file is never seen.
    const handle = await this.dir.getFileHandle(sha256, { create: true })
    const writable = await handle.createWritable()
    try {
      await writable.write(bytes as BufferSource)
      await writable.close()
    } catch (error) {
      await writable.abort().catch(() => {})
      await this.dir.removeEntry(sha256).catch(() => {})
      throw translate(error)
    }
  }
  async remove(sha256: string): Promise<void> {
    await this.dir.removeEntry(sha256).catch(() => {})
  }
}

export class BrowserLibraryStorage implements LibraryStorage {
  readonly kind: "opfs" | "indexeddb"
  private readonly db: IDBDatabase
  private readonly files: FileStore

  private constructor(db: IDBDatabase, files: FileStore, kind: "opfs" | "indexeddb") {
    this.db = db
    this.files = files
    this.kind = kind
  }

  /** Opens the library's storage, OPFS for files where it works. Rejects if IndexedDB isn't there (some private windows). */
  static async open(name: string): Promise<BrowserLibraryStorage> {
    const db = await openDatabase(name)
    const dir = await opfsFolder(name)
    return dir ? new BrowserLibraryStorage(db, new OpfsFiles(dir), "opfs") : new BrowserLibraryStorage(db, new IdbFiles(db), "indexeddb")
  }

  async listRecords(): Promise<LibraryRecord[]> {
    return (await transact(this.db, RECORDS, "readonly", (s) => s.getAll())) as LibraryRecord[]
  }
  async putRecord(record: LibraryRecord): Promise<void> {
    await transact(this.db, RECORDS, "readwrite", (s) => s.put(record))
  }
  async deleteRecord(sceneHash: string): Promise<void> {
    await transact(this.db, RECORDS, "readwrite", (s) => s.delete(sceneHash))
  }
  listFiles(): Promise<string[]> {
    return this.files.list()
  }
  readFile(sha256: string): Promise<Uint8Array | undefined> {
    return this.files.read(sha256)
  }
  readFileRange(sha256: string, offset: number, length: number): Promise<Uint8Array | undefined> {
    return this.files.readRange(sha256, offset, length)
  }
  writeFile(sha256: string, bytes: Uint8Array): Promise<void> {
    return this.files.write(sha256, bytes)
  }
  deleteFile(sha256: string): Promise<void> {
    return this.files.remove(sha256)
  }
}

/**
 * The library's OPFS folder, if this browser lets the page write files
 * there (createWritable: Chrome, Firefox, Safari 26+). Null otherwise, or
 * where OPFS refuses (Firefox private windows).
 */
export async function opfsFolder(name: string): Promise<Dir | null> {
  try {
    if (typeof FileSystemFileHandle === "undefined" || !("createWritable" in FileSystemFileHandle.prototype)) return null
    const root = (await navigator.storage.getDirectory()) as unknown as Dir
    const library = await root.getDirectoryHandle(name, { create: true })
    return await library.getDirectoryHandle("files", { create: true })
  } catch {
    return null
  }
}

/** A temporary OPFS file to stream a big download into, if the browser allows: kept off memory. */
export async function opfsScratchFile(name: string): Promise<{ handle: FileHandle; remove: () => Promise<void> } | null> {
  try {
    if (typeof FileSystemFileHandle === "undefined" || !("createWritable" in FileSystemFileHandle.prototype)) return null
    const root = (await navigator.storage.getDirectory()) as unknown as Dir
    const dir = await root.getDirectoryHandle("exports", { create: true })
    const handle = await dir.getFileHandle(name, { create: true })
    return { handle, remove: () => dir.removeEntry(name).catch(() => {}) }
  } catch {
    return null
  }
}
