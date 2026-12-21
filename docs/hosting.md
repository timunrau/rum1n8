# Hosting Notes

rum1n8 deploys as three independently published application images:

- `ghcr.io/timunrau/rum1n8-app` serves the PWA on host port `1234`.
- `ghcr.io/timunrau/rum1n8-site` serves the static marketing site on host port `1235`.
- `ghcr.io/timunrau/rum1n8-proxy` serves WebDAV on port `3001` in a separate Compose project.

Watchtower follows `latest` for the app and marketing containers. Deploy the proxy independently.

## Configuration boundaries

GitHub Actions builds these browser-visible values into the frontend images:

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

The app URL must be `https://rum1n8.unrau.xyz/app/`. The marketing URL must be `https://ruminatebiblememory.com/`. Production builds reject missing, malformed, non-HTTPS, or incorrectly pathed values.

Set `VITE_WEBDAV_PROXY_URL` as a GitHub Actions repository variable before publishing the app image. Use the proxy’s HTTPS URL ending in `/api/webdav`, for example `https://webdav-proxy.unrau.xyz/api/webdav`. A build without this variable uses direct WebDAV connections. Local Vite development can still use a developer-selected proxy.

Only genuine infrastructure secrets belong in the server `.env`:

```text
UMAMI_DB_PASSWORD
UMAMI_APP_SECRET
```

Frontend URLs and analytics website IDs do not need to be duplicated on the server after images have been built by GitHub Actions.

## Reverse proxy

Configure TLS-enabled Proxy Hosts in Nginx Proxy Manager:

```text
rum1n8.unrau.xyz          -> server:1234
ruminatebiblememory.com   -> server:1235
<WebDAV proxy hostname>   -> standalone proxy:3001
```

Force HTTPS for all three. Route `/api/webdav` and its subpaths on the proxy hostname to the standalone service. Keep the proxy’s `/health` endpoint internal.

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
docker compose logs -f rum1n8-site
docker compose -f docker-compose.webdav.yml logs -f webdav-proxy
docker compose logs -f watchtower
```

## Related docs

- [Developer notes](developer.md)
- [Android TWA development](android-twa.md)
