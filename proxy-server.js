import { lookup } from 'node:dns'
import { Agent } from 'node:https'
import { BlockList, isIP } from 'node:net'
import express from 'express'
import { createProxyMiddleware } from 'http-proxy-middleware'
import cors from 'cors'

const app = express()
const PORT = process.env.PROXY_PORT || 3001
const NEXTCLOUD_URL = process.env.NEXTCLOUD_URL || ''
const WEBDAV_PATH = '/api/webdav'
const webdavMethods = ['GET', 'PUT', 'PROPFIND']
const webdavTypes = new Set(['application/json', 'application/xml', 'text/xml', 'text/plain'])
const webdavResponseHeaders = new Set(['content-encoding', 'content-length', 'content-type', 'etag', 'oc-etag'])
const allowedOrigins = new Set((process.env.WEBDAV_ALLOWED_ORIGINS ?? 'http://localhost:5173,http://127.0.0.1:5173')
  .split(',').map(origin => origin.trim()).filter(Boolean))

const globalIpv6 = new BlockList()
globalIpv6.addSubnet('2000::', 3, 'ipv6')
const blockedNetworks = new BlockList()
// IANA special-purpose ranges inside the public IPv4 and IPv6 address space.
const blockedCidrs = [
  '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12',
  '192.0.0.0/24', '192.0.2.0/24', '192.31.196.0/24', '192.52.193.0/24', '192.88.99.0/24',
  '192.168.0.0/16', '192.175.48.0/24', '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/3',
  '2001::/23', '2001:db8::/32', '2002::/16', '2620:4f:8000::/48', '3ffe::/16', '3fff::/20',
  ...(process.env.WEBDAV_BLOCKED_NETWORKS || '').split(',').map(cidr => cidr.trim()).filter(Boolean),
]
for (const cidr of blockedCidrs) {
  const [address, prefix, extra] = cidr.split('/')
  const family = isIP(address)
  if (!family || !/^\d{1,3}$/.test(prefix) || extra !== undefined) {
    throw new Error('WEBDAV_BLOCKED_NETWORKS must contain valid IPv4 or IPv6 CIDRs')
  }
  blockedNetworks.addSubnet(address, Number(prefix), family === 4 ? 'ipv4' : 'ipv6')
}

function isPublicAddress(address, family) {
  if (family === 4) return !blockedNetworks.check(address, 'ipv4')
  return family === 6 && globalIpv6.check(address, 'ipv6') && !blockedNetworks.check(address, 'ipv6')
}

const upstreamAgent = new Agent({
  lookup(hostname, options, callback) {
    // Node connects directly to the addresses returned here and still verifies TLS for the target hostname.
    lookup(hostname.replace(/^\[|\]$/g, ''), { ...options, all: true }, (error, addresses) => {
      if (error) return callback(error)
      if (!addresses.length || addresses.some(({ address, family }) => !isPublicAddress(address, family))) {
        return callback(Object.assign(new Error('WebDAV destination is not public'), { code: 'WEBDAV_PRIVATE_TARGET' }))
      }
      const [{ address, family }] = addresses
      if (options.all) return callback(null, addresses)
      callback(null, address, family)
    })
  },
})

app.get('/health', (req, res) => {
  res.set('Cache-Control', 'no-store').json({ status: 'ok' })
})

app.use((req, res, next) => {
  res.vary('Origin')
  res.set({
    'Cache-Control': 'no-store',
    'Content-Disposition': 'attachment',
    'Content-Security-Policy': "sandbox; default-src 'none'; frame-ancestors 'none'",
    'X-Content-Type-Options': 'nosniff',
  })
  next()
})
app.use(cors({
  origin: (origin, callback) => callback(null, allowedOrigins.has(origin)),
  methods: [...webdavMethods, 'OPTIONS'],
  allowedHeaders: ['Authorization', 'X-WebDAV-Target', 'Depth', 'Content-Type'],
  exposedHeaders: ['ETag', 'OC-ETag', 'Content-Type', 'Content-Length'],
}))
app.use((req, res, next) => {
  if (req.method === 'OPTIONS') return res.sendStatus(403)
  if (!webdavMethods.includes(req.method)) return res.set('Allow', webdavMethods.join(', ')).sendStatus(405)
  next()
})

app.use((req, res, next) => {
  const configuredTarget = req.headers['x-webdav-target']?.trim() || req.query.target || NEXTCLOUD_URL
  if (typeof configuredTarget !== 'string' || !configuredTarget.trim()) {
    return res.status(400).json({ error: 'WebDAV target is required' })
  }

  let target
  try {
    target = new URL(configuredTarget)
  } catch {
    return res.status(400).json({ error: 'Invalid WebDAV server URL' })
  }
  if (target.protocol !== 'https:' || target.username || target.password) {
    return res.status(400).json({ error: 'WebDAV server URL must use HTTPS without embedded credentials' })
  }
  const hostname = target.hostname.replace(/^\[|\]$/g, '')
  const family = isIP(hostname)
  // Node skips the connection lookup for IP literals.
  if (family && !isPublicAddress(hostname, family)) {
    return res.status(400).json({ error: 'WebDAV server must resolve to public IP addresses' })
  }

  // The managed endpoint includes a prefix; the development proxy also accepts the WebDAV path directly.
  let requestPath = req.path
  if (requestPath === WEBDAV_PATH || requestPath.startsWith(WEBDAV_PATH + '/')) {
    requestPath = requestPath.slice(WEBDAV_PATH.length)
  }

  const basePath = target.pathname.replace(/\/$/, '')
  if (!requestPath || requestPath === '/') {
    requestPath = target.pathname
  } else if (requestPath !== basePath && !requestPath.startsWith(basePath + '/')) {
    requestPath = basePath + requestPath
  }

  // Leave the request body unread here so file uploads stream through the proxy.
  const proxy = createProxyMiddleware({
    target: target.origin,
    agent: upstreamAgent,
    changeOrigin: true,
    secure: true,
    followRedirects: false,
    pathRewrite: () => requestPath,
    timeout: 60000,
    proxyTimeout: 60000,
    on: {
      proxyRes: (proxyRes) => {
        for (const header of Object.keys(proxyRes.headers)) {
          if (!webdavResponseHeaders.has(header)) delete proxyRes.headers[header]
        }
        const contentType = proxyRes.headers['content-type']
        const mediaType = contentType?.split(';', 1)[0].trim().toLowerCase()
        if (!webdavTypes.has(mediaType)) {
          proxyRes.headers['content-type'] = 'application/octet-stream'
        }
      },
      error: (err, req, res) => {
        if (res.headersSent) return
        if (err.code === 'WEBDAV_PRIVATE_TARGET') {
          return res.status(400).json({ error: 'WebDAV server must resolve to public IP addresses' })
        }
        console.error('[Proxy] Upstream request failed:', err.code || err.name)
        if (err.code === 'ECONNRESET' || err.code === 'ETIMEDOUT') {
          res.status(504).json({ error: 'Gateway timeout: The request took too long to respond' })
        } else {
          res.status(502).json({ error: 'Could not reach the WebDAV server' })
        }
      },
    },
  })

  delete req.headers['x-webdav-target']
  delete req.headers.cookie
  proxy(req, res, next)
})

app.listen(PORT, () => console.log('WebDAV proxy listening on port', PORT))
