/**
 * npm run scenes:upload -- [<dir>] [--dry-run]
 *
 * Uploads a scenes:build output (.starter-pack/ by default) to the starter
 * scenes host's R2 bucket with wrangler, using your Cloudflare login (`npx
 * wrangler login` once).
 *
 * Each file the catalog needs goes up only if the public host doesn't have it
 * yet, typed and cached for a year (files never change). The catalog goes up
 * last, so players never see a scene whose files aren't all there yet. Nothing
 * is ever deleted: old files keep games that use them working.
 *
 * --dry-run checks everything and says what it would upload, without uploading.
 * SCENES_BUCKET and SCENES_URL override the bucket and host.
 */

import { spawnSync } from "node:child_process"
import { readFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { STARTER_PACK_DIR } from "./paths.mjs"
import { exitOnError, loadShared, REPO_ROOT } from "./shared.mjs"

exitOnError()

const BUCKET = process.env.SCENES_BUCKET || "dubbltake-scenes"
const PUBLIC_URL = (process.env.SCENES_URL || "https://scenes.dubbltake.io").replace(/\/+$/, "")

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { "dry-run": { type: "boolean", default: false } },
})
const dir = resolve(positionals[0] ?? STARTER_PACK_DIR)
const dryRun = values["dry-run"]
const shared = await loadShared()

// Check everything before uploading anything.
const catalogPath = join(dir, shared.CATALOG_PATH)
const catalogText = await readFile(catalogPath, "utf8")
const raw = JSON.parse(catalogText)
const catalog = shared.parseCatalog(raw)
if (catalog.scenes.length !== raw.scenes.length) throw new Error(`${catalogPath} has entries players would leave out`)

/** Every file the catalog needs, by sha256, with its type, each checked against its name. */
const needed = new Map()
for (const scene of catalog.scenes) {
  const manifestBytes = await readChecked(scene.sceneHash)
  const manifest = shared.parseSceneManifest(JSON.parse(new TextDecoder().decode(manifestBytes)))
  if (!manifest.rights) throw new Error(`${scene.title} has no rights record`)
  for (const [sha256, contentType] of shared.sceneFileTypes(scene.sceneHash, manifest)) {
    if (sha256 !== scene.sceneHash) await readChecked(sha256)
    needed.set(sha256, contentType)
  }
}

const missing = []
for (const [sha256, contentType] of needed) {
  const response = await fetch(`${PUBLIC_URL}/files/${sha256}`, { method: "HEAD" })
  if (response.ok) continue
  if (response.status !== 404) throw new Error(`${PUBLIC_URL} answered ${response.status} for ${sha256}`)
  missing.push({ sha256, contentType })
}

console.log(`${catalog.scenes.length} scenes, ${needed.size} files: ${needed.size - missing.length} already on ${PUBLIC_URL}, ${missing.length} to upload, then the catalog.`)
if (dryRun) {
  for (const { sha256, contentType } of missing) console.log(`  would upload files/${sha256} (${contentType})`)
  console.log(`  would upload ${shared.CATALOG_PATH}`)
  process.exit(0)
}

for (const [i, { sha256, contentType }] of missing.entries()) {
  console.log(`[${i + 1}/${missing.length}] files/${sha256}`)
  put(`files/${sha256}`, join(dir, "files", sha256), contentType, shared.FILE_CACHE_CONTROL)
}
console.log(shared.CATALOG_PATH)
put(shared.CATALOG_PATH, catalogPath, shared.CATALOG_CONTENT_TYPE, shared.CATALOG_CACHE_CONTROL)
console.log(`Done. Players see the new catalog within ${shared.CATALOG_CACHE_CONTROL.match(/max-age=(\d+)/)[1] / 60} minutes.`)

/** A file from the build, refusing one whose bytes don't match its name. */
async function readChecked(sha256) {
  const bytes = new Uint8Array(await readFile(join(dir, "files", sha256)))
  if ((await shared.sha256Hex(bytes)) !== sha256) throw new Error(`files/${sha256} doesn't match its name`)
  return bytes
}

function put(key, file, contentType, cacheControl) {
  const result = spawnSync(
    "npx",
    ["wrangler", "r2", "object", "put", `${BUCKET}/${key}`, "--remote", "--file", file, "--content-type", contentType, "--cache-control", cacheControl],
    { cwd: REPO_ROOT, stdio: "inherit" },
  )
  if (result.status !== 0) throw new Error(`Uploading ${key} failed`)
}
