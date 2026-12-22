# Hosting Notes

rum1n8 serves the PWA and marketing site from separate Cloudflare Workers. The WebDAV proxy remains a standalone service on the server.

- `rum1n8-app` serves the PWA at `https://rum1n8.unrau.xyz/app/`. CI publishes `ghcr.io/timunrau/rum1n8-app` and deploys the same verified frontend files to the Worker. The Docker image can still serve the app on host port `1234` for rollback.
- `ghcr.io/timunrau/rum1n8-proxy` serves WebDAV on port `3001` in a separate Compose project.
- The static marketing site builds to `dist-site/` and deploys to Cloudflare Workers Static Assets as the `rum1n8-site` Worker.

GitHub Actions deploys both Workers after image verification. On tu-prodesk, the separate `/home/tu/docker/watchtower` Compose project follows `latest` for the standalone WebDAV proxy.

## Configuration boundaries

GitHub Actions builds these browser-visible values into the app image and marketing build:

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

`VITE_GOOGLE_CLIENT_ID`, `VITE_GOOGLE_CLIENT_SECRET`, `VITE_UMAMI_WEBSITE_ID`, and `VITE_WEBDAV_PROXY_URL` are used by the app image and the app Worker assets copied from it. `VITE_UMAMI_MARKETING_WEBSITE_ID` is used by the marketing Worker. Both builds use the shared public URLs.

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

Scope the API token to the Cloudflare account and the `ruminatebiblememory.com` zone. It needs permission to deploy Workers, manage Workers routes and custom domains, and update DNS records. The production hostname is declared in `cloudflare.config.ts`. See [Cloudflare marketing site](cloudflare-marketing-site.md) for verification and rollback.

## Cloudflare app

The `deploy-app` job packages the frontend files from the verified SHA-tagged image and uploads them as a Worker version. It promotes the version and checks the public app. If the checks fail after retries, it restores the previous Worker deployment and reports the failure in GitHub Actions.

The Worker custom domains `rum1n8.unrau.xyz` and `bible-memory.unrau.xyz` are declared in `cloudflare/app/cloudflare.config.ts`. Cloudflare manages their DNS records and certificates. The `bible-memory.unrau.xyz` URL preserves existing app links and sends marketing links to `ruminatebiblememory.com`. The Deploy workflow updates Worker versions using the existing account-level Workers permissions. Changing the custom domains separately requires Workers Routes Write on `unrau.xyz`.

The `rum1n8_require_https` Single Redirect rule on `unrau.xyz` upgrades HTTP requests for both app hostnames at the edge and preserves the original path and query string.

LAN clients use public DNS for both app hostnames.

To verify the public deployment, point the smoke check at the files from the deployed SHA-tagged image:

```bash
node scripts/verify-cloudflare-app.mjs dist-app
```

For a Worker regression, restore the last verified version from **Deployments** on `rum1n8-app`, then repeat the checks. A server rollback requires restoring the previous proxied A records after detaching the affected custom domains. Keep the fallback container and reverse-proxy entries available if that rollback is needed.

## Reverse proxy

Configure TLS-enabled Proxy Hosts in Nginx Proxy Manager:

```text
rum1n8.unrau.xyz          -> fallback app:1234 (server rollback)
bible-memory.unrau.xyz    -> fallback app:1234 (server rollback)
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

Cached app versions still call `/api/webdav` on the app hostname. The app Worker forwards those requests to `webdav-proxy.unrau.xyz`, preserving the method, path, query, authorization and body. Keep the equivalent forwarding in Nginx Proxy Manager for the rollback origin. Both paths use the same standalone proxy.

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

The callback is served by the app Worker on the app domain.

## Routine operations

```bash
docker compose ps
docker compose logs -f rum1n8-app
docker compose -f docker-compose.webdav.yml logs -f webdav-proxy
docker compose -f /home/tu/docker/watchtower/docker-compose.yml logs -f watchtower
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
