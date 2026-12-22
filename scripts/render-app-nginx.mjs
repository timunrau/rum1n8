import { readFile, writeFile } from 'node:fs/promises'

const [inputPath = 'nginx.app.conf.template', outputPath = 'nginx.app.conf'] = process.argv.slice(2)
const configuredUrl = process.env.VITE_MARKETING_URL

if (!configuredUrl) throw new Error('VITE_MARKETING_URL is required to render app Nginx redirects.')

const url = new URL(configuredUrl)
if (url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash || url.username || url.password) {
  throw new Error('VITE_MARKETING_URL must be an HTTPS origin with the path /.')
}

const marketingOrigin = url.origin
const template = await readFile(inputPath, 'utf8')
if (!template.includes('__MARKETING_ORIGIN__')) {
  throw new Error(`Missing __MARKETING_ORIGIN__ placeholder in ${inputPath}.`)
}

const proxyUrl = process.env.VITE_WEBDAV_PROXY_URL?.trim().replace(/\/+$/, '')
const webdavLocation = proxyUrl === '/api/webdav'
  ? await readFile(new URL('../nginx.webdav.conf', import.meta.url), 'utf8')
  : ''

await writeFile(outputPath, template.replaceAll('__MARKETING_ORIGIN__', marketingOrigin)
  .replace('__WEBDAV_LOCATION__', () => webdavLocation))
