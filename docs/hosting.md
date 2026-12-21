# Hosting Notes

rum1n8 deploys as two independently published application images and one static marketing site:

- `ghcr.io/timunrau/rum1n8-app` serves the PWA on host port `1234`.
- `ghcr.io/timunrau/rum1n8-proxy` serves WebDAV on port `3001` in a separate Compose project.
- The static marketing site builds to `dist-site/` and deploys to Cloudflare Workers Static Assets as the `rum1n8-site` Worker.

Watchtower follows `latest` for the app container. Deploy the proxy independently. GitHub Actions deploys the marketing Worker automatically after image verification.

## Configuration boundaries

GitHub Actions builds these browser-visible values into the app image and marketing Worker:

```text
VITE_GOOGLE_CLIENT_ID
VITE_GOOGLE_CLIENT_SECRET
VITE_UMAMI_SCRIPT_URL
VITE_UMAMI_WEBSITE_ID
VITE_UMAMI_MARKETING_WEBSITE_ID
VITE_APP_URL
VITE_MARKETING_URL
VITE_WEBDAV_PROXY_URL
```

`VITE_GOOGLE_CLIENT_ID`, `VITE_GOOGLE_CLIENT_SECRET`, `VITE_UMAMI_WEBSITE_ID`, and `VITE_WEBDAV_PROXY_URL` are used by the app image. `VITE_UMAMI_MARKETING_WEBSITE_ID` is used by the marketing Worker. Both builds use the shared public URLs.

The app URL must be `https://rum1n8.unrau.xyz/app/`. The marketing URL must be `https://ruminatebiblememory.com/`. Production builds reject missing, malformed, non-HTTPS, or incorrectly pathed values.

Set `VITE_WEBDAV_PROXY_URL` as a GitHub Actions repository variable before publishing the app image. Use the proxy’s HTTPS URL ending in `/api/webdav`, for example `https://webdav-proxy.unrau.xyz/api/webdav`. A build without this variable uses direct WebDAV connections. Local Vite development can still use a developer-selected proxy.

Only genuine infrastructure secrets belong in the server `.env`:

```text
UMAMI_DB_PASSWORD
UMAMI_APP_SECRET
```

Frontend URLs and analytics website IDs do not need to be duplicated on the server after builds have been produced by GitHub Actions.

## Cloudflare marketing site

The marketing Worker configuration lives in `cloudflare.config.ts` and `package.json` (`cf` development dependency). The site build emits `_redirects` and `_headers` into `dist-site/`, which Cloudflare applies to the static assets. The production build is deployed by the Deploy workflow with `npx cf deploy ./dist-site`.

Add these GitHub Actions secrets for the marketing deployment:

```text
CLOUDFLARE_API_TOKEN
CLOUDFLARE_ACCOUNT_ID
```

Scope the API token to the Cloudflare account and the `ruminatebiblememory.com` zone. It needs permission to create and deploy Workers, edit Workers routes and custom domains, and edit DNS records. Set the repository variable `CF_SITE_ATTACH_DOMAIN` to `true` only after the legacy DNS record has been removed; leave it unset while testing the Worker on its `workers.dev` address. See [Cloudflare marketing site](cloudflare-marketing-site.md) for the one-time move and rollback procedure.

The legacy `Dockerfile.site`, `nginx.site.conf`, and `rum1n8-site` Compose service remain in the repository while the previous container is kept as rollback until the Cloudflare deployment is accepted.

## Reverse proxy

Configure TLS-enabled Proxy Hosts in Nginx Proxy Manager:

```text
rum1n8.unrau.xyz          -> server:1234
<WebDAV proxy hostname>   -> standalone proxy:3001
```

Force HTTPS for both. The marketing domain is served directly by the Cloudflare Worker custom domain and does not use Nginx Proxy Manager. Route `/api/webdav` and its subpaths on the proxy hostname to the standalone service. Keep the proxy’s `/health` endpoint internal.

## Standalone WebDAV deployment

Start the proxy separately from the frontend stack:

```bash
docker compose -f docker-compose.webdav.yml up -d
docker compose -f docker-compose.webdav.yml ps
```

Set `WEBDAV_PROXY_IMAGE` to a verified SHA-tagged image for a controlled deployment or rollback. For an initial rollout before the image is published, build it from the verified checkout with `docker build -f Dockerfile.proxy -t rum1n8-proxy:standalone .` and use that tag. The published port binds to `127.0.0.1` by default. If Nginx Proxy Manager runs in a container, set `WEBDAV_PROXY_BIND_ADDRESS` to a private host address reachable from it and keep the port off the public interface. Use `WEBDAV_PROXY_HOST_PORT` to choose a different host port if needed.

The Compose file allows requests from `https://rum1n8.unrau.xyz` in browsers. Set `WEBDAV_ALLOWED_ORIGINS` to a comma-separated list of exact origins if the frontend origin changes. WebDAV servers still use each user’s stored URL and credentials.

Before publishing the updated app, configure temporary forwarding in Nginx Proxy Manager for `/api/webdav` and its subpaths on the **app hostname** to the standalone proxy. Preserve the path, method, headers and body. Verify sync from the existing app and from a build using the new proxy hostname before updating the app container. The two paths should reach the same proxy. Keep the old path until aggregate legacy request counts drop off, then remove it from Nginx Proxy Manager. Retain the prior app and proxy image tags during the rollout. If rolling back the app, keep both paths available for older and newer clients.

The app can also run from the `dist-app/` static build. Keep the current app hostname and `/app/` path when moving hosting providers. Port the app’s redirects, `/app/` fallback and cache headers from `nginx.app.conf.template`, and preserve the service worker, manifest, Google Drive callback and Android asset-links endpoints. Move the static host after the legacy WebDAV path is retired to avoid carrying that route to the new host.

## Optional analytics overlay

The analytics overlay remains independent of the frontend containers:

```bash
docker compose -f docker-compose.yml -f docker-compose.analytics.yml up -d
```

Set `UMAMI_DB_PASSWORD` and `UMAMI_APP_SECRET` in the server `.env`. Create separate Umami website entries for the app and marketing origins, then put their IDs in the corresponding GitHub Actions secrets.

App users control app analytics from Settings. Marketing visitors control the marketing-origin preference on `/privacy/`; the preferences are intentionally independent.

## Google Drive

Keep the existing OAuth redirect URI:

```text
https://rum1n8.unrau.xyz/gdrive-callback.html
```

The callback is served by the app container on the app domain.

## Routine operations

```bash
docker compose ps
docker compose logs -f rum1n8-app
docker compose -f docker-compose.webdav.yml logs -f webdav-proxy
docker compose logs -f watchtower
```

To inspect or test the marketing build locally:

```bash
npm run build:site
node scripts/verify-builds.mjs --site-only
npx cf deploy ./dist-site --dry-run
```

## Related docs

- [Developer notes](developer.md)
- [Cloudflare marketing site](cloudflare-marketing-site.md)
- [Android TWA development](android-twa.md)
