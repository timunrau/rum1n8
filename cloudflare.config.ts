import { defineConfig } from 'cf/config'

export default defineConfig({
  worker: {
    name: 'rum1n8-site',
    compatibilityDate: '2026-12-21',
    domains: ['ruminatebiblememory.com'],
    workersDev: false,
  },
})
