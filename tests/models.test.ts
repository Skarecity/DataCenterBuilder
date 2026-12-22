import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ComponentKind } from '@/catalog/schema'
import { modelKey, MODELS, type ModelKey } from '@/engine/model-keys'
import type { ModelInfo, ModelManifest, Vec3 } from '@/engine/scene'

const PUBLIC = resolve(import.meta.dirname, '../public')
const manifest = JSON.parse(readFileSync(join(PUBLIC, 'models/manifest.json'), 'utf8')) as ModelManifest
const keys = Object.keys(MODELS) as ModelKey[]
const RACK_UNIT = 0.04445

interface Gltf {
  nodes: { name?: string; mesh?: number; translation?: Vec3; rotation?: [number, number, number, number]; extras?: Record<string, unknown> }[]
  meshes: { primitives: { attributes: Record<string, number>; indices: number; material: number }[] }[]
  accessors: { count: number; min?: number[]; max?: number[] }[]
  materials: { name: string }[]
  extensionsRequired?: string[]
}

function readGlb(key: string): Gltf {
  const file = readFileSync(join(PUBLIC, 'models', `${key}.glb`))
  expect(file.toString('latin1', 0, 4)).toBe('glTF')
  expect(file.readUInt32LE(8)).toBe(file.length)
  return JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12))) as Gltf
}

/** Overall box, from each mesh's own corners moved to where its node stands. Parts only ever turn about the upright axis. */
function bounds(g: Gltf): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity]
  for (const node of g.nodes) {
    if (node.mesh === undefined) continue
    const [qx, qy, qz, qw] = node.rotation ?? [0, 0, 0, 1], at = node.translation ?? [0, 0, 0]
    expect(Math.abs(qx) + Math.abs(qz)).toBeLessThan(1e-6)
    const cos = 1 - 2 * qy * qy, sin = 2 * qw * qy
    for (const p of g.meshes[node.mesh]!.primitives) {
      const box = g.accessors[p.attributes['POSITION']!]!
      for (const x of [box.min![0]!, box.max![0]!]) for (const y of [box.min![1]!, box.max![1]!]) for (const z of [box.min![2]!, box.max![2]!]) {
        const q = [x * cos + z * sin + at[0], y + at[1], -x * sin + z * cos + at[2]]
        q.forEach((v, i) => { min[i] = Math.min(min[i]!, v); max[i] = Math.max(max[i]!, v) })
      }
    }
  }
  return { min, max }
}

const triangles = (g: Gltf) => g.nodes.reduce((n, node) => n + (node.mesh === undefined ? 0 : g.meshes[node.mesh]!.primitives.reduce((t, p) => t + g.accessors[p.indices]!.count / 3, 0)), 0)

describe('hardware models', () => {
  it('there is one for every key and none left over', () => {
    expect(Object.keys(manifest).sort()).toEqual([...keys].sort())
    expect(readdirSync(join(PUBLIC, 'models')).filter((f) => f.endsWith('.glb')).sort()).toEqual(keys.map((k) => `${k}.glb`).sort())
  })

  it('models and pictures together download in under 25 MB', () => {
    const size = ['models', 'textures'].flatMap((d) => readdirSync(join(PUBLIC, d)).map((f) => statSync(join(PUBLIC, d, f)).size)).reduce((a, b) => a + b, 0)
    expect(size).toBeLessThan(25e6)
  })

  describe.each(keys)('%s', (key) => {
    const spec = MODELS[key], info: ModelInfo = manifest[key]!, glb = readGlb(key)

    it('is the size the layout expects, within 2 mm', () => {
      const { min, max } = bounds(glb), [w, h, d] = spec.size
      const want = { min: [-w / 2, 0, -d], max: [w / 2, h, 0] }
      for (let i = 0; i < 3; i++) {
        expect(Math.abs(min[i]! - want.min[i]!)).toBeLessThanOrEqual(0.002)
        expect(Math.abs(max[i]! - want.max[i]!)).toBeLessThanOrEqual(0.002)
        expect(Math.abs(info.size[i]! - spec.size[i]!)).toBeLessThanOrEqual(0.002)
      }
      expect(info.rackUnits).toBe(spec.units)
      if (spec.units) expect(max[1]! - min[1]!).toBeLessThanOrEqual(spec.units * RACK_UNIT + 1e-6)
    })

    it('has every part of the manifest as a node, described the same way', () => {
      const nodes = new Map(glb.nodes.map((n) => [n.name, n]))
      expect(new Set(info.parts.map((p) => p.id)).size).toBe(info.parts.length)
      expect(glb.nodes.filter((n) => n.mesh !== undefined).length).toBe(info.parts.length)
      for (const part of info.parts) {
        const extras = nodes.get(part.name)?.extras
        expect(extras, part.name).toMatchObject({ part: part.id, component: part.component, label: part.label })
        expect(ComponentKind.options).toContain(part.component)
        ;(extras!['explode'] as number[]).forEach((v, i) => expect(v).toBeCloseTo(part.explode[i]!, 4))
      }
    })

    it('has its ports on the front or the rear, inside its outline', () => {
      const [w, h, d] = spec.size
      expect(new Set(info.ports.map((p) => p.id)).size).toBe(info.ports.length)
      for (const { id, pos: [x, y, z] } of info.ports) {
        expect(Math.min(Math.abs(z), Math.abs(z + d)), id).toBeLessThanOrEqual(0.045)
        expect(Math.abs(x), id).toBeLessThanOrEqual(w / 2 + 0.002)
        expect(y, id).toBeGreaterThanOrEqual(0)
        expect(y, id).toBeLessThanOrEqual(h)
      }
    })

    it('is light enough to draw many of, and needs no decoder', () => {
      expect(triangles(glb)).toBeLessThan(25_000)
      expect(glb.extensionsRequired ?? []).toEqual([])
    })

    if (spec.units) it('has a front and a rear picture', () => {
      for (const side of ['front', 'rear']) {
        const path = join(PUBLIC, 'textures', `${key}-${side}.webp`)
        expect(existsSync(path), path).toBe(true)
        expect(readFileSync(path).toString('latin1', 8, 12)).toBe('WEBP')
      }
    })
  })

  it('gives every machine two ways to be fed, except those that really have one or none', () => {
    const single = new Set(['tape-autoloader-1u']), none = new Set(['rack-42u', 'patch-panel-1u', 'blank-1u', 'rear-door-cooler', 'rack-pdu'])
    for (const key of keys) {
      const inlets = manifest[key]!.ports.filter((p) => p.kind === 'power').length
      if (!none.has(key)) expect(inlets, key).toBeGreaterThanOrEqual(single.has(key) ? 1 : 2)
    }
  })

  it('shows a chassis switch as one, with line cards and supervisors that come out', () => {
    expect(modelKey('cisco-catalyst-6500')).toBe('lan-chassis-10u')
    expect(modelKey('cisco-nexus-7000')).toBe('lan-chassis-10u')
    expect(modelKey('cisco-catalyst-9500')).toBe('lan-switch-36q')
    const { parts, ports } = manifest['lan-chassis-10u']!
    const out = (prefix: string) => parts.filter((p) => p.id.startsWith(prefix) && p.explode[2] > 0).length
    expect([out('line-card-'), out('supervisor-'), out('psu-'), out('fan-tray')]).toEqual([5, 2, 2, 1])
    expect(ports.filter((p) => p.kind === 'eth').length).toBeGreaterThan(200)
  })

  it('tells the layout where equipment mounts in the rack', () => {
    expect(manifest['rack-42u']).toMatchObject({ railY: 0.09, railZ: 0.075 })
  })
})
