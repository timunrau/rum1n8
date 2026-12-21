import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const workflow = readFileSync(new URL('../.github/workflows/deploy.yml', import.meta.url), 'utf8')

describe('deployment promotion gate', () => {
  it('builds immutable images and promotes only after all image jobs pass', () => {
    expect(workflow).toContain('group: deploy-main')
    expect(workflow).toContain("git fetch origin --tags '+refs/heads/main:refs/remotes/origin/main'")
    expect(workflow).toContain('RELEASE_SHA="$GITHUB_SHA"')
    expect(workflow).toContain('RELEASE_TAG=$(git describe --tags --abbrev=0 origin/main')
    expect(workflow).toContain('TAG_SHA=$(git rev-list -n 1 "$RELEASE_TAG")')
    expect(workflow).toContain('git merge-base --is-ancestor "$GITHUB_SHA" "$TAG_SHA"')
    expect(workflow).toContain('RELEASE_SHA="$TAG_SHA"')
    expect(workflow).not.toContain('steps.state-before.outputs.tag')
    expect(workflow).not.toContain('git checkout --detach origin/main')
    expect(workflow).toContain('tags: ghcr.io/timunrau/rum1n8-app:${{ needs.release.outputs.sha }}')
    expect(workflow).toContain('tags: ghcr.io/timunrau/rum1n8-proxy:${{ needs.release.outputs.sha }}')
    expect(workflow).not.toContain('rum1n8-site')
    expect(workflow).toContain('needs: [release, build-app, build-proxy]')
    expect(workflow).toContain('docker buildx imagetools create')
  })

  it('deploys the static marketing site as a Cloudflare Worker after image promotion', () => {
    expect(workflow).toContain('deploy-site:')
    expect(workflow).toContain('needs: [release, verify-and-promote]')
    expect(workflow).toContain('run: npm run build:site')
    expect(workflow).toContain('run: node scripts/verify-builds.mjs --site-only')
    expect(workflow).toContain('run: npx cf deploy ./dist-site --tag "${{ needs.release.outputs.sha }}"')
    expect(workflow).toContain('CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}')
    expect(workflow).toContain('CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}')
    expect(workflow).toContain('CF_SITE_ATTACH_DOMAIN: ${{ vars.CF_SITE_ATTACH_DOMAIN }}')
  })

  it('checks the app health endpoint before exercising the container', () => {
    expect(workflow).toContain('curl -fsS http://127.0.0.1:18080/health >/dev/null && break')
    expect(workflow).not.toContain('/dev/null +')
    expect(workflow).toContain("http_code}' http://127.0.0.1:18080/app/)\" = \"200\"")
    expect(workflow).toContain("http_code}' http://127.0.0.1:18080/app/deep-link)\" = \"200\"")
    expect(workflow).toContain("http://127.0.0.1:18080/app/index.html?view=stats")
    expect(workflow).toContain("http://127.0.0.1:18080/?view=stats&mode=master")
  })

  it('checks public marketing 404s, query-preserving legacy redirects, and headers after cutover', () => {
    expect(workflow).toContain("http_code}' https://ruminatebiblememory.com/not-a-real-page)")
    expect(workflow).toContain('https://ruminatebiblememory.com/privacy.html?from=old')
    expect(workflow).toContain('https://ruminatebiblememory.com/privacy/?from=old')
    expect(workflow).toContain('https://ruminatebiblememory.com/about/?from=old')
    expect(workflow).toContain('https://ruminatebiblememory.com/?from=old')
    expect(workflow).toContain('/marketing/screenshot-empty.png')
    expect(workflow).toContain('http://127.0.0.1:18080/privacy?from=old')
    expect(workflow).toContain('${MARKETING_URL}privacy/?from=old')
  })
})
