import { readdir, readFile, stat } from 'node:fs/promises'
import { relative, resolve } from 'node:path'

const appDir = resolve('dist-app')
const siteDir = resolve('dist-site')
const siteOnly = process.argv.includes('--site-only')
const failures = []

function check(condition, message) {
  if (!condition) failures.push(message)
}

async function exists(path) {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

async function readText(path, label) {
  try {
    return await readFile(path, 'utf8')
  } catch (error) {
    failures.push(`${label} is missing or unreadable: ${error.message}`)
    return ''
  }
}

async function listFiles(root) {
  const files = []

  async function walk(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = resolve(directory, entry.name)
      if (entry.isDirectory()) await walk(path)
      else if (entry.isFile()) files.push(path)
    }
  }

  await walk(root)
  return files
}

if (!siteOnly) {
  for (const path of [
    'app/index.html',
    'manifest.webmanifest',
    'sw.js',
    'registerSW.js',
    'gdrive-callback.html',
    '.well-known/assetlinks.json',
    'health',
  ]) {
    check(await exists(resolve(appDir, path)), `App build is missing ${path}.`)
  }
}

for (const path of [
  'index.html',
  'memorization-is-a-spiritual-life-hack/index.html',
  'tips-for-memorizing-scripture/index.html',
  'spaced-repetition/index.html',
  'import/biblememory/index.html',
  'privacy/index.html',
  'marketing/screenshot-empty.png',
  'robots.txt',
  'sitemap.xml',
  'health',
  '_redirects',
  '_headers',
]) {
  check(await exists(resolve(siteDir, path)), `Marketing build is missing ${path}.`)
}

for (const path of [
  'app/index.html',
  'manifest.webmanifest',
  'sw.js',
  'registerSW.js',
  'gdrive-callback.html',
  '.well-known/assetlinks.json',
]) {
  check(!(await exists(resolve(siteDir, path))), `Marketing build must not contain ${path}.`)
}

if (!siteOnly) {
  for (const path of [
    'index.html',
    'memorization-is-a-spiritual-life-hack/index.html',
    'tips-for-memorizing-scripture/index.html',
    'spaced-repetition/index.html',
    'import/biblememory/index.html',
    'privacy/index.html',
    'robots.txt',
    'sitemap.xml',
    '_redirects',
    '_headers',
  ]) {
    check(!(await exists(resolve(appDir, path))), `App build must not contain marketing artifact ${path}.`)
  }

  check(!(await exists(resolve(appDir, 'voice-model'))), 'App build must not ship retired voice model assets.')
  for (const path of await listFiles(appDir)) {
    check(!/(?:asr-worker|pcm-capture|sherpa|zipformer)/i.test(relative(appDir, path)),
      `App build must not ship retired recognition assets: ${relative(appDir, path)}.`)
  }

  const manifest = JSON.parse(await readText(resolve(appDir, 'manifest.webmanifest'), 'App manifest') || '{}')
  check(manifest.id === '/', 'Manifest id must be /.')
  check(manifest.scope === '/', 'Manifest scope must be /.')
  check(manifest.start_url === '/app/', 'Manifest start_url must be /app/.')
  check(manifest.name === 'Ruminate: Bible Memory', 'Manifest name must be Ruminate: Bible Memory.')
  check(manifest.short_name === 'Ruminate', 'Manifest short_name must be Ruminate.')
  check(manifest.screenshots?.length === 3, 'Manifest must retain exactly three screenshots.')

  const sw = await readText(resolve(appDir, 'sw.js'), 'App service worker')
  check(sw.includes('/app/index.html'), 'Service worker must navigate-fallback to /app/index.html.')
  check(sw.includes('allowlist:[/^\\/app'), 'Service worker fallback must be allowlisted to /app/.')
  for (const route of ['memorization-is-a-spiritual-life-hack', 'tips-for-memorizing-scripture', 'spaced-repetition', 'import/biblememory', 'privacy/index.html']) {
    check(!sw.includes(route), `Service worker must not precache marketing route ${route}.`)
  }
}

const expectedPages = [
  ['index.html', '/'],
  ['memorization-is-a-spiritual-life-hack/index.html', '/memorization-is-a-spiritual-life-hack/'],
  ['tips-for-memorizing-scripture/index.html', '/tips-for-memorizing-scripture/'],
  ['spaced-repetition/index.html', '/spaced-repetition/'],
  ['import/biblememory/index.html', '/import/biblememory/'],
  ['privacy/index.html', '/privacy/'],
]
const marketingRoot = process.env.VITE_MARKETING_URL
if (marketingRoot) {
  for (const [file, path] of expectedPages) {
    const html = await readText(resolve(siteDir, file), file)
    const canonical = new URL(path.replace(/^\//, ''), marketingRoot).toString()
    check(html.includes(`<link rel="canonical" href="${canonical}"`), `${file} has the wrong canonical URL.`)
    check(html.includes(`<meta property="og:url" content="${canonical}"`), `${file} has the wrong og:url.`)
    check(html.includes('<meta property="og:title"'), `${file} is missing og:title.`)
    check(html.includes('<meta name="twitter:card"'), `${file} is missing Twitter metadata.`)
  }
}

const rootHtml = await readText(resolve(siteDir, 'index.html'), 'Marketing homepage')
check(rootHtml.includes('application/ld+json'), 'Marketing homepage is missing JSON-LD.')
check(rootHtml.includes('<title>Ruminate: Bible Memory App</title>'), 'Marketing homepage has the wrong title.')
if (marketingRoot) {
  const screenshotUrl = new URL('marketing/screenshot-empty.png', marketingRoot).toString()
  check(rootHtml.includes(screenshotUrl), 'Marketing homepage JSON-LD has the wrong screenshot URL.')
}
const sitemap = await readText(resolve(siteDir, 'sitemap.xml'), 'Marketing sitemap')
for (const [, path] of expectedPages) {
  if (marketingRoot) check(sitemap.includes(new URL(path.replace(/^\//, ''), marketingRoot).toString()), `Sitemap is missing ${path}.`)
}

const siteTextFiles = (await listFiles(siteDir)).filter((path) => /\.(?:html|js|css|txt|xml|json)$/.test(path))
const siteText = (await Promise.all(siteTextFiles.map((path) => readFile(path, 'utf8')))).join('\n')
check(!/\$\{RUM1N8_|%[A-Z][A-Z_]+%|__MARKETING_ORIGIN__/.test(siteText), 'Marketing build contains an unresolved placeholder.')
check(!siteText.includes('createApp('), 'Marketing build unexpectedly contains the Vue application.')
check(!siteText.includes('vite-plugin-pwa'), 'Marketing build unexpectedly contains PWA code.')

const redirects = await readText(resolve(siteDir, '_redirects'), 'Marketing redirects')
for (const rule of [
  '/index.html / 301',
  '/home / 301',
  '/home/index.html / 301',
  '/about / 301',
  '/about/ / 301',
  '/privacy.html /privacy/ 301',
  '/privacy /privacy/ 301',
  '/privacy/index.html /privacy/ 301',
  '/spaced-repetition /spaced-repetition/ 301',
  '/spaced-repetition/index.html /spaced-repetition/ 301',
  '/import/biblememory /import/biblememory/ 301',
  '/memorization-is-a-spiritual-life-hack /memorization-is-a-spiritual-life-hack/ 301',
  '/tips-for-memorizing-scripture /tips-for-memorizing-scripture/ 301',
]) {
  check(redirects.includes(rule), `Marketing redirects are missing "${rule}".`)
}
const headers = await readText(resolve(siteDir, '_headers'), 'Marketing headers')
check(headers.includes('X-Frame-Options: SAMEORIGIN'), 'Marketing headers are missing X-Frame-Options.')
check(headers.includes('X-Content-Type-Options: nosniff'), 'Marketing headers are missing X-Content-Type-Options.')
check(headers.includes('/assets/*\n  Cache-Control: public, max-age=31536000, immutable'), 'Marketing headers are missing immutable asset caching.')

if (!siteOnly) {
  const appTextFiles = (await listFiles(appDir)).filter((path) => /\.(?:html|js|css|json|webmanifest)$/.test(path))
  const appText = (await Promise.all(appTextFiles.map((path) => readFile(path, 'utf8')))).join('\n')
  check(!/getUserMedia|sherpa-onnx|asr-worker|pcm-capture/.test(appText), 'App build must not contain retired voice capture or recognition code.')
  const appAnalyticsId = process.env.VITE_UMAMI_WEBSITE_ID
  const marketingAnalyticsId = process.env.VITE_UMAMI_MARKETING_WEBSITE_ID
  if (appAnalyticsId) check(appText.includes(appAnalyticsId), 'App build does not contain its configured analytics ID.')
  if (marketingAnalyticsId) check(!appText.includes(marketingAnalyticsId), 'App build contains the marketing analytics ID.')
  if (marketingAnalyticsId) check(siteText.includes(marketingAnalyticsId), 'Marketing build does not contain its configured analytics ID.')
  if (appAnalyticsId) check(!siteText.includes(appAnalyticsId), 'Marketing build contains the app analytics ID.')
} else {
  const marketingAnalyticsId = process.env.VITE_UMAMI_MARKETING_WEBSITE_ID
  if (marketingAnalyticsId) check(siteText.includes(marketingAnalyticsId), 'Marketing build does not contain its configured analytics ID.')
}

if (failures.length) {
  console.error('Build verification failed:')
  for (const failure of failures) console.error(`- ${failure}`)
  process.exit(1)
}

console.log(siteOnly ? 'Marketing build boundaries verified.' : 'App and marketing build boundaries verified.')
