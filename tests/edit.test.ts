import { describe, expect, it } from 'vitest'
import { add, emptyEnvironment, newId, patch, remove, type Kind } from '@/model/edit'
import { checkReferences, Environment } from '@/model/environment'
import { northgate } from './fixtures'

describe('editing', () => {
  it('removing any single item never leaves a dangling reference', () => {
    const e = northgate()
    for (const kind of ['sites', 'devices', 'partitions', 'workloads', 'links', 'protections'] as Kind[]) for (const x of e[kind]) expect(checkReferences(remove(e, kind, x.id)), `${kind} ${x.id}`).toEqual([])
  })
  it('removing a server takes its partitions, their applications and their backups with it', () => {
    const e = remove(northgate(), 'devices', 'p9')
    expect(e.partitions.map((p) => p.id)).toEqual(['web', 'wms'])
    expect(e.workloads.find((w) => w.id === 'jde')?.members).toEqual([{ partitionId: 'web', tier: 'web' }])
    expect(e.protections.map((p) => p.id)).toEqual(['pv'])
  })
  it('gives unique readable ids, whatever the name', () => {
    const e = northgate()
    expect(newId(e, 'Prod S1022 (new)')).toBe('prod-s1022-new')
    expect(newId(e, 'WEB')).toBe('web-2')
    expect(newId(e, '***')).toBe('item')
  })
  it('setting a field by hand clears the matching assumption only', () => {
    const e = northgate()
    e.links[0]!.assumed = [{ field: 'speed', value: '16 Gb', why: 'x' }, { field: 'fabric', value: 'A', why: 'y' }]
    expect(patch(e, 'links', 'l1', { fabric: 'B' }).links[0]!.assumed.map((a) => a.field)).toEqual(['speed'])
  })
  it('moving a machine to another site takes it out of its rack', () => {
    const d = patch(northgate(), 'devices', 'fs', { siteId: 'dr' }).devices.find((x) => x.id === 'fs')!
    expect([d.siteId, d.rackId]).toEqual(['dr', undefined])
  })
  it('adds valid items, and declines when there is nothing to attach to', () => {
    let e = emptyEnvironment()
    expect(add(e, 'partitions')).toBeNull()
    for (const k of ['devices', 'devices', 'partitions', 'workloads', 'links', 'protections', 'sites'] as Kind[]) e = add(e, k)!.env
    expect(() => Environment.parse(e)).not.toThrow()
    expect(checkReferences(e)).toEqual([])
  })
})
