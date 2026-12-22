const marketingOrigin = 'https://ruminatebiblememory.com'
const legacyAppQuery = /(?:^\?|&)(?:view|collection|verse|mode)(?:=|&|$)/i
const staticExtension = /\.(?:png|jpe?g|gif|ico|svg|woff2?|ttf|eot)$/i
const webdavMethods = ['GET', 'PUT', 'PROPFIND']
const webdavRequestHeaders = ['authorization', 'content-type', 'depth', 'x-webdav-target']
const webdavResponseHeaders = ['content-encoding', 'etag', 'oc-etag']
const webdavTypes = new Set(['application/json', 'application/xml', 'text/xml', 'text/plain'])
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

async function forwardLegacyWebDav(request, url) {
  const headers = new Headers({
    'Cache-Control': 'no-store',
    'Content-Disposition': 'attachment',
    'Content-Security-Policy': "sandbox; default-src 'none'; frame-ancestors 'none'",
    'X-Content-Type-Options': 'nosniff',
  })
  if (!webdavMethods.includes(request.method)) {
    headers.set('Allow', webdavMethods.join(', '))
    return new Response(null, { status: 405, headers })
  }

  const upstreamUrl = new URL(url.pathname + url.search, 'https://webdav-proxy.unrau.xyz')
  const upstreamHeaders = new Headers()
  for (const name of webdavRequestHeaders) {
    const value = request.headers.get(name)
    if (value !== null) upstreamHeaders.set(name, value)
  }

  const upstream = await fetch(upstreamUrl, {
    method: request.method,
    headers: upstreamHeaders,
    body: request.body,
    duplex: 'half',
    redirect: 'manual',
  })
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

    if (pathname === '/api/webdav' || pathname.startsWith('/api/webdav/')) {
      if (url.hostname === 'bible-memory.unrau.xyz') return new Response(null, { status: 404 })
      // Cached app versions still send WebDAV requests to this origin.
      return forwardLegacyWebDav(request, url)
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
