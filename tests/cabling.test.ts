import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { cableKind } from '@/engine/cabling'
import { buildScene } from '@/engine/layout'
import { groupBy } from '@/engine/layout-racks'
import { nominalManifest } from '@/engine/models'
import { Link } from '@/model/environment'
import type { ModelManifest, Scene, SceneCable, Vec3 } from '@/engine/scene'
import { northgate } from './fixtures'
import { bigEnv, box, dist, emptyCatalog, envOf, furnitureBox, toLocal, toWorld } from './layout-helpers'

const none = emptyCatalog(), manifest = nominalManifest()
/** The manifest the model builder wrote, over the nominal one as the app does it. Nominal alone until it exists. */
const built: ModelManifest = (() => { try { return { ...manifest, ...JSON.parse(readFileSync(resolve(import.meta.dirname, '../public/models/manifest.json'), 'utf8')) } } catch { return manifest } })()
const wide = () => envOf({
  sites: [{ id: 's', name: 'Main', role: 'production' }, { id: 'dr', name: 'DR', role: 'dr', distanceKm: 60 }, { id: 'cl', name: 'Cloud', role: 'cloud', kind: 'cloud' }],
  devices: [
    { id: 'z', name: 'Z', siteId: 's', productId: 'ibm-z16' }, { id: 'ds', name: 'DS', siteId: 's', productId: 'ibm-ds8a50' },
    ...Array.from({ length: 80 }, (_, i) => ({ id: `x${i}`, name: `X${i}`, siteId: 's', productId: 'dell-poweredge-r760' })),
    { id: 'swa', name: 'A', siteId: 's', productId: 'ibm-san64b-7' }, { id: 'swb', name: 'B', siteId: 's', productId: 'ibm-san64b-7' }, { id: 'crac', name: 'CRAC', siteId: 's', productId: 'generic-crac' },
    { id: 'rswa', name: 'RA', siteId: 'dr', productId: 'ibm-san64b-7' }, { id: 'rds', name: 'RDS', siteId: 'dr', productId: 'ibm-ds8a50' },
    ...Array.from({ length: 6 }, (_, i) => ({ id: `c${i}`, name: `C${i}`, siteId: 'cl', productId: 'ibm-power-virtual-server' })),
  ],
  links: [
    { id: 'f1', a: 'z', b: 'ds', kind: 'ficon', purpose: 'san', count: 4 },
    ...Array.from({ length: 80 }, (_, i) => [
      { id: `a${i}`, a: `x${i}`, b: 'swa', kind: 'fc' as const, purpose: 'san' as const, fabric: 'A' as const },
      { id: `b${i}`, a: `x${i}`, b: 'swb', kind: 'fc' as const, purpose: 'san' as const, fabric: 'B' as const },
    ]).flat(),
    { id: 'isl', a: 'swa', b: 'rswa', kind: 'dark-fibre', purpose: 'isl', fabric: 'A', count: 2 },
    { id: 'rep', a: 'ds', b: 'rds', kind: 'dark-fibre', purpose: 'replication', count: 2 },
    { id: 'cl1', a: 'x0', b: 'c4', kind: 'internet', purpose: 'cloud' }, { id: 'cl2', a: 'c0', b: 'c5', kind: 'eth', purpose: 'lan' },
    { id: 'm', a: 'crac', b: 'x3', kind: 'eth', purpose: 'mgmt' },
  ],
})
/** Switches with data ports on the front and power at the back, as they are really built. */
const frontPorts: ModelManifest = Object.fromEntries(Object.entries(manifest).map(([k, m]) => [k, /switch|director/.test(k) ? { ...m, ports: m.ports.map((p) => (p.kind === 'power' ? p : { ...p, pos: [p.pos[0], p.pos[1], -0.004] as Vec3 })) } : m]))
const scenes: [string, ModelManifest, (m: ModelManifest) => Scene][] = [
  ['northgate', manifest, (m) => buildScene(northgate(), none, m)], ['three sites', manifest, (m) => buildScene(wide(), none, m)], ['200 devices', manifest, (m) => buildScene(bigEnv(200), none, m)],
  ['with power', manifest, (m) => buildScene(northgate(), none, m, { powerCables: true })],
  ['northgate, ports in front', frontPorts, (m) => buildScene(northgate(), none, m, { powerCables: true })], ['three sites, ports in front', frontPorts, (m) => buildScene(wide(), none, m, { powerCables: true })],
  ['northgate, built models', built, (m) => buildScene(northgate(), none, m, { powerCables: true })], ['three sites, built models', built, (m) => buildScene(wide(), none, m, { powerCables: true })],
]

const anchors = (s: Scene, id: string, m = manifest) => {
  const d = s.devices.find((x) => x.deviceId === id)!
  return m[d.model]!.ports.map((p) => ({ ...p, world: toWorld(d, p.pos) }))
}
const nearest = (s: Scene, id: string, p: Vec3, m = manifest) => anchors(s, id, m).map((a) => ({ id: a.id, kind: a.kind, d: dist(a.world, p) })).sort((a, b) => a.d - b.d)[0]!
const segments = (c: SceneCable) => c.points.slice(1).map((p, i) => [c.points[i]!, p] as const)
const isPower = (c: SceneCable) => c.kind === 'power-a' || c.kind === 'power-b'

/** Does an axis-aligned segment pass through the inside of a box? */
const hits = (a: Vec3, b: Vec3, min: Vec3, max: Vec3) => [0, 1, 2].every((i) => Math.min(a[i]!, b[i]!) < max[i]! - 1e-4 && Math.max(a[i]!, b[i]!) > min[i]! + 1e-4)

describe.each(scenes)('cables: %s', (_, models, make) => {
  const s = make(models)
  const device = new Map(s.devices.map((d) => [d.deviceId, d]))
  it('start and end at a real port on each device', () => {
    for (const c of s.cables) {
      expect(nearest(s, c.fromDeviceId, c.points[0]!, models).d, c.id).toBeLessThan(0.05)
      if (!isPower(c)) expect(nearest(s, c.toDeviceId, c.points.at(-1)!, models).d, c.id).toBeLessThan(0.05)
    }
  })
  it('turn at right angles and report their length', () => {
    for (const c of s.cables) {
      for (const [a, b] of segments(c)) expect([0, 1, 2].filter((i) => Math.abs(a[i]! - b[i]!) > 1e-4).length, c.id).toBe(1)
      expect(c.lengthM).toBeCloseTo(segments(c).reduce((n, [a, b]) => n + dist(a, b), 0), 1)
    }
  })
  it('never cross the equipment space of a rack, or a floor-standing machine', () => {
    for (const c of s.cables) for (const [i, [a, b]] of segments(c).entries()) {
      const plug = i === 0 ? c.fromDeviceId : i === c.points.length - 2 ? c.toDeviceId : undefined
      for (const r of s.racks) {
        if (plug && device.get(plug)?.rackId === r.rackId) continue // the plug's own rack unit
        const m = box({ ...r, position: toWorld(r, [0, 0.09, -0.075]), size: [0.48, r.units * 0.04445, 0.905] })
        expect(hits(a, b, m.min, m.max), `${c.id} through ${r.name}`).toBe(false)
      }
      for (const d of s.devices) if (!d.rackId && d.deviceId !== plug) { const m = box(d); expect(hits(a, b, m.min, m.max), `${c.id} through ${d.name}`).toBe(false) }
    }
  })
  it('keep fabric A and power A on one side of every rack, B on the other', () => {
    let seen = 0
    for (const c of s.cables) {
      const side = /-a$/.test(c.kind) ? -1 : /-b$/.test(c.kind) ? 1 : 0
      if (!side) continue
      for (const id of [c.fromDeviceId, c.toDeviceId]) {
        const r = s.racks.find((r) => r.rackId === device.get(id)?.rackId)
        if (!r) continue
        for (const [a, b] of segments(c)) if (Math.abs(a[1] - b[1]) > 0.01) {
          const p = toLocal(r, a)
          if (Math.abs(p[0]) > 0.3 || p[2] > 0 || p[2] < -1.1) continue
          expect(Math.sign(p[0]), c.id).toBe(side)
          expect(Math.abs(p[0])).toBeGreaterThan(0.2413)
          seen++
        }
      }
    }
    if (s.cables.some((c) => c.kind === 'fc-a')) expect(seen).toBeGreaterThan(0)
  })
  it('do not lie exactly on top of each other in the vertical channels', () => {
    const at = new Map<string, number>()
    for (const c of s.cables) { const k = c.points.slice(1, 4).flat().map((n) => n.toFixed(3)).join(); at.set(k, (at.get(k) ?? 0) + 1) }
    expect(Math.max(...at.values())).toBe(1)
  })
})

describe('cable details', () => {
  it('stay inside the rack when both ends share one', () => {
    const s = buildScene(northgate(), none, manifest)
    const l1 = s.cables.filter((c) => c.linkId === 'l1'), r = s.racks.find((x) => x.rackId === 'r1')!
    expect(l1).toHaveLength(2)
    for (const p of l1.flatMap((c) => c.points)) expect(p[1]).toBeLessThan(r.size[1])
    // between racks: over the top
    const l12 = s.cables.find((c) => c.linkId === 'l12')!
    expect(Math.max(...l12.points.map((p) => p[1]))).toBeGreaterThan(r.size[1])
  })
  it('spread strands over ports and reuse none until all of that kind are taken', () => {
    const s = buildScene(northgate(), none, manifest)
    for (const id of ['p9', 'fs', 'swa', 'swb', 'core']) {
      const used = s.cables.flatMap((c) => [c.fromDeviceId === id ? c.points[0]! : null, c.toDeviceId === id ? c.points.at(-1)! : null]).filter((p) => !!p).map((p) => nearest(s, id, p))
      const byKind = groupBy(used, (u) => u.kind)
      for (const [kind, list] of byKind) expect(new Set(list.map((u) => u.id)).size, `${id} ${kind}`).toBe(Math.min(list.length, anchors(s, id).filter((a) => a.kind === kind).length))
    }
  })
  it('land a pair of strands on both controllers of an array', () => {
    const s = buildScene(northgate(), none, manifest)
    const ys = s.cables.filter((c) => c.linkId === 'l3').map((c) => c.points[0]![1])
    expect(Math.abs(ys[0]! - ys[1]!)).toBeGreaterThan(0.02)
  })
  it('leave a site through its carrier panel, both ends', () => {
    const s = buildScene(wide(), none, manifest)
    for (const [id, sites] of [['isl', ['s', 'dr']], ['rep', ['s', 'dr']], ['cl1', ['s', 'cl']]] as const) for (const c of s.cables.filter((c) => c.linkId === id)) for (const site of sites) {
      const p = s.furniture.find((f) => f.kind === 'carrier-panel' && f.siteId === site)!, b = furnitureBox(p)
      expect(segments(c).some(([x, y]) => hits(x, y, b.min, b.max)), `${id} at ${site}`).toBe(true)
    }
  })
  it('do not cross another site on the way', () => {
    const s = buildScene(wide(), none, manifest)
    const dr = s.sites.find((x) => x.siteId === 'dr')!
    const min: Vec3 = [dr.origin[0] - dr.size[0] / 2, 0, dr.origin[2] - dr.size[2] / 2], max: Vec3 = [dr.origin[0] + dr.size[0] / 2, dr.size[1], dr.origin[2] + dr.size[2] / 2]
    for (const c of s.cables.filter((c) => c.linkId === 'cl1')) for (const [a, b] of segments(c)) expect(hits(a, b, min, max)).toBe(false)
  })
  it('add power only when asked, one cord per feed', () => {
    const env = northgate()
    expect(buildScene(env, none, manifest).cables.some(isPower)).toBe(false)
    const count = (feeds: number) => { env.sites[0]!.powerFeeds = feeds; return buildScene(env, none, manifest, { powerCables: true }).cables.filter((c) => isPower(c) && c.fromDeviceId === 'p9').map((c) => c.kind) }
    expect(count(2)).toEqual(['power-a', 'power-b'])
    expect(count(1)).toEqual(['power-a', 'power-a'])
  })
  it('ignore links that end nowhere or loop back', () => {
    const env = northgate()
    env.links = [Link.parse({ id: 'x', a: 'p9', b: 'gone', kind: 'fc', purpose: 'san' }), Link.parse({ id: 'y', a: 'p9', b: 'p9', kind: 'fc', purpose: 'san' })]
    expect(buildScene(env, none, manifest).cables).toEqual([])
  })
  it('classify by kind, purpose and fabric', () => {
    const k = (l: object) => cableKind(Link.parse({ id: 'l', a: 'a', b: 'b', ...l }))
    expect(k({ kind: 'fc', purpose: 'san', fabric: 'A' })).toBe('fc-a')
    expect(k({ kind: 'dark-fibre', purpose: 'isl', fabric: 'B' })).toBe('fc-b')
    expect(k({ kind: 'fc', purpose: 'backup', fabric: 'A' })).toBe('backup')
    expect(k({ kind: 'dark-fibre', purpose: 'replication' })).toBe('replication')
    expect(k({ kind: 'eth', purpose: 'mgmt' })).toBe('mgmt')
    expect(k({ kind: 'eth', purpose: 'san' })).toBe('lan')
    expect(k({ kind: 'eth', purpose: 'isl' })).toBe('lan')
    expect(k({ kind: 'ficon', purpose: 'san' })).toBe('ficon')
    expect(k({ kind: 'sas', purpose: 'san' })).toBe('sas')
    expect(k({ kind: 'internet', purpose: 'wan' })).toBe('wan')
    expect(k({ kind: 'internet', purpose: 'cloud' })).toBe('cloud')
  })
})
