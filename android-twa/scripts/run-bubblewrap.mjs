import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const args = process.argv.slice(2)
const { values, positionals } = parseArgs({
  args,
  options: { config: { type: 'string' } },
  allowPositionals: true,
  strict: false,
})
const defaultConfig = join(homedir(), '.bubblewrap', 'config.json')
const configPath = values.config ?? defaultConfig

function checkConfig(path) {
  const config = JSON.parse(readFileSync(path, 'utf8'))
  if (!config?.jdkPath || !config?.androidSdkPath) {
    throw new Error('Set jdkPath and androidSdkPath before running Bubblewrap.')
  }
}

try {
  // Bubblewrap downloads and extracts toolchains when either path is missing.
  checkConfig(configPath)
  if (positionals.includes('doctor') && configPath !== defaultConfig) checkConfig(defaultConfig)
} catch (error) {
  console.error(`Configure an existing JDK and Android SDK using docs/android-twa.md. ${error.message}`)
  process.exit(1)
}

const bubblewrap = fileURLToPath(new URL('../node_modules/@bubblewrap/cli/bin/bubblewrap.js', import.meta.url))
const result = spawnSync(process.execPath, [bubblewrap, ...args], { stdio: 'inherit' })
if (result.error) throw result.error
process.exitCode = result.status ?? 1
