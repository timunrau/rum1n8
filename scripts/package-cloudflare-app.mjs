import { access, copyFile, mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  cleanBuildOutputDir,
  getWorkerAssetsDir,
  getWorkerBundleDir,
  writeAssets,
  writeRootConfig,
  writeWorkerConfig,
} from '@cloudflare/build-output-utils'
import { loadAndParseConfig } from '@cloudflare/config'

const [assetsDirectory, option] = process.argv.slice(2)
if (!assetsDirectory || (option && option !== '--staging')) {
  throw new Error('Usage: node scripts/package-cloudflare-app.mjs <app assets directory> [--staging]')
}

const root = fileURLToPath(new URL('../cloudflare/app/', import.meta.url))
const sourceDirectory = resolve(assetsDirectory)
const buildContext = { mode: option ? 'staging' : 'production', isPreview: false }
const { config } = await loadAndParseConfig(join(root, 'cloudflare.config.ts'), buildContext)

await Promise.all(['app/index.html', 'sw.js', '.well-known/assetlinks.json']
  .map((path) => access(join(sourceDirectory, path))))
await cleanBuildOutputDir(root)
await writeAssets({ root, sourceDirectory })
await copyFile(join(root, '_headers'), join(getWorkerAssetsDir(root), '_headers'))

const mainModule = 'worker.js'
const bundleDir = getWorkerBundleDir(root)
await mkdir(bundleDir, { recursive: true })
await copyFile(join(root, mainModule), join(bundleDir, mainModule))
await writeWorkerConfig({
  root,
  config: config.worker,
  manifest: { type: 'complete', mainModule, modules: { [mainModule]: { type: 'esm' } } },
})
await writeRootConfig({ root, buildContext })
