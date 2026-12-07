import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import react from '@vitejs/plugin-react'
import { defaultClientConditions, defineConfig, type Plugin } from 'vite'
import { STARTER_PACK_DIR } from './scripts/scenes/paths.mjs'

/**
 * Cross-origin isolation, so the scene editor's voice and speech models can
 * use WebAssembly threads. "credentialless" still lets the page load
 * cross-origin files without credentials (the models on Hugging Face). The
 * same headers are set for the deployed site in public/_headers.
 */
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'credentialless',
}

/** The live starter scenes host, which `/dev-scenes` falls back to. Keep in step with src/starter/scenes-host.ts. */
const LIVE_SCENES_URL = 'https://scenes.dubbltake.io'

/**
 * Starter scenes in development, at /dev-scenes (src/starter/scenes-host.ts
 * points the app there in dev):
 *
 * - With a local build in `.starter-pack/` (from `npm run scenes:build`),
 *   it serves that, laid out like the scenes host, so a starter pack can be
 *   played before it's uploaded.
 * - Without one, it redirects to the live scenes host, so a fresh clone
 *   has starter scenes with no setup.
 *
 * Which one is checked on every request, so a build made while the server
 * runs is picked up on reload. Dev server only; only the catalog and files
 * named by a hash are served.
 */
function devScenes(liveUrl: string): Plugin {
  const servable = /^\/(files\/[0-9a-f]{64}|catalog\/v1\.json)$/
  const hasLocalBuild = () => existsSync(join(STARTER_PACK_DIR, 'catalog/v1.json'))
  return {
    name: 'dev-scenes',
    apply: 'serve',
    configureServer(server) {
      server.httpServer?.once('listening', () => {
        const source = hasLocalBuild() ? 'the local build in .starter-pack/' : `${liveUrl} (no local build)`
        server.config.logger.info(`  Starter scenes: ${source}`)
      })
      server.middlewares.use('/dev-scenes', (req, res) => {
        const path = (req.url ?? '').split('?')[0]
        if (!servable.test(path) || (req.method !== 'GET' && req.method !== 'HEAD')) {
          res.statusCode = 404
          res.end()
          return
        }
        if (!hasLocalBuild()) {
          res.statusCode = 302
          res.setHeader('Location', liveUrl + path)
          res.end()
          return
        }
        readFile(join(STARTER_PACK_DIR, path.slice(1))).then(
          (bytes) => {
            res.setHeader('Content-Type', path.endsWith('.json') ? 'application/json' : 'application/octet-stream')
            res.setHeader('Content-Length', bytes.length)
            res.end(req.method === 'HEAD' ? undefined : bytes)
          },
          () => {
            res.statusCode = 404
            res.end()
          },
        )
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), devScenes(LIVE_SCENES_URL)],
  // ONNX Runtime's build that fetches its WebAssembly at run time (from jsDelivr, set by transformers.js)
  // instead of bundling a 27 MB file, which is over Cloudflare's per-file limit.
  resolve: { conditions: ['onnxruntime-web-use-extern-wasm', ...defaultClientConditions] },
  // The scene editor's worker loads its models with dynamic imports, which need an ES module worker.
  worker: { format: 'es' },
  server: { headers: isolation },
  preview: { headers: isolation },
})
