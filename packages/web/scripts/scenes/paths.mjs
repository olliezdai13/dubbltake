/**
 * Where a starter pack build goes: `.starter-pack/` at the repo root,
 * git-ignored. `npm run scenes:build` writes it, `npm run scenes:upload`
 * reads it, and the dev server serves it at /dev-scenes (vite.config.ts).
 */

import { fileURLToPath } from "node:url"

export const STARTER_PACK_DIR = fileURLToPath(new URL("../../../../.starter-pack/", import.meta.url))
