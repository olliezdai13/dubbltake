/**
 * Hands bytes to the browser as a download. Everything stays local: the
 * browser writes the file straight from memory.
 */

import { DUBBL_EXTENSION, packDubbl, type ScenePackage } from "@dubbltake/shared"
import { fileBaseName } from "./file-name"

/** Long enough for the slowest browser to start reading the file before its URL goes. */
const REVOKE_AFTER_MS = 60_000

/**
 * A download link, clicked: works in every browser, including those
 * without showSaveFilePicker (Safari, Firefox, phones).
 */
export function saveFile(bytes: Uint8Array, fileName: string, type: string): void {
  const link = document.createElement("a")
  link.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type }))
  link.download = fileName
  link.click()
  // Safari reads the file after click() returns, so revoking straight away can break the download.
  const url = link.href
  window.setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS)
}

/** .dubbl files are zips. */
export function saveDubbl(bytes: Uint8Array, baseName: string): string {
  const fileName = baseName + DUBBL_EXTENSION
  saveFile(bytes, fileName, "application/zip")
  return fileName
}

/**
 * Saves a scene as a .dubbl. Its manifest bytes are kept exactly, so the
 * saved file has the same scene hash as the one it came from.
 */
export function saveScenePackage(pkg: ScenePackage, baseName = fileBaseName(pkg.manifest.title, pkg.manifest.id)): string {
  return saveDubbl(packDubbl(pkg), baseName)
}
