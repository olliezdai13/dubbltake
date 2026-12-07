/**
 * npm run scenes:build -- <list.json> [--out <dir>]
 *
 * Turns a list of.dubbl files into what goes on the starter scenes host:
 * `files/<sha256>` for every manifest and media file, and `catalog/v1.json`
 * listing the scenes in the list's order. Each scene is opened and checked with
 * the game's own code, and one without a rights record is refused.
 *
 * The list lives outside the repo, with the scene files:
 *   { "scenes": [ { "file": "harbour.dubbl", "addedAt": "2026-11-25" }, "lighthouse.dubbl" ] }
 * Paths are relative to the list. addedAt defaults to the date already in the
 * output's catalog for that scene id, or else today.
 *
 * Writes to .starter-pack/ by default, which the dev server serves at
 * /dev-scenes, so a build can be played before it's uploaded. Files already
 * there are kept, so an older version a game still uses is too.
 */

import { existsSync } from "node:fs"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { STARTER_PACK_DIR } from "./paths.mjs"
import { exitOnError, loadShared } from "./shared.mjs"

exitOnError()

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { out: { type: "string", default: STARTER_PACK_DIR } },
})
if (positionals.length !== 1) {
  console.error("Usage: npm run scenes:build -- <list.json> [--out <dir>]")
  process.exit(1)
}

const shared = await loadShared()
const listPath = resolve(positionals[0])
const out = resolve(values.out)
const list = JSON.parse(await readFile(listPath, "utf8"))
if (!Array.isArray(list.scenes)) throw new Error(`${listPath} needs a "scenes" array`)

const today = new Date().toISOString().slice(0, 10)
const previous = await previousDates(join(out, shared.CATALOG_PATH))

const inputs = []
for (const item of list.scenes) {
  const file = typeof item === "string" ? item : item.file
  const path = resolve(dirname(listPath), file)
  let pkg
  try {
    pkg = await shared.unpackDubbl(new Uint8Array(await readFile(path)))
  } catch (e) {
    throw new Error(`${file}: ${e instanceof Error ? e.message : e}`)
  }
  const addedAt = (typeof item === "object" && item.addedAt) || previous.get(pkg.manifest.id) || today
  inputs.push({ pkg, addedAt, file })
}

const { files, catalog } = shared.buildStarterPack(inputs)

await mkdir(join(out, "files"), { recursive: true })
let written = 0
for (const [sha256, { bytes }] of files) {
  const path = join(out, "files", sha256)
  if (existsSync(path)) continue
  await writeFile(path, bytes)
  written += 1
}
await mkdir(dirname(join(out, shared.CATALOG_PATH)), { recursive: true })
await writeFile(join(out, shared.CATALOG_PATH), JSON.stringify(catalog, null, 2) + "\n")

for (const [i, s] of catalog.scenes.entries()) {
  const mb = (s.bytes / 1e6).toFixed(1)
  console.log(`${i + 1}. ${s.title} (${s.id}): ${(s.durationMs / 1000).toFixed(0)} s, ${s.roles} roles, ${s.lines} lines, ${mb} MB, ${s.licence}, added ${s.addedAt}`)
}
console.log(`\n${catalog.scenes.length} scenes, ${files.size} files (${written} new) in ${out}`)

/** The addedAt of each scene id in an earlier build's catalog, so rebuilding keeps them. */
async function previousDates(catalogPath) {
  if (!existsSync(catalogPath)) return new Map()
  const old = shared.parseCatalog(JSON.parse(await readFile(catalogPath, "utf8")))
  return new Map(old.scenes.map((s) => [s.id, s.addedAt]))
}
