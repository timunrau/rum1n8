import { bindings, defineConfig, triggers } from 'cf/config'

export default defineConfig({
  worker: ({ mode }) => ({
    name: 'rum1n8-app',
    entrypoint: './worker.js',
    compatibilityDate: '2026-12-21',
    workersDev: mode === 'staging',
    previewUrls: false,
    assets: {
      htmlHandling: 'none',
      runWorkerFirst: ['/app/index.html'],
    },
    env: { ASSETS: bindings.assets() },
    triggers: mode === 'staging' ? [] : [
      triggers.fetch({ pattern: 'rum1n8.unrau.xyz/*', zone: 'unrau.xyz' }),
    ],
  }),
})
