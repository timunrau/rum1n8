import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const [assetsDirectory, origin = 'https://rum1n8.unrau.xyz'] = process.argv.slice(2)
assert(assetsDirectory, 'Pass the directory containing the deployed app assets.')

async function request(path, options) {
  return fetch(new URL(path, origin), {
    redirect: 'manual',
    signal: AbortSignal.timeout(15_000),
    ...options,
  })
}

async function checkAsset(path, file, cachePolicy) {
  const response = await request(path)
  assert.equal(response.status, 200, path)
  assert.match(response.headers.get('cache-control') || '', cachePolicy, path)
  const expected = await readFile(resolve(assetsDirectory, file))
  assert(Buffer.from(await response.arrayBuffer()).equals(expected), `${path} differs from the deployed build`)
}

const revalidate = /\bmust-revalidate\b/
const html = await readFile(resolve(assetsDirectory, 'app/index.html'), 'utf8')
const bundledAssets = [...html.matchAll(/(?:src|href)="(\/assets\/[^".]+\.(?:js|css))"/g)].map((match) => match[1])
assert(bundledAssets.some((path) => path.endsWith('.js')), 'Missing app JavaScript')
assert(bundledAssets.some((path) => path.endsWith('.css')), 'Missing app CSS')

await Promise.all([
  checkAsset('/app/', 'app/index.html', revalidate),
  checkAsset('/app/deep-link?view=stats', 'app/index.html', revalidate),
  checkAsset('/sw.js', 'sw.js', /\bno-store\b/),
  checkAsset('/registerSW.js', 'registerSW.js', revalidate),
  checkAsset('/manifest.webmanifest', 'manifest.webmanifest', revalidate),
  checkAsset('/.well-known/assetlinks.json', '.well-known/assetlinks.json', revalidate),
  checkAsset('/gdrive-callback.html?code=smoke', 'gdrive-callback.html', revalidate),
  checkAsset('/health', 'health', /\bno-store\b/),
  ...bundledAssets.map((path) => checkAsset(path, path.slice(1), /\bimmutable\b/)),
])

for (const [path, destination] of [
  ['/?from=old', 'https://ruminatebiblememory.com/?from=old'],
  ['/index.html?view=stats&mode=master', '/app/?view=stats&mode=master'],
  ['/app?view=stats', '/app/?view=stats'],
  ['/app/index.html?__WB_REVISION__=smoke', '/app/?__WB_REVISION__=smoke'],
  ['/privacy.html?from=old', 'https://ruminatebiblememory.com/privacy/?from=old'],
]) {
  const response = await request(path)
  assert.equal(response.status, 301, path)
  assert.equal(response.headers.get('location'), destination, path)
}

for (const path of ['/not-a-real-page', '/assets/missing.js', '/voice-model/']) {
  assert.equal((await request(path)).status, 404, path)
}

if (new URL(origin).hostname === 'rum1n8.unrau.xyz') {
  for (const domain of ['rum1n8.unrau.xyz', 'bible-memory.unrau.xyz']) {
    const path = '/app/?view=stats&from=old'
    const response = await request(`http://${domain}${path}`)
    assert.equal(response.status, 301, `${domain} should redirect HTTP to HTTPS`)
    assert.equal(response.headers.get('location'), `https://${domain}${path}`)
  }

  const alias = 'https://bible-memory.unrau.xyz'
  const marketingRedirect = await request(`${alias}/`)
  assert.equal(marketingRedirect.status, 301)
  assert.equal(marketingRedirect.headers.get('location'), 'https://ruminatebiblememory.com/')
  const appRedirect = await request(`${alias}/?view=stats`)
  assert.equal(appRedirect.status, 301)
  assert.equal(appRedirect.headers.get('location'), '/app/?view=stats')
  await checkAsset(`${alias}/app/`, 'app/index.html', revalidate)
  assert.equal((await request(`${alias}/api/webdav`)).status, 404)
}

const legacy = await request('/api/webdav/dav/', { method: 'PROPFIND' })
assert.equal(legacy.status, 400, 'The legacy WebDAV request should reach the proxy without a target')
assert.equal((await legacy.json()).error, 'WebDAV target is required')
const preflight = await fetch('https://webdav-proxy.unrau.xyz/api/webdav/dav/', {
  method: 'OPTIONS',
  signal: AbortSignal.timeout(15_000),
  headers: {
    Origin: 'https://rum1n8.unrau.xyz',
    'Access-Control-Request-Method': 'PROPFIND',
    'Access-Control-Request-Headers': 'authorization,depth,x-webdav-target',
  },
})
assert.equal(preflight.status, 204)
assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://rum1n8.unrau.xyz')
assert.match(preflight.headers.get('access-control-allow-headers') || '', /\bauthorization\b/i)

console.log(`App assets, routing, caching, and WebDAV endpoints verified at ${origin}.`)
