# Cloudflare Marketing Site

The GitHub Actions Deploy workflow builds the marketing site to `dist-site/` and publishes it to the `rum1n8-site` Worker. The Worker serves [ruminatebiblememory.com](https://ruminatebiblememory.com/) as a custom domain. Cloudflare manages the hostname's DNS record and certificate. The zone's Always Use HTTPS setting redirects HTTP requests, and a Cloudflare redirect rule sends `www.ruminatebiblememory.com` to the canonical hostname with the original path and query string.

The production domain lives in `cloudflare.config.ts`. The build generates `_redirects` for legacy links and `_headers` for security and caching. The marketing hostnames use public Cloudflare DNS on the LAN. If a local override sends a marketing hostname to the retired container, ask the operator to remove that override in pfSense.

## Verify a deployment

Check the `deploy-site` job in GitHub Actions. It verifies the build and checks the public homepage, privacy page, screenshot, legacy redirects, 404 response, and response headers.

```bash
curl -fsSI https://ruminatebiblememory.com/
curl -fsSI https://ruminatebiblememory.com/privacy/
curl -fsS https://ruminatebiblememory.com/robots.txt
curl -fsS https://ruminatebiblememory.com/sitemap.xml
curl -sSI 'https://ruminatebiblememory.com/privacy.html?from=old'
curl -sSI 'https://www.ruminatebiblememory.com/privacy/?from=www'
curl -sSI 'https://rum1n8.unrau.xyz/privacy?from=old'
```

Both legacy privacy URLs should redirect to `https://ruminatebiblememory.com/privacy/?from=old`. Check that HTML uses the production canonical URL and that `/marketing/` images have a 30-day cache lifetime.

## Roll back a deployment

In Cloudflare Workers & Pages, open `rum1n8-site`, select **Deployments**, and roll back to the last verified deployment. Keep the custom domain attached and repeat the public checks above. Revert the faulty change in GitHub to keep subsequent deployments on the corrected build.
