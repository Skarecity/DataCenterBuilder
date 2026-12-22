import { Catalog } from '@/catalog/load'
import { CatalogFile } from '@/catalog/schema'
import type { LimitId } from '@/catalog/registry'
import { Environment, type EnvironmentInput } from '@/model/environment'
import type { Scene, SceneFurniture, Vec3 } from '@/engine/scene'

type Body = { category?: string; floorStanding?: boolean; rackUnits?: number; weightKg?: number; typicalW?: number; maxW?: number; powerSupplies?: string }

/** A catalog holding only physical data, so layout tests do not depend on research. */
export function bodyCatalog(products: Record<string, Body> = {}, limits: Partial<Record<LimitId, number>> = {}): Catalog {
  return new Catalog([CatalogFile.parse({
    scope: 'test', researchedOn: '2026-12-22', sources: [],
    products: Object.entries(products).map(([id, { category = 'server', ...physical }]) => ({
      id, vendor: 'Test', family: 'Test', name: id, category, status: 'current',
      oneLiner: 'A product that exists only in tests.', explain: 'x'.repeat(90),
      physical: { ...physical, src: [], confidence: 'estimated' },
    })),
    limits: Object.entries(limits).map(([id, value]) => ({ id, label: id, value, unit: 'x', src: [], confidence: 'estimated' })),
  })])
}

export const emptyCatalog = () => new Catalog([])

export function envOf(input: Partial<EnvironmentInput>): Environment {
  return Environment.parse({ schema: 1, name: 'Test', sites: [{ id: 's', name: 'Main', role: 'production' }], ...input })
}

/** Local point to world, for anything with a position and a rotation about Y. */
export function toWorld(at: { position: Vec3; rotationY: number }, p: Vec3): Vec3 {
  const c = Math.cos(at.rotationY), s = Math.sin(at.rotationY)
  return [at.position[0] + p[0] * c + p[2] * s, at.position[1] + p[1], at.position[2] - p[0] * s + p[2] * c]
}
export function toLocal(at: { position: Vec3; rotationY: number }, p: Vec3): Vec3 {
  const c = Math.cos(at.rotationY), s = Math.sin(at.rotationY)
  const x = p[0] - at.position[0], z = p[2] - at.position[2]
  return [x * c - z * s, p[1] - at.position[1], x * s + z * c]
}
export const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

/** World-space box of something in the device frame: origin at bottom front centre, body towards -Z. */
export function box(o: { position: Vec3; rotationY: number; size: Vec3 }): { min: Vec3; max: Vec3 } {
  const [w, h, d] = o.size
  const a = toWorld(o, [-w / 2, 0, 0]), b = toWorld(o, [w / 2, h, -d])
  return { min: [Math.min(a[0], b[0]), a[1], Math.min(a[2], b[2])], max: [Math.max(a[0], b[0]), b[1], Math.max(a[2], b[2])] }
}
/** Furniture with a 3D model uses the model frame. The rest are plain boxes: centre of the bottom face, size along world x, y, z. */
export function furnitureBox(f: SceneFurniture): { min: Vec3; max: Vec3 } {
  if (['crac', 'ups', 'pdu-floor', 'generator'].includes(f.kind)) return box(f)
  const [x, y, z] = f.position, [w, h, d] = f.size
  return { min: [x - w / 2, y, z - d / 2], max: [x + w / 2, y + h, z + d / 2] }
}
export const overlaps = (a: { min: Vec3; max: Vec3 }, b: { min: Vec3; max: Vec3 }, slack = 1e-3) =>
  [0, 1, 2].every((i) => a.min[i]! < b.max[i]! - slack && b.min[i]! < a.max[i]! - slack)

/** A large, dull environment: racks of servers, arrays, switches, everything cabled. */
export function bigEnv(devices: number): Environment {
  const d: NonNullable<EnvironmentInput['devices']> = [], links: NonNullable<EnvironmentInput['links']> = []
  for (let i = 0; i < 8; i++) d.push({ id: `sw${i}`, name: `SW${i}`, siteId: 's', productId: i < 4 ? 'ibm-san64b-7' : 'cisco-nexus-93180yc-fx3' })
  for (let i = 8; i < devices; i++) {
    d.push({ id: `d${i}`, name: `D${i}`, siteId: 's', productId: ['ibm-power-s1022', 'dell-poweredge-r760', 'ibm-flashsystem-7300', 'hpe-proliant-dl360-gen11'][i % 4] })
    links.push({ id: `a${i}`, a: `d${i}`, b: `sw${(i % 2) * 2}`, kind: 'fc', purpose: 'san', fabric: 'A', count: 2 })
    links.push({ id: `b${i}`, a: `d${i}`, b: `sw${(i % 2) * 2 + 1}`, kind: 'fc', purpose: 'san', fabric: 'B', count: 2 })
    links.push({ id: `e${i}`, a: `d${i}`, b: `sw${4 + (i % 4)}`, kind: 'eth', purpose: 'lan', count: 2 })
  }
  return envOf({ devices: d, links })
}

/** Every rack unit used in a rack, with who uses it. Throws on a clash. */
export function unitsIn(scene: Scene, rackId: string): Map<number, string> {
  const out = new Map<number, string>()
  for (const d of scene.devices) if (d.rackId === rackId && d.u) for (let u = d.u; u < d.u + d.units; u++) {
    if (out.has(u)) throw new Error(`U${u} of ${rackId} holds both ${out.get(u)} and ${d.name}`)
    out.set(u, d.name)
  }
  return out
}
