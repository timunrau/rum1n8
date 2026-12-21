import { defineConfig } from 'cf/config'

const attachCustomDomain = process.env.CF_SITE_ATTACH_DOMAIN === 'true'

export default defineConfig({
  worker: {
    name: 'rum1n8-site',
    compatibilityDate: '2026-12-21',
    ...(attachCustomDomain
      ? { domains: ['ruminatebiblememory.com'] }
      : { workersDev: true }),
  },
})
