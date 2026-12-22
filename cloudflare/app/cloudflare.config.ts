import { bindings, defineConfig } from 'cf/config'

export default defineConfig({
  worker: ({ mode }) => ({
    name: 'rum1n8-app',
    entrypoint: './worker.js',
    compatibilityDate: '2026-12-21',
    compatibilityFlags: ['global_fetch_strictly_public'],
    workersDev: mode === 'staging',
    previewUrls: false,
    domains: mode === 'staging' ? [] : ['rum1n8.unrau.xyz', 'bible-memory.unrau.xyz'],
    assets: {
      htmlHandling: 'none',
      runWorkerFirst: ['/app/index.html'],
    },
    env: { ASSETS: bindings.assets() },
  }),
})
