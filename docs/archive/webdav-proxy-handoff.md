# Standalone WebDAV proxy handoff

This handoff records the original proxy rollout. See the [hosting notes](../hosting.md#standalone-webdav-deployment) for current operations.

**Status as of 2026-12-21.** The standalone proxy is live and verified at `https://webdav-proxy.unrau.xyz/api/webdav`. Ruminate’s production frontend still uses its existing app-domain `/api/webdav` route and the legacy proxy in the `rum1n8` Compose project. The frontend changes are implemented and tested locally. They remain uncommitted on `main` at `2602c5e`, so review and preserve the working-tree changes when taking over.

## Live deployment

- The standalone Compose project lives on `tu-prodesk` at `/home/tu/docker/webdav-proxy`. It contains `docker-compose.yml` and a self-contained `build/` directory. The running image is `rum1n8-proxy:standalone-1dd0aba7d516`.
- Nginx Proxy Manager terminates HTTPS with a Let’s Encrypt certificate and forwards `/api/webdav` to `rum1n8-webdav-proxy:3001` on `nginx_proxy_manager_default`. The root and `/health` return `404` through the public hostname. The container health check uses `/health` internally.
- Public DNS points to the host’s public IP. The pfSense host override points `webdav-proxy.unrau.xyz` to `192.168.2.4` on the LAN. After the operator cleared AdGuard’s cache, AdGuard returned the correct LAN IP and a normal HTTPS check from the Docker host returned `204` with a trusted certificate. The Mac still had its earlier public DNS answer cached at the last check.
- Recovery and operational details are in the [homelab runbook](https://github.com/timunrau/homelab-server/blob/main/docs/operations.md#standalone-ruminate-webdav-proxy). The server recovery checkout and GitHub were verified at `1e5baac`.

## Verified

- The deployed proxy passed trusted HTTPS and CORS checks, a WebDAV connection test with `PROPFIND`, and a `PUT` and `GET` round trip with byte-for-byte comparison using a disposable backend. Two off-network probes reached the HTTPS endpoint and received the expected `400` when no WebDAV target was provided.
- The local frontend passed 479 unit tests, 296 Playwright tests, the production build and TWA metadata checks, and the PWA upgrade check. A plain static server hosted `dist-app/` while a separate proxy origin handled WebDAV connection testing, legacy-file download, and upload. The app opened with the proxy stopped and reloaded offline with the synced data intact.

## Pending frontend rollout

1. Review the existing changes on `main`. Use the Node version pinned in `.nvmrc` and run the required checks before committing or pushing.
2. Before publishing the frontend, configure Nginx Proxy Manager to forward the old `https://rum1n8.unrau.xyz/api/webdav` path and subpaths to the standalone proxy. Preserve the request path, method, headers, and body. Verify sync from an older app build before switching the frontend.
3. Set the GitHub Actions repository variable `VITE_WEBDAV_PROXY_URL=https://webdav-proxy.unrau.xyz/api/webdav` before pushing the release. The Deploy workflow checks this variable before semantic-release. Verify connection, download, upload, and saved settings from the updated production PWA. Keep the old endpoint until legacy traffic drops off.
4. Move the frontend to Cloudflare Workers Static Assets later using the same app origin and `/app/` URL. Carry over the app routing and cache rules, the exact Google Drive callback, the service worker and manifest, and Android asset links. Before removing `/home/tu/docker/rum1n8`, account for the marketing container and Umami Compose deployment, which also use that folder.

The [planning brief](https://chatgpt.com/space/page_2f9d107c10b88191823df399120b8f91) records the agreed scope and compatibility decisions.
