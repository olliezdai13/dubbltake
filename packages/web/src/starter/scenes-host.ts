/**
 * Where starter scenes live: the starter scenes host, an R2 bucket on its own
 * subdomain. Every file is at `files/<sha256>`, and the catalog at
 * CATALOG_PATH.
 *
 * VITE_SCENES_URL overrides it, for a fork with its own host. In dev it
 * defaults to `/dev-scenes`, which the dev server serves from a local
 * starter pack build in `.starter-pack/` if there is one, and otherwise
 * redirects to PRODUCTION_URL (vite.config.ts).
 */

import { CATALOG_PATH } from "@dubbltake/shared"

/** Keep in step with LIVE_SCENES_URL in vite.config.ts. */
const PRODUCTION_URL = "https://scenes.dubbltake.io"
const DEV_URL = "/dev-scenes"

function configured(): string {
  const url = (import.meta.env.VITE_SCENES_URL as string | undefined)?.trim()
  return url || (import.meta.env.DEV ? DEV_URL : PRODUCTION_URL)
}

/** The starter scenes host's base URL, without a trailing slash. */
export const SCENES_URL = configured().replace(/\/+$/, "")

export function fileUrl(base: string, sha256: string): string {
  return `${base}/files/${sha256}`
}

export function catalogUrl(base: string): string {
  return `${base}/${CATALOG_PATH}`
}
