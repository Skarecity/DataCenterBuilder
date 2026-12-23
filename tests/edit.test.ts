import { describe, expect, it } from 'vitest'
import { add, emptyEnvironment, newId, patch, problem, remove, type Kind } from '@/model/edit'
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
  it('leaves other assumptions alone when their names only look alike', () => {
    const e = northgate(), a = (...fields: string[]) => fields.map((field) => ({ field, value: 'x', why: 'y' })), left = (list: { assumed: { field: string }[] }) => list.assumed.map((x) => x.field)
    e.devices[0]!.assumed = a('product', 'count', 'usableTB', 'site')
    const id = e.devices[0]!.id, now = (change: object) => left(patch(e, 'devices', id, change).devices[0]!)
    expect(now({ u: 4 })).toEqual(['product', 'count', 'usableTB', 'site'])
    expect(now({ productId: 'x', label: undefined })).toEqual(['count', 'usableTB', 'site'])
    expect(now({ config: { ...e.devices[0]!.config, usableTB: 12 } })).toEqual(['product', 'count', 'site'])
    e.partitions[0]!.assumed = a('osId', 'purpose')
    expect(left(patch(e, 'partitions', e.partitions[0]!.id, { osId: 'ibm-aix' }).partitions[0]!)).toEqual(['purpose'])
    e.links[0]!.assumed = a('fabric', 'path', 'from')
    expect(left(patch(e, 'links', 'l1', { a: 'p9' }).links[0]!)).toEqual(['fabric', 'path'])
    e.protections[0]!.assumed = a('to', 'toSite', 'kind')
    expect(left(patch(e, 'protections', e.protections[0]!.id, { toDeviceId: 'p9' }).protections[0]!)).toEqual(['toSite', 'kind'])
  })
  it('refuses values no client could have, in plain words', () => {
    const e = northgate(), say = (kind: Kind, change: object) => problem(kind, { ...e[kind][0]!, ...change })
    expect(say('protections', { everyMin: 0 })).toBe('Has to be more than 0.')
    expect(say('protections', { rpoMin: -5 })).toBe('Has to be 0 or more.')
    expect(say('devices', { u: 2.5 })).toBe('Has to be a whole number.')
    expect(say('devices', { u: 0 })).toBe('Has to be more than 0.')
    expect(say('links', { count: 0 })).toBe('Has to be more than 0.')
    expect(say('links', { speedGb: -1 })).toBe('Has to be more than 0.')
    expect(say('sites', { distanceKm: -1 })).toBe('Has to be 0 or more.')
    expect(say('devices', { config: { coresActive: -4 } })).toBe('Has to be 0 or more.')
    expect(say('partitions', { cores: -1 })).toBe('Has to be 0 or more.')
    expect(say('protections', { everyMin: 60, rpoMin: 0 })).toBeNull()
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
