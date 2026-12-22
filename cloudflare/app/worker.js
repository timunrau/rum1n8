const marketingOrigin = 'https://ruminatebiblememory.com'
const legacyAppQuery = /(?:^\?|&)(?:view|collection|verse|mode)(?:=|&|$)/i
const staticExtension = /\.(?:png|jpe?g|gif|ico|svg|woff2?|ttf|eot)$/i
const webdavPath = '/api/webdav'
const appOrigin = 'https://rum1n8.unrau.xyz'
const webdavMethods = ['GET', 'PUT', 'PROPFIND']
const webdavRequestHeaders = ['authorization', 'content-type', 'depth']
const webdavResponseHeaders = ['content-encoding', 'etag', 'oc-etag']
const webdavTypes = new Set(['application/json', 'application/xml', 'text/xml', 'text/plain'])
const appHosts = new Set(['rum1n8.unrau.xyz', 'bible-memory.unrau.xyz', 'webdav-proxy.unrau.xyz'])
const legacyPages = new Map([
  ['/home', '/'],
  ['/about', '/'],
  ['/memorization-is-a-spiritual-life-hack', '/memorization-is-a-spiritual-life-hack/'],
  ['/tips-for-memorizing-scripture', '/tips-for-memorizing-scripture/'],
  ['/import/biblememory', '/import/biblememory/'],
  ['/privacy', '/privacy/'],
  ['/privacy.html', '/privacy/'],
])

function redirect(location) {
  return new Response(null, { status: 301, headers: { Location: location } })
}

async function forwardWebDav(request, url) {
  const headers = new Headers({
    'Cache-Control': 'no-store',
    'Content-Disposition': 'attachment',
    'Content-Security-Policy': "sandbox; default-src 'none'; frame-ancestors 'none'",
    'X-Content-Type-Options': 'nosniff',
  })
  const allowedOrigin = request.headers.get('Origin') === appOrigin
  headers.set('Vary', 'Origin')
  if (allowedOrigin) {
    headers.set('Access-Control-Allow-Origin', appOrigin)
    headers.set('Access-Control-Expose-Headers', 'ETag, OC-ETag, Content-Type, Content-Length')
  }
  if (request.method === 'OPTIONS') {
    if (!allowedOrigin) return new Response(null, { status: 403, headers })
    headers.set('Access-Control-Allow-Methods', [...webdavMethods, 'OPTIONS'].join(', '))
    headers.set('Access-Control-Allow-Headers', [...webdavRequestHeaders, 'x-webdav-target'].join(', '))
    return new Response(null, { status: 204, headers })
  }
  if (!webdavMethods.includes(request.method)) {
    headers.set('Allow', webdavMethods.join(', '))
    return new Response(null, { status: 405, headers })
  }

  const configuredTarget = request.headers.get('X-WebDAV-Target')?.trim() || url.searchParams.get('target')
  if (!configuredTarget?.trim()) {
    return Response.json({ error: 'WebDAV target is required' }, { status: 400, headers })
  }
  const target = URL.parse(configuredTarget)
  if (target?.protocol !== 'https:' || target.username || target.password) {
    return Response.json({ error: 'WebDAV server URL must use HTTPS without embedded credentials' }, { status: 400, headers })
  }
  const hostname = target.hostname.replace(/\.$/, '')
  if (hostname === url.hostname || appHosts.has(hostname)) {
    return Response.json({ error: 'Use the HTTPS URL of your WebDAV server' }, { status: 400, headers })
  }

  const requestPath = url.pathname.slice(webdavPath.length)
  const basePath = target.pathname.replace(/\/$/, '')
  const upstreamUrl = new URL(target.origin)
  if (!requestPath || requestPath === '/') {
    upstreamUrl.pathname = target.pathname
  } else {
    upstreamUrl.pathname = requestPath === basePath || requestPath.startsWith(basePath + '/')
      ? requestPath
      : basePath + requestPath
  }

  const upstreamHeaders = new Headers()
  for (const name of webdavRequestHeaders) {
    const value = request.headers.get(name)
    if (value !== null) upstreamHeaders.set(name, value)
  }

  let upstream
  try {
    // The Worker's strictly public fetch resolves and connects from Cloudflare's network.
    upstream = await fetch(upstreamUrl, {
      method: request.method,
      headers: upstreamHeaders,
      body: request.body,
      duplex: 'half',
      cache: 'no-store',
      redirect: 'manual',
    })
  } catch {
    return Response.json({ error: 'Could not reach the WebDAV server over public HTTPS' }, { status: 502, headers })
  }
  if (upstream.status >= 300 && upstream.status < 400 && upstream.status !== 304) {
    await upstream.body?.cancel()
    return Response.json({ error: 'Use the final HTTPS URL of your WebDAV server' }, { status: 502, headers })
  }

  for (const name of webdavResponseHeaders) {
    const value = upstream.headers.get(name)
    if (value !== null) headers.set(name, value)
  }
  const contentType = upstream.headers.get('Content-Type')
  const mediaType = contentType?.split(';', 1)[0].trim().toLowerCase()
  headers.set('Content-Type', webdavTypes.has(mediaType) ? contentType : 'application/octet-stream')

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers,
    encodeBody: 'manual',
  })
}

export default {
  fetch(request, env) {
    const url = new URL(request.url)
    const { pathname, search } = url

    if (pathname === webdavPath || pathname.startsWith(webdavPath + '/')) {
      if (url.hostname === 'bible-memory.unrau.xyz') return new Response(null, { status: 404 })
      return forwardWebDav(request, url)
    }

    if (pathname === '/' || pathname === '/index.html') {
      const destination = legacyAppQuery.test(search) ? '/app/' : `${marketingOrigin}/`
      return redirect(`${destination}${search}`)
    }
    if (pathname === '/app' || pathname === '/app/index.html') {
      return redirect(`/app/${search}`)
    }

    const legacyPage = legacyPages.get(pathname.replace(/(?:\/index\.html|\/)$/, ''))
    if (legacyPage) return redirect(`${marketingOrigin}${legacyPage}${search}`)

    if (pathname.startsWith('/app/') && !staticExtension.test(pathname) &&
        (request.method === 'GET' || request.method === 'HEAD')) {
      url.pathname = '/app/index.html'
      return env.ASSETS.fetch(new Request(url, request))
    }
    return new Response(null, { status: 404 })
  },
}
