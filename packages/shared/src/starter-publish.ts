/**
 * Publishing the starter pack: what goes on the starter scenes host for a list
 * of scenes. Used by the `scenes:build` and `scenes:upload` scripts; kept here,
 * free of Node and Cloudflare, so it can be tested. Not part of the game.
 *
 * Every file is named by its hash and never changes, so it's cached for a year;
 * only the catalog changes, so it's cached for minutes.
 */

import { catalogEntry, CATALOG_FORMAT_VERSION, parseCatalog, type Catalog } from "./catalog.js"
import { sceneFiles, type SceneManifest } from "./scene.js"
import type { ScenePackage } from "./scene-package.js"

export const FILE_CACHE_CONTROL = "public, max-age=31536000, immutable"
export const CATALOG_CACHE_CONTROL = "public, max-age=300"
export const MANIFEST_CONTENT_TYPE = "application/json"
export const CATALOG_CONTENT_TYPE = "application/json"

export interface StarterSceneInput {
  pkg: ScenePackage
  /** ISO date it was first published. */
  addedAt: string
  /** Where it was read from, to name it in errors. Defaults to its title. */
  file?: string
}

export interface PublishedFile {
  bytes: Uint8Array
  contentType: string
}

export interface StarterPackBuild {
  /** Every file to host, by sha256 (manifests by their scene hash). */
  files: Map<string, PublishedFile>
  catalog: Catalog
}

/** Each of a scene's files, by sha256, with the type to serve it as. */
export function sceneFileTypes(sceneHash: string, manifest: SceneManifest): Map<string, string> {
  const types = new Map([[sceneHash, MANIFEST_CONTENT_TYPE]])
  for (const file of sceneFiles(manifest)) types.set(file.sha256, file.type)
  return types
}

/**
 * The files and catalog for these scenes, in this order. Throws for a
 * scene that can't be published (no rights record or no thumbnail), the
 * same scene twice, or two scenes with the same id: two versions of one
 * scene, or different scenes that were given the same id.
 */
export function buildStarterPack(scenes: readonly StarterSceneInput[]): StarterPackBuild {
  const files = new Map<string, PublishedFile>()
  const entries = []
  const ids = new Map<string, string>()
  for (const { pkg, addedAt, file = `"${pkg.manifest.title}"` } of scenes) {
    if (!pkg.manifest.thumbnail) throw new Error(`"${pkg.manifest.title}" has no thumbnail: open it in the scene editor and export it again`)
    const entry = catalogEntry(pkg, addedAt)
    const other = ids.get(entry.id)
    if (other !== undefined) {
      throw new Error(`${other} and ${file} both have the id "${entry.id}": list only one version of a scene, and give a different scene its own id`)
    }
    ids.set(entry.id, file)
    entries.push(entry)

    const types = sceneFileTypes(pkg.sceneHash, pkg.manifest)
    files.set(pkg.sceneHash, { bytes: pkg.manifestBytes, contentType: MANIFEST_CONTENT_TYPE })
    for (const [sha256, bytes] of pkg.files) files.set(sha256, { bytes, contentType: types.get(sha256)! })
  }
  const catalog: Catalog = { formatVersion: CATALOG_FORMAT_VERSION, scenes: entries }
  // What players will read back must be every scene listed, nothing left out.
  if (parseCatalog(JSON.parse(JSON.stringify(catalog))).scenes.length !== entries.length) {
    throw new Error("The catalog doesn't read back whole")
  }
  return { files, catalog }
}
