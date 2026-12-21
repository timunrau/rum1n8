import { readFileSync } from 'node:fs'
import { extname, resolve } from 'node:path'
import { readMarkdownPages } from '../site/content.js'

export const APP_PATH = '/app/'

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
})

function parseConfiguredUrl(name, value, { production, expectedPath }) {
  if (!value?.trim()) {
    if (production) throw new Error(`${name} is required for a production build.`)
    return null
  }

  let url
  try {
    url = new URL(value.trim())
  } catch (error) {
    throw new Error(`${name} is malformed: ${error.message}`)
  }

  if (production && url.protocol !== 'https:') {
    throw new Error(`${name} must use HTTPS in production.`)
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error(`${name} must not include credentials, a query string, or a fragment.`)
  }

  const normalizedPath = url.pathname.replace(/\/+$/, '') || '/'
  const normalizedExpectedPath = expectedPath.replace(/\/+$/, '') || '/'
  if (normalizedPath !== normalizedExpectedPath) {
    throw new Error(`${name} must use the path ${expectedPath}`)
  }

  url.pathname = expectedPath
  return url.toString()
}

export function resolvePublicUrls(env, mode) {
  const production = mode === 'production'
  return {
    appUrl: parseConfiguredUrl('VITE_APP_URL', env.VITE_APP_URL, {
      production,
      expectedPath: APP_PATH,
    }) || 'http://127.0.0.1:5173/app/',
    marketingUrl: parseConfiguredUrl(
      'VITE_MARKETING_URL',
      env.VITE_MARKETING_URL || env.VITE_SITE_URL,
      { production, expectedPath: '/' },
    ) || 'http://127.0.0.1:5174/',
  }
}

function withoutTrailingSlash(value) {
  return value.replace(/\/+$/, '')
}

function absoluteUrl(rootUrl, path) {
  return new URL(path.replace(/^\//, ''), rootUrl).toString()
}

export function escapeHtml(value) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

function escapeXml(value) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

function serializeJsonForHtml(value) {
  return JSON.stringify(value).replaceAll('<', '\\u003c')
}

export function buildSiteMetadata(env, mode = 'development') {
  const { appUrl, marketingUrl } = resolvePublicUrls(env, mode)
  const websiteName = 'Ruminate: Bible Memory App'
  const applicationName = 'Ruminate: Bible Memory'
  const shortName = 'Ruminate'

  return {
    websiteName,
    applicationName,
    shortName,
    defaultDescription: 'A simple Bible memory system that keeps you in control of your data.',
    appUrl,
    marketingUrl,
    siteUrl: withoutTrailingSlash(marketingUrl),
    rootUrl: marketingUrl,
    appPath: APP_PATH,
    socialPreviewImagePath: '/marketing/og-card.png',
    socialPreviewImageAlt: 'Ruminate: Bible Memory App preview',
    screenshotPaths: [
      '/marketing/screenshot-empty.png',
      '/marketing/screenshot-practice.png',
      '/marketing/screenshot-review.png',
    ],
  }
}

function buildJsonLd(metadata) {
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: metadata.websiteName,
    alternateName: metadata.applicationName,
    description: metadata.defaultDescription,
    applicationCategory: 'EducationalApplication',
    operatingSystem: 'Web Browser',
    isAccessibleForFree: true,
    url: metadata.rootUrl,
    image: absoluteUrl(metadata.rootUrl, metadata.socialPreviewImagePath),
    screenshot: metadata.screenshotPaths.map((path) => absoluteUrl(metadata.rootUrl, path)),
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'USD',
    },
    featureList: [
      'No account required',
      'First-letter typing for verse memorization',
      'Spaced repetition review',
      'Portable backups and optional sync',
      'Installable offline web app',
    ],
  }
}

export function homePageMetadata(metadata) {
  return {
    path: '/',
    title: metadata.websiteName,
    seoTitle: metadata.websiteName,
    description: metadata.defaultDescription,
    structuredData: 'application',
  }
}

function pageMetadata(metadata, page) {
  if (page === 'app') return { title: metadata.applicationName, description: metadata.defaultDescription }
  if (page === 'marketing') return homePageMetadata(metadata)
  if (typeof page !== 'string') return page

  // Keep the original metadata lookup names available to callers.
  const slug = {
    memorizationBenefits: 'memorization-is-a-spiritual-life-hack',
    scriptureTips: 'tips-for-memorizing-scripture',
    bibleMemoryImport: 'import/biblememory',
    spacedRepetition: 'spaced-repetition',
  }[page] || page
  const entry = readMarkdownPages().get(`/${slug}/`)
  if (!entry) throw new Error(`Unknown marketing page "${page}".`)
  return entry
}

export function buildHtmlReplacements(metadata, page) {
  const current = pageMetadata(metadata, page)
  const isMarketingPage = Boolean(current.path)
  const title = current.seoTitle || (isMarketingPage ? `${current.title} - ${metadata.websiteName}` : current.title)
  const canonicalUrl = isMarketingPage ? absoluteUrl(metadata.rootUrl, current.path) : null
  const socialImageUrl = absoluteUrl(metadata.rootUrl, metadata.socialPreviewImagePath)

  const canonicalTags = canonicalUrl
    ? [
        `<link rel="canonical" href="${escapeHtml(canonicalUrl)}" />`,
        `<meta property="og:url" content="${escapeHtml(canonicalUrl)}" />`,
      ].join('\n    ')
    : ''

  const socialTags = isMarketingPage
    ? [
        `<meta property="og:title" content="${escapeHtml(title)}" />`,
        `<meta property="og:description" content="${escapeHtml(current.description)}" />`,
        `<meta property="og:type" content="${current.structuredData === 'article' ? 'article' : 'website'}" />`,
        `<meta property="og:site_name" content="${escapeHtml(metadata.websiteName)}" />`,
        `<meta property="og:image" content="${escapeHtml(socialImageUrl)}" />`,
        `<meta property="og:image:alt" content="${escapeHtml(metadata.socialPreviewImageAlt)}" />`,
        '<meta name="twitter:card" content="summary_large_image" />',
        `<meta name="twitter:title" content="${escapeHtml(title)}" />`,
        `<meta name="twitter:description" content="${escapeHtml(current.description)}" />`,
        `<meta name="twitter:image" content="${escapeHtml(socialImageUrl)}" />`,
        `<meta name="twitter:image:alt" content="${escapeHtml(metadata.socialPreviewImageAlt)}" />`,
      ].join('\n    ')
    : ''

  return {
    '%PAGE_TITLE%': escapeHtml(title),
    '%PAGE_DESCRIPTION%': escapeHtml(current.description),
    '%META_ROBOTS%': isMarketingPage ? 'index,follow' : 'noindex,nofollow',
    '%HEAD_CANONICAL_TAGS%': canonicalTags,
    '%HEAD_SOCIAL_TAGS%': socialTags,
    '%HEAD_JSON_LD%': current.structuredData === 'article'
      ? `<script type="application/ld+json">${serializeJsonForHtml({
          '@context': 'https://schema.org', '@type': 'Article',
          headline: current.title, description: current.description,
          url: canonicalUrl, mainEntityOfPage: canonicalUrl, inLanguage: 'en',
          publisher: { '@type': 'Organization', name: 'Ruminate', url: metadata.rootUrl },
        })}</script>`
      : current.structuredData === 'application'
      ? `<script type="application/ld+json">${serializeJsonForHtml(buildJsonLd(metadata))}</script>`
      : '',
    '%APP_URL%': escapeHtml(metadata.appUrl),
    '%MARKETING_URL%': escapeHtml(metadata.marketingUrl),
  }
}

function detectPage(ctx, pages) {
  const normalized = [ctx?.filename, ctx?.path]
    .filter(Boolean)
    .map((value) => value.replaceAll('\\', '/').replace(process.cwd().replaceAll('\\', '/') + '/', '').replace(/^\/+|\/+$/g, ''))

  return pages.find(({ inputFile, path }) => normalized.some((value) => (
    value === inputFile || value === path.replace(/^\/+|\/+$/g, '') || value === `${path.replace(/^\/+/, '')}index.html`
  )))?.page || pages[0].page
}

function renderTemplate(html, replacements) {
  return html.replace(/%[A-Z_]+%/g, (placeholder) => replacements[placeholder] ?? placeholder)
}

export function createHtmlMetadataPlugin(metadata, pages) {
  return {
    name: 'rum1n8-html-metadata',
    transformIndexHtml(html, ctx) {
      return renderTemplate(html, buildHtmlReplacements(metadata, detectPage(ctx, pages)))
    },
  }
}

const SITE_HEADERS = [
  '/*',
  '  X-Frame-Options: SAMEORIGIN',
  '  X-Content-Type-Options: nosniff',
  '',
  '/assets/*',
  '  Cache-Control: public, max-age=31536000, immutable',
  '',
  '/marketing/*',
  '  Cache-Control: public, max-age=2592000',
  '',
  '/icons/*',
  '  Cache-Control: public, max-age=2592000',
  '',
].join('\n')

function buildSiteRedirects(pages) {
  const redirects = [
    '/index.html / 301',
    '/home / 301',
    '/home/ / 301',
    '/home/index.html / 301',
    '/about / 301',
    '/about/ / 301',
    '/about/index.html / 301',
    '/privacy.html /privacy/ 301',
  ]
  for (const page of pages) {
    if (page.path === '/') continue
    const withoutTrailingSlash = page.path.replace(/\/$/, '')
    redirects.push(`${withoutTrailingSlash} ${page.path} 301`)
    redirects.push(`${page.path}index.html ${page.path} 301`)
  }
  return `${redirects.join('\n')}\n`
}

export function createMarketingFilesPlugin(metadata, pages) {
  return {
    name: 'rum1n8-marketing-files',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'robots.txt',
        source: `User-agent: *\nAllow: /\n\nSitemap: ${absoluteUrl(metadata.rootUrl, '/sitemap.xml')}\n`,
      })

      const urls = pages.map(({ path }) => [
        '  <url>',
        `    <loc>${escapeXml(absoluteUrl(metadata.rootUrl, path))}</loc>`,
        '  </url>',
      ].join('\n')).join('\n')
      this.emitFile({
        type: 'asset',
        fileName: 'sitemap.xml',
        source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
      })
      this.emitFile({
        type: 'asset',
        fileName: '_redirects',
        source: buildSiteRedirects(pages),
      })
      this.emitFile({
        type: 'asset',
        fileName: '_headers',
        source: SITE_HEADERS,
      })
      this.emitFile({ type: 'asset', fileName: 'health', source: 'healthy\n' })
    },
  }
}

export function createHealthFilePlugin() {
  return {
    name: 'rum1n8-health-file',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'health', source: 'healthy\n' })
    },
  }
}

export function createStaticAssetsPlugin(entries) {
  const assets = new Map(entries.map((entry) => {
    const source = typeof entry === 'string' ? `public/${entry}` : entry.source
    const destination = typeof entry === 'string' ? entry : entry.destination
    return [`/${destination}`, { source: resolve(process.cwd(), source), destination }]
  }))

  return {
    name: 'rum1n8-explicit-static-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const asset = assets.get((req.url || '').split('?')[0])
        if (!asset) return next()

        try {
          res.statusCode = 200
          res.setHeader('Content-Type', MIME_TYPES[extname(asset.source)] || 'application/octet-stream')
          res.end(readFileSync(asset.source))
        } catch {
          next()
        }
      })
    },
    generateBundle() {
      for (const { source, destination } of assets.values()) {
        this.emitFile({ type: 'asset', fileName: destination, source: readFileSync(source) })
      }
    },
  }
}

export function serverHost() {
  return process.env.HOST === 'true' ? true : (process.env.HOST || '127.0.0.1')
}
