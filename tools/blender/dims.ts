/**
 * Compares the size of each 3D model with the measured size of every product it stands for.
 *   npx tsx tools/blender/dims.ts            products whose model is more than 5 percent off in some direction
 *   npx tsx tools/blender/dims.ts --all      every product that has a size in the catalog
 */
import { loadCatalog } from '../../src/catalog/node'
import { MODELS } from '../../src/engine/model-keys'
import { modelFor } from '../../src/engine/models'
import type { Device } from '../../src/model/environment'

const all = process.argv.includes('--all'), catalog = loadCatalog(), TOLERANCE = 0.05
const axes = [['width', 'widthMm'], ['height', 'heightMm'], ['depth', 'depthMm']] as const
let compared = 0, off = 0, unmeasured = 0

for (const product of [...catalog.products.values()].sort((a, b) => a.id.localeCompare(b.id))) {
  const body = product.physical
  if (!body) continue
  const { key } = modelFor({ id: 'x', name: 'x', siteId: 's', productId: product.id, config: {} } as unknown as Device, catalog)
  const spec = MODELS[key], notes: string[] = []
  let known = false
  axes.forEach(([axis, field], i) => {
    const real = body[field]
    if (!real) return
    known = true
    if (axis === 'width' && spec.units && real >= 420 && real <= 500) return // body or ear width, both are 19 inch equipment
    const model = spec.size[i]! * 1000, error = (model - real) / real
    if (all || Math.abs(error) > TOLERANCE) notes.push(`${axis} ${real} mm, model ${Math.round(model)} (${error > 0 ? '+' : ''}${Math.round(error * 100)}%)`)
  })
  const units = body.floorStanding ? 0 : body.rackUnits
  if (units !== undefined && units !== spec.units) notes.push(`${units}U, model ${spec.units}U`)
  if (!known) unmeasured++
  else compared++
  if (notes.length) { off++; console.log(`${product.id.padEnd(36)} ${key.padEnd(20)} ${notes.join('; ')}  [${body.confidence}]`) }
}
console.log(`\n${compared} products with a stated size, ${unmeasured} without; ${off} listed.`)
