/**
 * Loads @dubbltake/shared's TypeScript source in Node, through Vite (the
 * package has no build step), for the scenes:build and scenes:upload scripts.
 */

import { fileURLToPath } from "node:url"
import { runnerImport } from "vite"

export const REPO_ROOT = fileURLToPath(new URL("../../../../", import.meta.url))

export async function loadShared() {
  const entry = fileURLToPath(new URL("../../../shared/src/index.ts", import.meta.url))
  const { module } = await runnerImport(entry, { configFile: false, logLevel: "error" })
  return module
}

/** Prints a failure as one line rather than a stack trace, and exits. */
export function exitOnError() {
  process.on("uncaughtException", (e) => {
    console.error(`Error: ${e instanceof Error ? e.message : e}`)
    process.exit(1)
  })
}
