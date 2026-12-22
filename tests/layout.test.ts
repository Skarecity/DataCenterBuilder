import { describe, expect, it } from 'vitest'
import { buildScene, completeRacks } from '@/engine/layout'
import { nominalManifest } from '@/engine/models'
import { checkReferences, type EnvironmentInput } from '@/model/environment'
import type { Scene } from '@/engine/scene'
import { northgate } from './fixtures'
import { bigEnv, bodyCatalog, box, emptyCatalog, envOf, furnitureBox, overlaps, toLocal, unitsIn } from './layout-helpers'

const none = emptyCatalog()
const manifest = nominalManifest()
const scene = (env = northgate(), c = none) => buildScene(env, c, manifest)
const rack = (id = 'r', units = 42) => ({ id, siteId: 's', name: id.toUpperCase(), units })
type D = NonNullable<EnvironmentInput['devices']>[number]
const d = (id: string, productId: string, more: Partial<D> = {}): D => ({ id, name: id, siteId: 's', productId, ...more })
const uOf = (env: ReturnType<typeof envOf>, id: string) => env.devices.find((x) => x.id === id)!.u!

describe('completeRacks', () => {
  it('gives every rackable device a rack and a unit, marked as assumed, without touching its input', () => {
    const before = northgate(), copy = structuredClone(before)
    const env = completeRacks(before, none)
    expect(before).toEqual(copy)
    expect(checkReferences(env)).toEqual([])
    for (const x of env.devices) { expect(x.rackId, x.name).toBeTruthy(); expect(x.u, x.name).toBeGreaterThan(0) }
    const p8 = env.devices.find((x) => x.id === 'p8')!
    expect(p8.assumed.map((a) => a.field).sort()).toEqual(['rackId', 'u'])
    expect(env.racks.find((r) => r.id === p8.rackId)!.assumed).toHaveLength(1)
    expect(env.devices.find((x) => x.id === 'p9')).toMatchObject({ rackId: 'r1', assumed: [{ field: 'u' }] })
  })
  it('changes nothing the second time', () => {
    const once = completeRacks(northgate(), none)
    expect(completeRacks(once, none)).toEqual(once)
  })
  it('puts network gear at the top, servers in the middle, storage and UPS at the bottom, console at eye level', () => {
    const env = completeRacks(envOf({ racks: [rack()], devices: ['ibm-san24b-6', 'ibm-power-s1022', 'ibm-flashsystem-7300', 'generic-ups', 'cisco-nexus-93180yc-fx3', 'generic-kvm-console', 'dell-poweredge-r760'].map((p, i) => d(`d${i}`, p, { rackId: 'r' })) }), none)
    const [san, power, flash, ups, lan, kvm, x86] = env.devices.map((x) => x.u!)
    expect(ups).toBeLessThan(flash!)
    expect(flash).toBeLessThan(Math.min(power!, x86!))
    expect(Math.max(power!, x86!)).toBeLessThan(kvm!)
    expect(kvm).toBeGreaterThanOrEqual(26)
    expect(kvm).toBeLessThanOrEqual(34)
    expect(Math.min(san!, lan!)).toBeGreaterThan(38)
  })
  it('sits heavy equipment below light', () => {
    const c = bodyCatalog({ heavy: { rackUnits: 4, weightKg: 120 }, mid: { rackUnits: 2, weightKg: 35 }, light: { rackUnits: 1, weightKg: 12 } })
    const env = completeRacks(envOf({ racks: [rack()], devices: [d('l', 'light', { rackId: 'r' }), d('m', 'mid', { rackId: 'r' }), d('h', 'heavy', { rackId: 'r' })] }), c)
    expect(uOf(env, 'h')).toBe(1)
    expect(uOf(env, 'h')).toBeLessThan(uOf(env, 'm'))
    expect(uOf(env, 'm')).toBeLessThan(uOf(env, 'l'))
  })
  it('honours a unit the client gave and packs around it', () => {
    const env = completeRacks(envOf({ racks: [rack()], devices: [d('a', 'ibm-power-s924', { rackId: 'r', u: 1 }), d('b', 'dell-poweredge-r760', { rackId: 'r', u: 41 }), d('c', 'ibm-storwize-v5000', { rackId: 'r' }), d('e', 'ibm-san24b-6', { rackId: 'r' })] }), none)
    expect(env.devices[0]).toMatchObject({ rackId: 'r', u: 1, assumed: [] })
    expect(env.devices[1]).toMatchObject({ rackId: 'r', u: 41, assumed: [] })
    expect(uOf(env, 'c')).toBeGreaterThan(4)
    expect(uOf(env, 'e')).toBe(40)
  })
  it('honours a unit given without a rack', () => {
    const env = completeRacks(envOf({ racks: [rack()], devices: [d('a', 'ibm-power-s924', { u: 20 })] }), none)
    expect(env.devices[0]).toMatchObject({ rackId: 'r', u: 20 })
  })
  it('moves the later of two devices the client put in the same place, and says why', () => {
    const env = completeRacks(envOf({ racks: [rack()], devices: [d('a', 'ibm-power-s924', { rackId: 'r', u: 10 }), d('b', 'ibm-power-s924', { rackId: 'r', u: 12 })] }), none)
    expect(env.devices[0]!.u).toBe(10)
    expect(env.devices[1]!.u).not.toBe(12)
    expect(env.devices[1]!.assumed.find((x) => x.field === 'u')!.why).toMatch(/taken/)
  })
  it('spills a full rack into a new one marked assumed', () => {
    const env = completeRacks(envOf({ racks: [rack()], devices: Array.from({ length: 23 }, (_, i) => d(`d${i}`, 'dell-poweredge-r760', { rackId: 'r' })) }), none)
    expect(env.racks).toHaveLength(2)
    expect(env.racks[1]!.assumed.length).toBeGreaterThan(0)
    expect(env.devices.filter((x) => x.rackId === 'r')).toHaveLength(21)
    expect(env.devices.at(-1)!.assumed.find((x) => x.field === 'rackId')!.why).toMatch(/full/)
    for (const r of env.racks) unitsIn(scene(env), r.id)
  })
  it('spills when a rack it is choosing would pass the weight or heat limit', () => {
    const devices = Array.from({ length: 6 }, (_, i) => d(`d${i}`, 'srv'))
    const racks = (c: ReturnType<typeof bodyCatalog>) => completeRacks(envOf({ devices }), c).racks.length
    expect(racks(bodyCatalog({ srv: { rackUnits: 2, weightKg: 300 } }))).toBe(2)
    expect(racks(bodyCatalog({ srv: { rackUnits: 2, weightKg: 300 } }, { 'rack-static-load-kg': 2000 }))).toBe(1)
    expect(racks(bodyCatalog({ srv: { rackUnits: 2, typicalW: 6000 } }))).toBe(3)
  })
  it('believes the client about an overweight rack', () => {
    const env = completeRacks(envOf({ racks: [rack()], devices: Array.from({ length: 6 }, (_, i) => d(`d${i}`, 'srv', { rackId: 'r' })) }), bodyCatalog({ srv: { rackUnits: 2, weightKg: 300 } }))
    expect(env.racks).toHaveLength(1)
  })
  it('keeps new rack ids and names unique', () => {
    const env = completeRacks(envOf({ racks: [{ id: 'rack-s-1', siteId: 's', name: 'Rack 1', units: 2 }], devices: [d('a', 'ibm-power-s924'), d('b', 'dell-poweredge-r760')] }), none)
    expect(checkReferences(env)).toEqual([])
    expect(new Set(env.racks.map((r) => r.name)).size).toBe(env.racks.length)
  })
  it('leaves floor-standing machines and cloud devices out of racks', () => {
    const env = completeRacks(envOf({ sites: [{ id: 's', name: 'M', role: 'production' }, { id: 'c', name: 'C', role: 'cloud', kind: 'cloud' }], devices: [d('z', 'ibm-z16'), d('v', 'ibm-power-virtual-server', { siteId: 'c' })] }), none)
    expect(env.racks).toEqual([])
    expect(env.devices.every((x) => !x.rackId && !x.u)).toBe(true)
  })
})

describe('buildScene', () => {
  const mixed = () => envOf({
    sites: [{ id: 's', name: 'Main', role: 'production', generator: true }, { id: 'dr', name: 'DR', role: 'dr', distanceKm: 400 }, { id: 'cl', name: 'Cloud', role: 'cloud', kind: 'cloud' }],
    devices: [d('z', 'ibm-z16'), d('ds', 'ibm-ds8a50'), d('ts', 'ibm-ts4500'), d('p', 'ibm-power-e1080'), ...Array.from({ length: 60 }, (_, i) => d(`x${i}`, 'dell-poweredge-r760')),
      d('sw', 'ibm-san24b-6'), d('sw2', 'ibm-san24b-6', { siteId: 'dr' }), ...Array.from({ length: 5 }, (_, i) => d(`c${i}`, 'ibm-power-virtual-server', { siteId: 'cl' }))],
    links: [{ id: 'w', a: 'sw', b: 'sw2', kind: 'dark-fibre', purpose: 'isl', fabric: 'A' }, { id: 'c', a: 'p', b: 'c1', kind: 'internet', purpose: 'cloud' }],
  })
  const all: [string, () => Scene][] = [['northgate', () => scene()], ['mixed', () => scene(mixed())], ['200 devices', () => scene(bigEnv(200))]]

  it.each(all)('%s: no two devices share a rack unit, and each sits where its unit says', (_, make) => {
    const s = make()
    for (const r of s.racks) {
      expect(unitsIn(s, r.rackId).size).toBe(r.usedUnits)
      for (const x of s.devices.filter((x) => x.rackId === r.rackId)) {
        const p = toLocal(r, x.position)
        expect(p[1]).toBeCloseTo(0.09 + (x.u! - 1) * 0.04445, 3)
        expect(p[2]).toBeCloseTo(-0.075, 3)
      }
    }
  })
  it.each(all)('%s: nothing on the floor collides, and everything stands inside its room', (_, make) => {
    const s = make()
    const onFloor = [...s.racks.map((r) => ({ id: r.rackId, siteId: r.siteId, b: box(r) })), ...s.devices.filter((x) => !x.rackId).map((x) => ({ id: x.deviceId, siteId: x.siteId, b: box(x) })),
      ...s.furniture.filter((f) => ['crac', 'ups', 'pdu-floor', 'generator', 'carrier-panel'].includes(f.kind)).map((f) => ({ id: f.id, siteId: f.siteId, b: furnitureBox(f) }))]
    onFloor.forEach((a, i) => onFloor.slice(i + 1).forEach((b) => expect(overlaps(a.b, b.b), `${a.id} and ${b.id}`).toBe(false)))
    for (const { id, siteId, b } of onFloor) {
      const site = s.sites.find((x) => x.siteId === siteId)!
      if (id.includes('generator')) { expect(b.max[2]).toBeLessThan(site.origin[2] - site.size[2] / 2); continue }
      for (const i of [0, 2]) {
        expect(b.min[i]!, id).toBeGreaterThanOrEqual(site.origin[i]! - site.size[i]! / 2 - 1e-3)
        expect(b.max[i]!, id).toBeLessThanOrEqual(site.origin[i]! + site.size[i]! / 2 + 1e-3)
      }
    }
  })
  it.each(all)('%s: rows face a 1.2 m cold aisle, with at least 1 m behind and 0.9 m at the ends', (_, make) => {
    const s = make()
    for (const site of s.sites.filter((x) => x.kind !== 'cloud')) {
      const items = [...s.racks.filter((r) => r.siteId === site.siteId), ...s.devices.filter((x) => x.siteId === site.siteId && !x.rackId)]
      const rows = new Map<number, typeof items>()
      for (const i of items) rows.set(+i.position[2].toFixed(3), [...(rows.get(+i.position[2].toFixed(3)) ?? []), i])
      const fronts = [...rows.keys()].sort((a, b) => a - b)
      for (let i = 0; i + 1 < fronts.length; i++) {
        const a = rows.get(fronts[i]!)!, b = rows.get(fronts[i + 1]!)!
        if (Math.cos(a[0]!.rotationY) > 0) expect(fronts[i + 1]! - fronts[i]!).toBeCloseTo(1.2, 3)
        else expect(Math.min(...b.map((x) => box(x).min[2])) - Math.max(...a.map((x) => box(x).max[2]))).toBeGreaterThanOrEqual(0.999)
      }
      const furniture = s.furniture.filter((f) => f.siteId === site.siteId && ['crac', 'ups', 'pdu-floor'].includes(f.kind)).map(box)
      for (const i of items.map(box)) {
        expect(i.min[0] - (site.origin[0] - site.size[0] / 2)).toBeGreaterThanOrEqual(0.899)
        expect(site.origin[0] + site.size[0] / 2 - i.max[0]).toBeGreaterThanOrEqual(0.899)
        for (const f of furniture) expect(Math.max(f.min[0] - i.max[0], i.min[0] - f.max[0])).toBeGreaterThanOrEqual(0.899)
      }
      // racks start on floor tile lines measured from the room's corner
      for (const r of s.racks.filter((r) => r.siteId === site.siteId)) {
        const t = (box(r).min[0] - (site.origin[0] - site.size[0] / 2)) / 0.6
        expect(Math.abs(t - Math.round(t))).toBeLessThan(1e-2)
      }
    }
  })
  it('keeps sites apart, further when they are further apart', () => {
    const gap = (km: number) => {
      const s = scene(envOf({ sites: [{ id: 's', name: 'M', role: 'production' }, { id: 'b', name: 'B', role: 'dr', distanceKm: km }] }))
      const [a, b] = s.sites
      return b!.origin[0] - b!.size[0] / 2 - (a!.origin[0] + a!.size[0] / 2)
    }
    expect(gap(1)).toBeGreaterThan(2)
    expect(gap(100)).toBeGreaterThan(gap(1))
    expect(gap(5000)).toBeLessThan(gap(1) * 4)
  })
  it('keeps a small site small', () => {
    const [hq] = scene().sites
    expect(hq!.size[0] * hq!.size[2]).toBeLessThan(35)
  })
  it('gives an empty site a small room and an empty environment a scene', () => {
    const s = scene(envOf({}))
    expect(s.sites).toHaveLength(1)
    expect(s.sites[0]!.size[0]).toBeGreaterThan(2)
    expect(s).toMatchObject({ racks: [], devices: [], cables: [] })
  })
  it('draws a cloud as a pad with its services on it, not as a room', () => {
    const s = scene(mixed())
    const pad = s.furniture.find((f) => f.kind === 'cloud-pad')!
    expect(s.furniture.filter((f) => f.siteId === 'cl' && ['wall', 'crac', 'ups', 'tray'].includes(f.kind))).toEqual([])
    const on = s.devices.filter((x) => x.siteId === 'cl')
    expect(on).toHaveLength(5)
    for (const x of on) expect(x.position[1]).toBe(0)
    expect(furnitureBox(pad).max[1]).toBeCloseTo(0, 6) // its top is the floor the renderers draw
  })
  it('furnishes the room to match the site: UPS, feeds, generator, carrier panel', () => {
    const kinds = (site: object, extra: Partial<EnvironmentInput> = {}) => scene(envOf({ sites: [{ id: 's', name: 'M', role: 'production', ...site }], devices: Array.from({ length: 60 }, (_, i) => d(`x${i}`, 'dell-poweredge-r760')), ...extra })).furniture.map((f) => f.kind)
    expect(kinds({ ups: false })).not.toContain('ups')
    expect(kinds({ ups: true })).toContain('ups')
    expect(kinds({})).not.toContain('generator')
    expect(kinds({ generator: true })).toContain('generator')
    expect(kinds({ powerFeeds: 1 }).filter((k) => k === 'pdu-floor')).toHaveLength(1)
    expect(kinds({ powerFeeds: 2 }).filter((k) => k === 'pdu-floor')).toHaveLength(2)
    expect(kinds({})).not.toContain('carrier-panel')
    expect(scene(mixed()).furniture.filter((f) => f.kind === 'carrier-panel').map((f) => f.siteId).sort()).toEqual(['cl', 'dr', 's'])
    expect(kinds({})).toContain('tray')
    expect(scene(bigEnv(200)).furniture.filter((f) => f.kind === 'tray').length).toBeGreaterThan(3)
  })
  it('never draws half of a pair of feeds when the wall is short', () => {
    for (const watts of [200, 500, 900]) {
      const c = bodyCatalog({ srv: { rackUnits: 2, typicalW: watts } })
      const pdus = scene(envOf({ devices: Array.from({ length: 200 }, (_, i) => d(`x${i}`, 'srv')) }), c).furniture.filter((f) => f.kind === 'pdu-floor')
      expect(pdus.length).toBeGreaterThan(0)
      expect(pdus.filter((f) => f.label!.endsWith('A')).length).toBe(pdus.filter((f) => f.label!.endsWith('B')).length)
    }
  })
  it('says when room equipment is assumed, and does not double what the client listed', () => {
    const label = (n: number, ups?: boolean) => scene(envOf({ sites: [{ id: 's', name: 'M', role: 'production', ups }], devices: Array.from({ length: n }, (_, i) => d(`a${i}`, 'ibm-power-s924')) })).furniture.find((f) => f.kind === 'ups')?.label
    expect(label(1, true)).toBe('UPS')
    expect(label(60, true)).toBe('UPS')
    expect(label(60)).toMatch(/assumed/)
    expect(label(1)).toBeUndefined() // a room this small may well have none
    const s = scene(envOf({ devices: [d('a', 'ibm-power-s924'), d('u', 'generic-ups'), d('c', 'generic-crac')] }))
    expect(s.furniture.some((f) => f.kind === 'ups' || f.kind === 'crac')).toBe(false)
    expect(s.devices.map((x) => x.model)).toEqual(expect.arrayContaining(['ups', 'crac']))
  })
  it('stands power and cooling equipment around the room, chillers outside, rack UPSs in a rack', () => {
    const c = bodyCatalog({ 'generic-floor-pdu': { category: 'power', floorStanding: true }, 'generic-rack-ups': { category: 'power', rackUnits: 3 }, 'generic-fire-suppression': { category: 'cooling', floorStanding: true }, 'generic-chiller': { category: 'cooling', floorStanding: true } })
    const s = scene(envOf({ devices: [d('p', 'ibm-power-s924'), d('pdu', 'generic-floor-pdu'), d('ru', 'generic-rack-ups'), d('fire', 'generic-fire-suppression'), d('chill', 'generic-chiller'), d('door', 'generic-rear-door-heat-exchanger'), d('strip', 'generic-rack-pdu')] }), c)
    const at = (id: string) => s.devices.find((x) => x.deviceId === id)!, r = s.racks[0]!, room = s.sites[0]!
    expect(at('pdu').model).toBe('floor-pdu')
    for (const id of ['pdu', 'fire']) expect(Math.abs(Math.cos(at(id).rotationY)), id).toBeLessThan(1e-6) // faces along the wall, not down the aisle
    expect(at('ru')).toMatchObject({ rackId: r.rackId, u: 1, units: 3 })
    expect(box(at('chill')).max[2]).toBeLessThan(room.origin[2] - room.size[2] / 2)
    expect(at('door').rackId).toBe(r.rackId)
    expect(toLocal(r, at('door').position)[2]).toBeCloseTo(-r.size[2], 3)
    expect(at('strip').rackId).toBe(r.rackId)
    expect(s.furniture.some((f) => f.kind === 'ups')).toBe(false)
  })
  it('stands a mainframe on the floor even when the client names a rack for it, and draws no empty rack beside it', () => {
    const env = envOf({ racks: [rack('r5'), rack('r6')], devices: [d('z', 'ibm-z16', { rackId: 'r5' })] })
    const s = scene(env)
    expect(s.devices[0]!.rackId).toBeUndefined()
    expect(s.devices[0]!.position[1]).toBe(0)
    expect(s.racks.map((r) => r.rackId)).toEqual(['r6'])
    expect(completeRacks(env, none).devices[0]!.rackId).toBe('r5')
  })
  it('hangs trays that meet without overlapping, and none past a lone rack', () => {
    const big = scene(mixed()).furniture.filter((f) => f.kind === 'tray').map(furnitureBox)
    big.forEach((a, i) => big.slice(i + 1).forEach((b) => expect(overlaps(a, b)).toBe(false)))
    const one = scene(envOf({ devices: [d('a', 'ibm-power-s924')] })), tray = furnitureBox(one.furniture.find((f) => f.kind === 'tray')!), r = box(one.racks[0]!)
    expect(tray.min[0]).toBeCloseTo(r.min[0], 2)
    expect(tray.max[0]).toBeCloseTo(r.max[0], 2)
  })
  it('mounts equipment whose ports are on the front so that they face the hot aisle', () => {
    const m = nominalManifest()
    m['san-switch-1u']!.ports = m['san-switch-1u']!.ports.map((p) => (p.kind === 'power' ? p : { ...p, pos: [p.pos[0], p.pos[1], 0] }))
    const s = buildScene(northgate(), none, m)
    const sw = s.devices.find((x) => x.deviceId === 'swa')!, r = s.racks.find((x) => x.rackId === 'r1')!
    expect(Math.abs(Math.cos(sw.rotationY - r.rotationY) + 1)).toBeLessThan(1e-6)
    const inRack = toLocal(r, sw.position)
    expect(inRack[2]).toBeLessThan(-0.6)
    expect(inRack[2]).toBeGreaterThan(-1)
    expect(overlaps(box(sw), box({ ...r, position: r.position }))).toBe(true)
  })
  it('draws room equipment at the size of its model, and gives plain boxes no rotation', () => {
    for (const f of [...scene().furniture, ...scene(mixed()).furniture]) {
      const key = { crac: 'crac', ups: 'ups', 'pdu-floor': 'floor-pdu', generator: 'generator' }[f.kind as string]
      if (key) expect(f.size).toEqual(manifest[key]!.size)
      else expect(f.rotationY).toBe(0)
    }
  })
  it('uses rail positions and sizes from the manifest when it has them', () => {
    const m = nominalManifest()
    Object.assign(m['rack-42u']!, { railY: 0.12, railZ: 0.1 })
    const s = buildScene(northgate(), none, m), r = s.racks[0]!
    const x = s.devices.find((x) => x.rackId === r.rackId && x.model === 'power-scaleout-4u')!
    expect(toLocal(r, x.position)[2]).toBeCloseTo(-0.1, 3)
  })
  it('copes with a manifest that is missing models', () => {
    expect(buildScene(northgate(), none, {}).devices).toHaveLength(12)
  })
  it('carries what is known about load into each rack', () => {
    const s = scene(northgate(), bodyCatalog({ 'ibm-power-s924': { rackUnits: 4, typicalW: 1200, weightKg: 40 } }))
    expect(s.racks.find((r) => r.rackId === 'r1')).toMatchObject({ watts: 1200, kg: 40 })
  })
  it('is deterministic, plain JSON, and quick', () => {
    const env = bigEnv(200), a = scene(env)
    expect(JSON.parse(JSON.stringify(a))).toEqual(a)
    expect(scene(env)).toEqual(a)
    const t = performance.now()
    for (let i = 0; i < 5; i++) scene(env)
    expect((performance.now() - t) / 5).toBeLessThan(200)
  })
})
