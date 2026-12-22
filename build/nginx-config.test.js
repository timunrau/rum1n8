import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const app = readFileSync(new URL('../nginx.app.conf.template', import.meta.url), 'utf8')

describe('app Nginx boundary', () => {
  it('keeps the SPA fallback scoped to app routes', () => {
    expect(app).toMatch(/location = \/app\/ \{[\s\S]*try_files \/app\/index\.html =404;/)
    expect(app).toMatch(/location \/app\/ \{[\s\S]*try_files \$uri \$uri\/ \/app\/index\.html;/)
    expect(app).toMatch(/location = \/app\/index\.html \{[\s\S]*\$request_uri[\s\S]*return 301 \/app\/\$is_args\$args;/)
    expect(app).toMatch(/location \/ \{[\s\S]*try_files \$uri \$uri\/ =404;/)
  })

  it('keeps required PWA, OAuth, and TWA endpoints in the static frontend', () => {
    for (const endpoint of [
      '/sw.js',
      '/registerSW.js',
      '/manifest.webmanifest',
      '/gdrive-callback.html',
      '/.well-known/assetlinks.json',
    ]) {
      expect(app).toContain(endpoint)
    }
    expect(app).not.toContain('/api/webdav')
    expect(app).not.toContain('proxy_pass')
  })

  it('redirects every old public route with its query string', () => {
    for (const route of [
      '/',
      '/index.html',
      '/home',
      '/about',
      '/memorization-is-a-spiritual-life-hack',
      '/tips-for-memorizing-scripture',
      '/import/biblememory',
      '/privacy',
      '/privacy.html',
    ]) {
      expect(app).toContain(`location = ${route} {`)
    }
    expect(app.match(/\$is_args\$args/g)?.length).toBeGreaterThanOrEqual(9)
  })

  it('preserves legacy root app-navigation queries', () => {
    expect(app).toContain('~*(^|&)(view|collection|verse|mode)(=|&|$) 1;')
    expect(app.match(/return 301 \/app\/\$is_args\$args;/g)?.length).toBeGreaterThanOrEqual(3)
  })
})
