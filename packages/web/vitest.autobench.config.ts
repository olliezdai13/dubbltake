import { defineConfig } from 'vitest/config'

/** The Node benchmark (src/scene-editor/auto/bench/autobench.run.ts). Run with `npm run autobench`; see that file. */
export default defineConfig({
  test: {
    include: ['src/**/*.run.ts'],
    environment: 'node',
    testTimeout: 3_600_000,
  },
})
