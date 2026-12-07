/**
 * This browser's scene library: opened once per visit and shared by everything
 * that needs it. Every tab of the site shares one library, kept in step over a
 * BroadcastChannel.
 *
 * In development, `?lib=<name>` in the URL opens a separate library, so two
 * tabs can play as two players with libraries of their own.
 */

import { MemoryLibraryStorage, P2P_DELIVERY, qualityOf, SceneLibrary, type ScenePackage, type VideoQualityId } from "@dubbltake/shared"
import { readVideoSource } from "../scene-editor/convert-media"
import { BrowserLibraryStorage } from "./browser-storage"

/** The library's name: its IndexedDB database and OPFS folder. */
export function libraryName(): string {
  const base = "dubbltake-library"
  if (!import.meta.env.DEV || typeof window === "undefined") return base
  const suffix = new URLSearchParams(window.location.search).get("lib")?.replace(/[^a-z0-9-]/gi, "")
  return suffix ? `${base}-${suffix}` : base
}

let opening: Promise<SceneLibrary> | null = null

/** The library, opened on first use. Never rejects: without any storage it lives in memory for the visit. */
export function openLibrary(): Promise<SceneLibrary> {
  opening ??= open()
  return opening
}

async function open(): Promise<SceneLibrary> {
  let library: SceneLibrary
  let name = ""
  try {
    name = libraryName()
    library = await SceneLibrary.open(await BrowserLibraryStorage.open(name))
  } catch (error) {
    console.warn("[library] No browser storage, so scenes last this visit only:", error)
    return SceneLibrary.open(new MemoryLibraryStorage())
  }
  keepTabsInStep(library, name)
  return library
}

function keepTabsInStep(library: SceneLibrary, name: string): void {
  if (typeof BroadcastChannel === "undefined") return
  const channel = new BroadcastChannel(name)
  let fromOtherTab = false
  library.subscribe(() => {
    if (!fromOtherTab) channel.postMessage("changed")
  })
  channel.onmessage = () => {
    fromOtherTab = true
    void library.reload().finally(() => (fromOtherTab = false))
  }
}

let persistAsked = false

/**
 * Asks the browser not to clear the library when it's short of space. Only
 * once a scene is first kept, not on page load: Firefox asks the player.
 */
export function askToKeepStorage(): void {
  if (persistAsked) return
  persistAsked = true
  void navigator.storage?.persist?.().catch(() => false)
}

/** How much the site may still store, if the browser says. */
export async function storageLeft(): Promise<number | null> {
  try {
    const estimate = await navigator.storage?.estimate?.()
    if (!estimate?.quota || estimate.usage === undefined) return null
    return Math.max(0, estimate.quota - estimate.usage)
  } catch {
    return null
  }
}

/** Reading a video's quality never holds up keeping it longer than this. */
const QUALITY_TIMEOUT_MS = 4000

/** A scene's video quality, read from its video. Null if it can't be read in time. */
export async function sceneQuality(pkg: ScenePackage): Promise<VideoQualityId | null> {
  const bytes = pkg.files.get(pkg.manifest.media.original.sha256)
  if (!bytes) return null
  const timeout = new Promise<null>((resolve) => globalThis.setTimeout(() => resolve(null), QUALITY_TIMEOUT_MS))
  const read = readVideoSource(bytes).then(
    (source) => qualityOf(source, P2P_DELIVERY),
    () => null,
  )
  return Promise.race([read, timeout])
}
