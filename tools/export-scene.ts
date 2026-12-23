/**
 * Lays out an environment and writes the scene for the Blender renderer.
 *   npm run scene:export -- env.json scene.json [--power]
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { loadCatalog } from '../src/catalog/node'
import { buildScene } from '../src/engine/layout'
import { nominalManifest } from '../src/engine/models'
import type { ModelManifest } from '../src/engine/scene'
import { checkReferences, Environment } from '../src/model/environment'

const [from, to] = process.argv.slice(2).filter((a) => !a.startsWith('--'))
if (!from || !to) stop('Usage: npm run scene:export -- env.json scene.json [--power]')

const env = Environment.safeParse(read(from!))
if (!env.success) stop(`${from} is not an environment file:\n${env.error.issues.slice(0, 10).map((i) => `  ${i.path.join('.') || '(top level)'}: ${i.message}`).join('\n')}`)
for (const problem of checkReferences(env.data!)) console.warn(`warn  ${problem}`)

const path = resolve(import.meta.dirname, '../public/models/manifest.json')
const built = existsSync(path)
if (!built) console.warn('warn  public/models/manifest.json is missing, so nominal model sizes and ports are used')
const scene = buildScene(env.data!, loadCatalog(), built ? (read(path) as ModelManifest) : nominalManifest(), { powerCables: process.argv.includes('--power') })
writeFileSync(to!, JSON.stringify(scene))
console.log(`${to}: ${scene.sites.length} sites, ${scene.racks.length} racks, ${scene.devices.length} devices, ${scene.cables.length} cables`)

function read(file: string): unknown {
  try { return JSON.parse(readFileSync(file, 'utf8')) } catch (e) { return stop(`Cannot read ${file}: ${(e as Error).message}`) }
}
function stop(message: string): never {
  console.error(message)
  process.exit(1)
}
