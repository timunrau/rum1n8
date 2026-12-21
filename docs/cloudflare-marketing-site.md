# Cloudflare Marketing Site

The marketing site at `ruminatebiblememory.com` builds to static files in `dist-site/` and is deployed to Cloudflare Workers Static Assets by the Deploy workflow. This runbook moves the domain from the legacy `rum1n8-site` Nginx container behind Nginx Proxy Manager to the Worker and preserves a rollback path.

## Prerequisites

- `ruminatebiblememory.com` is an active Cloudflare zone.
- A `workers.dev` subdomain is registered for the Cloudflare account (Workers & Pages onboarding) so the Worker can be previewed before the custom domain is attached.
- GitHub Actions has repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Create a custom API token with:
  - Account: **Workers Admin** (creates and deploys the Worker).
  - Zone (`ruminatebiblememory.com`): **Workers Routes: Edit** (Worker custom domains and routes) and **DNS: Edit** (Cloudflare-managed custom domain record).
- The repository variable `CF_SITE_ATTACH_DOMAIN` is unset or set to `false`.
- The existing proxied `A` record for `ruminatebiblememory.com` still points to the home server while the legacy Nginx container and Nginx Proxy Manager marketing Proxy Host remain in place.

## 1. Deploy and verify without changing DNS

With `CF_SITE_ATTACH_DOMAIN` unset, `cloudflare.config.ts` publishes the Worker on its `workers.dev` address and does not attach the custom domain. Push a commit to `main` or re-run the Deploy workflow, then find the `rum1n8-site` Worker at `https://rum1n8-site.<workers-dev-subdomain>.workers.dev` in the Cloudflare dashboard or in the Deploy workflow output.

Verify the preview before touching DNS:

```bash
curl -fsSI https://<workers-dev-url>/
curl -fsSI https://<workers-dev-url>/privacy/
curl -fsS https://<workers-dev-url>/marketing/screenshot-empty.png >/dev/null
test "$(curl -sS -o /dev/null -w '%{http_code}' https://<workers-dev-url>/not-a-real-page)" = "404"
test "$(curl -sS -o /dev/null -w '%{redirect_url}' 'https://<workers-dev-url>/privacy.html?from=old')" = "https://<workers-dev-url>/privacy/?from=old"
test "$(curl -sS -o /dev/null -w '%{redirect_url}' 'https://<workers-dev-url>/about/?from=old')" = "https://<workers-dev-url>/?from=old"
```

Confirm the response includes `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, immutable caching on `/assets/*`, and 30-day caching on `/marketing/*`.

## 2. Move the domain

1. In Cloudflare, enable **SSL/TLS > Edge Certificates > Always Use HTTPS** for the zone. The legacy origin redirected HTTP to HTTPS itself; the Worker custom domain needs the zone setting.
2. Delete the proxied `A` record for `ruminatebiblememory.com` pointing at the home server. Leave the TXT records in place.
3. Set the GitHub Actions repository variable `CF_SITE_ATTACH_DOMAIN=true`, then run or re-run the Deploy workflow. `cloudflare.config.ts` now includes `domains: ["ruminatebiblememory.com"]`; Cloudflare creates the Worker DNS record and certificate, and the Worker stops using its `workers.dev` address.
4. Verify the public site:

```bash
curl -fsSI https://ruminatebiblememory.com/
curl -fsSI http://ruminatebiblememory.com/
curl -fsSI https://ruminatebiblememory.com/privacy/
curl -fsS https://ruminatebiblememory.com/robots.txt
curl -fsS https://ruminatebiblememory.com/sitemap.xml
test "$(curl -sS -o /dev/null -w '%{http_code}' https://ruminatebiblememory.com/not-a-real-page)" = "404"
test "$(curl -sS -o /dev/null -w '%{redirect_url}' 'https://ruminatebiblememory.com/privacy.html?from=old')" = "https://ruminatebiblememory.com/privacy/?from=old"
test "$(curl -sS -o /dev/null -w '%{redirect_url}' 'https://ruminatebiblememory.com/about/?from=old')" = "https://ruminatebiblememory.com/?from=old"
test "$(curl -sS -o /dev/null -w '%{redirect_url}' 'https://rum1n8.unrau.xyz/privacy?from=old')" = "https://ruminatebiblememory.com/privacy/?from=old"
```

Also check the canonical URL, Open Graph image, JSON-LD metadata, marketing analytics request, and `www` behavior. If cached responses from the old origin appear, purge the Cloudflare cache for `ruminatebiblememory.com`.

## 3. Keep rollback available

Leave the legacy `rum1n8-site` container, its Nginx Proxy Manager Proxy Host, `Dockerfile.site`, `nginx.site.conf`, and the Compose service in place until the Cloudflare deployment has been accepted.

## Rollback

Before the domain move, DNS still points at the home server, so no rollback is needed.

After the move, roll back to the legacy container:

1. Remove the `ruminatebiblememory.com` custom domain from the `rum1n8-site` Worker in the Cloudflare dashboard, or set `CF_SITE_ATTACH_DOMAIN=false` and deploy without `domains`.
2. Recreate the proxied `A` record for `ruminatebiblememory.com` pointing to the home server address and keep the existing Nginx Proxy Manager marketing Proxy Host enabled.
3. Purge the Cloudflare cache if necessary and confirm the legacy container serves the site.

The legacy container was not rebuilt after the workflow switched to Cloudflare, so it serves the last container image built before the move.

## Cleanup after acceptance

Once the Worker deployment is accepted and the soak window has passed:

- Remove the marketing Proxy Host from Nginx Proxy Manager.
- Remove the `rum1n8-site` service from `docker-compose.yml`, its Watchtower argument, `Dockerfile.site`, `nginx.site.conf`, and the associated legacy tests.
- Remove the `health` asset from the marketing build if nothing else needs it.
- Update `docs/hosting.md` to drop the legacy-container note; update `docs/domain-split-cutover.md` if it is retained as historical documentation.

Check the Cloudflare DNS records for email forwarding separately: the zone has an SPF TXT record referencing the previous registrar’s forwarding service but no MX records. Restore the MX records if forwarding is still needed, or remove the SPF record if it is not.
