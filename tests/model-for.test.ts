import { describe, expect, it } from 'vitest'
import { MODELS, type ModelKey } from '@/engine/model-keys'
import { modelFor, nominalManifest } from '@/engine/models'
import { Device } from '@/model/environment'
import { bodyCatalog, emptyCatalog } from './layout-helpers'

const dev = (d: Record<string, unknown>) => Device.parse({ id: 'd', name: 'D', siteId: 's', ...d })

describe('modelFor', () => {
  it('works with an empty catalog', () => {
    expect(modelFor(dev({ productId: 'ibm-power-s924' }), emptyCatalog())).toMatchObject({ key: 'power-scaleout-4u', rackUnits: 4, size: MODELS['power-scaleout-4u'].size })
  })
  it('falls back to category, then to a plain box', () => {
    expect(modelFor(dev({ label: 'mystery SAN box', category: 'storage-array' }), emptyCatalog()).key).toBe('array-2u24')
    expect(modelFor(dev({ label: 'mystery' }), emptyCatalog()).key).toBe('generic-2u')
  })
  it('prefers a model of the same family with the right rack units', () => {
    const c = bodyCatalog({ 'ibm-flashsystem-5015': { category: 'storage-array', rackUnits: 1 }, 'ibm-flashsystem-7300': { category: 'storage-array', rackUnits: 4 }, 'acme-x1': { rackUnits: 1 } })
    expect(modelFor(dev({ productId: 'ibm-flashsystem-5015' }), c)).toMatchObject({ key: 'flash-1u12', rackUnits: 1 })
    expect(modelFor(dev({ productId: 'ibm-flashsystem-7300' }), c)).toMatchObject({ key: 'flash-4u48', rackUnits: 4 })
    expect(modelFor(dev({ productId: 'acme-x1' }), c)).toMatchObject({ key: 'x86-1u', rackUnits: 1 })
  })
  it('sizes multi-node machines by frames, then by rack units', () => {
    const c = bodyCatalog({ 'ibm-power-e1080': { rackUnits: 22 } })
    expect(modelFor(dev({ productId: 'ibm-power-e1080' }), emptyCatalog()).key).toBe('power-highend-2')
    expect(modelFor(dev({ productId: 'ibm-power-e1080' }), c).key).toBe('power-highend-4')
    expect(modelFor(dev({ productId: 'ibm-power-e1080', config: { frames: 1 } }), c)).toMatchObject({ key: 'power-highend-1', rackUnits: 7 })
    expect(modelFor(dev({ productId: 'ibm-z16', config: { frames: 3 } }), emptyCatalog()).key).toBe('z-frame-4')
  })
  it('keeps the model unscaled and says so when no model has the right height', () => {
    const m = modelFor(dev({ productId: 'ibm-san128b-7' }), bodyCatalog({ 'ibm-san128b-7': { category: 'san-switch', rackUnits: 2 } }))
    expect(m).toMatchObject({ key: 'san-switch-1u', rackUnits: 2, size: MODELS['san-switch-1u'].size })
    expect(m.note).toMatch(/2U/)
  })
  it('stands floor-standing products on the floor', () => {
    const c = bodyCatalog({ 'acme-array': { category: 'storage-array', floorStanding: true }, 'acme-tape': { category: 'tape-library', floorStanding: true }, 'acme-server': { floorStanding: true } })
    expect(modelFor(dev({ productId: 'acme-array' }), c)).toMatchObject({ key: 'array-rack', rackUnits: 0 })
    expect(modelFor(dev({ productId: 'acme-tape' }), c)).toMatchObject({ key: 'tape-library-frame', rackUnits: 0 })
    expect(modelFor(dev({ productId: 'acme-server' }), c)).toMatchObject({ key: 'generic-floor', rackUnits: 0 })
  })
  it('treats a UPS the client put in a rack as rack equipment', () => {
    expect(modelFor(dev({ productId: 'generic-ups' }), emptyCatalog()).key).toBe('ups')
    expect(modelFor(dev({ productId: 'generic-ups', rackId: 'r1' }), emptyCatalog()).rackUnits).toBeGreaterThan(0)
  })
})

describe('nominalManifest', () => {
  const m = nominalManifest()
  it('covers every model key with its nominal size', () => {
    for (const key of Object.keys(MODELS) as ModelKey[]) expect(m[key]).toMatchObject({ key, size: MODELS[key].size, rackUnits: MODELS[key].units })
  })
  it('puts every port on the rear face, inside the outline, with unique ids', () => {
    for (const info of Object.values(m)) {
      expect(new Set(info.ports.map((p) => p.id)).size).toBe(info.ports.length)
      for (const p of info.ports) {
        expect(p.pos[2]).toBe(-info.size[2])
        expect(Math.abs(p.pos[0])).toBeLessThan(info.size[0] / 2)
        expect(p.pos[1]).toBeGreaterThan(0)
        expect(p.pos[1]).toBeLessThan(info.size[1])
      }
    }
  })
  it('gives equipment two power inlets on opposite sides', () => {
    for (const key of ['power-scaleout-2u', 'flash-2u24', 'san-switch-1u', 'z-frame-2', 'generic-1u'] as const) {
      const [a, b] = m[key]!.ports.filter((p) => p.kind === 'power')
      expect(a!.pos[0] * b!.pos[0]).toBeLessThan(0)
    }
  })
})
