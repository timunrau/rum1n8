# Hosting Notes

rum1n8 serves the PWA and marketing site from separate Cloudflare Workers. For self-hosting, the PWA and its WebDAV proxy run together in one Docker Compose stack built from the repository.

- `rum1n8-app` serves the PWA at `https://rum1n8.unrau.xyz/app/`. CI builds and verifies the static frontend with `npm run build` and packages `dist-app/` for the Worker. The managed Worker also handles `/api/webdav` directly.
- The self-hosted Docker Compose stack builds `rum1n8-app` and `rum1n8-proxy` from the checkout. The app serves `/api/webdav` through its Nginx proxy to the bundled proxy service.
- The static marketing site builds to `dist-site/` and deploys to Cloudflare Workers Static Assets as the `rum1n8-site` Worker.

GitHub Actions deploys both Workers after the release gates pass.

## Self-hosting with Docker

Clone the repository and create a local `.env` from `.env.example`.

```bash
git clone https://github.com/timunrau/rum1n8.git
cd rum1n8
cp .env.example .env
```

Set `VITE_APP_URL` to the HTTPS URL of your app, including `/app/`, such as `https://app.example.com/app/`. Keep `VITE_MARKETING_URL` pointed at `https://ruminatebiblememory.com/` or set it to your own HTTPS marketing site. Point a TLS reverse proxy at `127.0.0.1:1234` on the Docker host. If your TLS reverse proxy runs on another host or Docker network, set `RUM1N8_BIND_ADDRESS` and `RUM1N8_PORT` to the host address and port it can reach. Restrict that HTTP listener to your TLS reverse proxy.

Build and start the app and its WebDAV proxy together, then check the app health endpoint.

```bash
docker compose up -d --build --wait
curl -fsS http://127.0.0.1:1234/health
```

Open the HTTPS app URL. To update, pull the desired revision and run `docker compose up -d --build` again. Rebuild after changing any `VITE_*` settings because they are written into the app at build time.

- **WebDAV.** The app uses the bundled proxy at `/api/webdav` on its own origin. Only the app publishes a host port. Users enter their own public HTTPS WebDAV server URLs and credentials in Sync settings. The proxy checks the addresses returned by DNS before it connects and blocks private and special-use networks. Set `WEBDAV_BLOCKED_NETWORKS` in `.env` to a comma-separated list of any additional CIDRs the proxy must never reach, including globally routed LAN prefixes or public ingress addresses that route back inside. Keep the block in sync with WAN and IPv6 prefix changes. At the host firewall, isolate the proxy’s outbound traffic from the LAN, other Docker services, and any routes that can reach them through the public gateway.
	- Set `VITE_WEBDAV_PROXY_URL=` in `.env` to connect directly from the browser. The WebDAV server must allow requests from your app origin. To use a separate proxy instead, set `VITE_WEBDAV_PROXY_URL` to its HTTPS endpoint ending in `/api/webdav` and allow your app origin there.
- **Google Drive.** Set `VITE_GOOGLE_CLIENT_ID` and `VITE_GOOGLE_CLIENT_SECRET` for your app and register its `/gdrive-callback.html` URL with Google.
- **Umami.** To connect to an existing instance, set `VITE_UMAMI_SCRIPT_URL` and `VITE_UMAMI_WEBSITE_ID`. Leave them unset to build without analytics.

## Configuration boundaries

GitHub Actions builds these browser-visible values into the app and marketing assets:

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

`VITE_GOOGLE_CLIENT_ID`, `VITE_GOOGLE_CLIENT_SECRET`, `VITE_UMAMI_WEBSITE_ID`, and `VITE_WEBDAV_PROXY_URL` are used by the app Worker assets. `VITE_UMAMI_MARKETING_WEBSITE_ID` is used by the marketing Worker. Both builds use the shared public URLs.

For the managed deployment, use `https://rum1n8.unrau.xyz/app/` for the app and `https://ruminatebiblememory.com/` for the marketing site. Production builds require an HTTPS URL ending in `/app/` for the app and an HTTPS origin ending in `/` for the marketing site.

Set `VITE_WEBDAV_PROXY_URL` as a GitHub Actions repository variable before deploying the app. Use the managed app Worker’s HTTPS URL ending in `/api/webdav`. A build without this variable uses direct WebDAV connections. Local Vite development can still use a developer-selected proxy.

For the independently operated Umami instance, set the script URL and separate website IDs for the app and marketing domains in GitHub Actions. App users control analytics from Settings. Marketing visitors control their separate preference on `/privacy/`.

## Cloudflare marketing site

The marketing Worker configuration lives in `cloudflare.config.ts` and `package.json` (`cf` development dependency). The site build emits `_redirects` and `_headers` into `dist-site/`, which Cloudflare applies to the static assets. The production build is deployed by the Deploy workflow with `npx cf deploy ./dist-site`.

Add these GitHub Actions secrets for the marketing deployment:

```text
CLOUDFLARE_API_TOKEN
CLOUDFLARE_ACCOUNT_ID
```

Scope the API token to the Cloudflare account and the `ruminatebiblememory.com` zone. It needs permission to deploy Workers, manage Workers routes and custom domains, and update DNS records. The production hostname is declared in `cloudflare.config.ts`. See [Cloudflare marketing site](cloudflare-marketing-site.md) for verification and rollback.

## Cloudflare app

The `deploy-app` job builds and verifies the assets from the released Git SHA and uploads the app as a Worker version. It promotes the version and checks the public app. If the checks fail after retries, it restores the previous Worker deployment and reports the failure in GitHub Actions.

The Worker custom domains `rum1n8.unrau.xyz` and `bible-memory.unrau.xyz` are declared in `cloudflare/app/cloudflare.config.ts`. Cloudflare manages their DNS records and certificates. The `bible-memory.unrau.xyz` URL preserves existing app links and sends marketing links to `ruminatebiblememory.com`. The Deploy workflow updates Worker versions using the existing account-level Workers permissions. Changing the custom domains separately requires Workers Routes Write on `unrau.xyz`.

Set the managed `VITE_WEBDAV_PROXY_URL` to `https://rum1n8.unrau.xyz/api/webdav`. The Worker connects to each user's WebDAV hostname over public HTTPS using Cloudflare's [strictly public fetch routing](https://developers.cloudflare.com/workers/configuration/compatibility-flags/#global-fetch-strictly-public). It streams requests and responses, rejects upstream redirects, and serves responses as attachments under a sandbox policy. A WebDAV hostname that resolves differently on the LAN must also be available over HTTPS from the public internet for the managed deployment to sync. Home DNS overrides continue to apply to the user's other local connections.

The `rum1n8_require_https` Single Redirect rule on `unrau.xyz` upgrades HTTP requests for both app hostnames at the edge and preserves the original path and query string.

LAN clients use public DNS for both app hostnames.

To verify the public deployment, point the smoke check at `dist-app/` from the matching production build:

```bash
node scripts/verify-cloudflare-app.mjs dist-app
```

For a regression, restore the last verified Worker version from **Deployments** on `rum1n8-app`, then repeat the public checks. Keep the custom domains attached during rollback.

## Reverse proxy

For the managed deployment, keep the former WebDAV hostname available for cached app versions. Route only `/api/webdav` and its subpaths to the app Worker's same path through a TLS-verifying reverse proxy. This compatibility host has a single fixed upstream. The Worker makes the WebDAV connections.

For self-hosted Docker Compose deployments, configure a TLS-enabled reverse proxy in front of the app service's published address (`127.0.0.1:1234` by default). The app Nginx configuration proxies `/api/webdav` to the bundled `rum1n8-proxy` service internally. Keep the proxy port and `/health` endpoint internal.

## Google Drive

Keep the existing OAuth redirect URI:

```text
https://rum1n8.unrau.xyz/gdrive-callback.html
```

The callback is served by the app Worker on the app domain.

## Routine operations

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
