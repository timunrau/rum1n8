import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const workflow = readFileSync(new URL('../.github/workflows/deploy.yml', import.meta.url), 'utf8')

describe('deployment workflow', () => {
  it('resolves the released revision and deploys without a standalone proxy image', () => {
    expect(workflow).toContain('group: deploy-main')
    expect(workflow).toContain("git fetch origin --tags '+refs/heads/main:refs/remotes/origin/main'")
    expect(workflow).toContain('RELEASE_SHA="$GITHUB_SHA"')
    expect(workflow).toContain('RELEASE_TAG=$(git describe --tags --abbrev=0 origin/main')
    expect(workflow).toContain('TAG_SHA=$(git rev-list -n 1 "$RELEASE_TAG")')
    expect(workflow).toContain('git merge-base --is-ancestor "$GITHUB_SHA" "$TAG_SHA"')
    expect(workflow).toContain('RELEASE_SHA="$TAG_SHA"')
    expect(workflow).not.toContain('steps.state-before.outputs.tag')
    expect(workflow).not.toContain('git checkout --detach origin/main')
    expect(workflow).not.toContain('ghcr.io/timunrau/rum1n8-app')
    expect(workflow).not.toContain('ghcr.io/timunrau/rum1n8-proxy')
    expect(workflow).not.toContain('rum1n8-site')
    expect(workflow).not.toContain('build-proxy:')
    expect(workflow).not.toContain('verify-and-promote:')
    expect(workflow).not.toContain('Smoke-test standalone WebDAV proxy')
    expect(workflow).not.toContain('docker buildx imagetools create')
    expect(workflow).toContain('needs: release')
  })

  it('deploys the static marketing site as a Cloudflare Worker after release', () => {
    const deploySite = workflow.slice(workflow.indexOf('  deploy-site:'))
    expect(workflow).toContain('deploy-site:')
    expect(deploySite).toContain('needs: release')
    expect(deploySite).toContain('run: npm run build:site')
    expect(deploySite).toContain('run: node scripts/verify-builds.mjs --site-only')
    expect(deploySite).toContain('run: npx cf deploy ./dist-site --tag "${{ needs.release.outputs.sha }}"')
    expect(deploySite).toContain('CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}')
    expect(deploySite).toContain('CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}')
  })

  it('builds and verifies the app as static assets and can restore the previous Worker deployment', () => {
    const deployApp = workflow.slice(workflow.indexOf('  deploy-app:'), workflow.indexOf('  deploy-site:'))
    expect(deployApp).toContain('run: npm run build\n')
    expect(deployApp).toContain('run: node scripts/package-cloudflare-app.mjs dist-app')
    expect(deployApp).toContain('node ../../scripts/verify-cloudflare-app.mjs ../../dist-app')
    expect(deployApp).toContain('workers deployments create --worker rum1n8-app --strategy percentage --versions "$previous"')
    expect(deployApp).not.toContain('docker')
  })

  it('checks public marketing 404s, query-preserving legacy redirects, and headers after cutover', () => {
    expect(workflow).toContain("http_code}' https://ruminatebiblememory.com/not-a-real-page)")
    expect(workflow).toContain('https://ruminatebiblememory.com/privacy.html?from=old')
    expect(workflow).toContain('https://ruminatebiblememory.com/privacy/?from=old')
    expect(workflow).toContain('https://ruminatebiblememory.com/about/?from=old')
    expect(workflow).toContain('https://ruminatebiblememory.com/?from=old')
    expect(workflow).toContain('/marketing/screenshot-empty.png')
  })
})
