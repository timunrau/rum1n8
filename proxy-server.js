import express from 'express'
import { createProxyMiddleware } from 'http-proxy-middleware'
import cors from 'cors'

const app = express()
const PORT = process.env.PROXY_PORT || 3001
const NEXTCLOUD_URL = process.env.NEXTCLOUD_URL || ''
const WEBDAV_PATH = '/api/webdav'
const allowedOrigins = new Set((process.env.WEBDAV_ALLOWED_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173')
  .split(',').map(origin => origin.trim()).filter(Boolean))

app.get('/health', (req, res) => {
  res.set('Cache-Control', 'no-store').json({ status: 'ok' })
})

app.use((req, res, next) => {
  res.vary('Origin')
  res.set('Cache-Control', 'no-store')
  next()
})
app.use(cors({
  origin: (origin, callback) => callback(null, allowedOrigins.has(origin)),
  methods: ['GET', 'PUT', 'PROPFIND', 'OPTIONS'],
  allowedHeaders: ['Authorization', 'X-WebDAV-Target', 'Depth', 'Content-Type'],
  exposedHeaders: ['ETag', 'OC-ETag', 'Content-Type', 'Content-Length'],
}))
app.use((req, res, next) => {
  if (req.method === 'OPTIONS') return res.sendStatus(403)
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
  if (target.protocol !== 'https:' && target.protocol !== 'http:') {
    return res.status(400).json({ error: 'WebDAV server URL must use HTTP or HTTPS' })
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
    changeOrigin: true,
    pathRewrite: () => requestPath,
    timeout: 60000,
    proxyTimeout: 60000,
    on: {
      proxyReq: (proxyReq) => {
        proxyReq.removeHeader('x-webdav-target')
        proxyReq.removeHeader('cookie')
        proxyReq.setTimeout(60000)
      },
      proxyRes: (proxyRes, req, res) => {
        if (proxyRes.headers.vary) res.vary(proxyRes.headers.vary)
        delete proxyRes.headers.vary
        delete proxyRes.headers['cache-control']
        delete proxyRes.headers['set-cookie']
        for (const header of Object.keys(proxyRes.headers)) {
          if (header.startsWith('access-control-')) delete proxyRes.headers[header]
        }
      },
      error: (err, req, res) => {
        console.error('[Proxy] Upstream request failed:', err.code || err.name)
        if (res.headersSent) return
        if (err.code === 'ECONNRESET' || err.code === 'ETIMEDOUT') {
          res.status(504).json({ error: 'Gateway timeout: The request took too long to respond' })
        } else {
          res.status(502).json({ error: 'Could not reach the WebDAV server' })
        }
      },
    },
  })

  proxy(req, res, next)
})

app.listen(PORT, () => console.log('WebDAV proxy listening on port', PORT))
