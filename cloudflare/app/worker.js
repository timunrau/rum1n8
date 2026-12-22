const marketingOrigin = 'https://ruminatebiblememory.com'
const legacyAppQuery = /(?:^\?|&)(?:view|collection|verse|mode)(?:=|&|$)/i
const staticExtension = /\.(?:png|jpe?g|gif|ico|svg|woff2?|ttf|eot)$/i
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

export default {
  fetch(request, env) {
    const url = new URL(request.url)
    const { pathname, search } = url

    if (pathname === '/api/webdav' || pathname.startsWith('/api/webdav/')) {
      if (url.hostname === 'bible-memory.unrau.xyz') return new Response(null, { status: 404 })
      // Cached app versions still send WebDAV requests to this origin.
      url.hostname = 'webdav-proxy.unrau.xyz'
      const upstream = new Request(url, request)
      upstream.headers.delete('Cookie')
      return fetch(upstream, { redirect: 'manual' })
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
