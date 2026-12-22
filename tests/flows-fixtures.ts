import { Catalog } from '@/catalog/load'
import type { LimitId } from '@/catalog/registry'
import { Environment, type EnvironmentInput } from '@/model/environment'
import { northgateInput } from './fixtures'

/** A catalog holding only the limits a test names, so expected numbers are visible in the test. */
export const catalogWith = (limits: Partial<Record<LimitId, number>> = {}): Catalog =>
  new Catalog([{
    scope: 'test', researchedOn: '2026-12-22', sources: [], products: [], concepts: [], formats: [], openQuestions: [],
    limits: Object.entries(limits).map(([id, value]) => ({ id, label: id, value: value!, unit: '', appliesTo: [], src: [], confidence: 'verified' as const })),
  }])

export const edit = (fn: (e: EnvironmentInput) => void, base: EnvironmentInput = northgateInput): Environment => {
  const e = structuredClone(base)
  fn(e)
  return Environment.parse(e)
}

/** Harbor Mutual (invented): two sites 40 km apart, dual VIOS, array mirrored to a like server and array. */
export const harborInput: EnvironmentInput = {
  schema: 1, name: 'Harbor Mutual',
  sites: [{ id: 'east', name: 'Eastgate', role: 'production' }, { id: 'west', name: 'Westfield', role: 'dr', distanceKm: 40 }],
  devices: [
    { id: 'pa', name: 'POWER-EAST', siteId: 'east', productId: 'ibm-power-s1022', config: { coresInstalled: 16, coresActive: 16, memoryGB: 1024 } },
    { id: 'pb', name: 'POWER-WEST', siteId: 'west', productId: 'ibm-power-s1022', config: { coresInstalled: 16, coresActive: 16, memoryGB: 1024 } },
    { id: 'fa', name: 'FLASH-EAST', siteId: 'east', productId: 'ibm-flashsystem-7300', config: { usableTB: 100, usedTB: 30 } },
    { id: 'fb', name: 'FLASH-WEST', siteId: 'west', productId: 'ibm-flashsystem-7300', config: { usableTB: 100, usedTB: 30 } },
    { id: 'ea', name: 'EAST-SAN-A', siteId: 'east', productId: 'ibm-san64b-7' }, { id: 'eb', name: 'EAST-SAN-B', siteId: 'east', productId: 'ibm-san64b-7' },
    { id: 'wa', name: 'WEST-SAN-A', siteId: 'west', productId: 'ibm-san64b-7' }, { id: 'wb', name: 'WEST-SAN-B', siteId: 'west', productId: 'ibm-san64b-7' },
  ],
  partitions: [
    { id: 'v1', name: 'VIOS-1', deviceId: 'pa', kind: 'vios', purpose: 'infrastructure' }, { id: 'v2', name: 'VIOS-2', deviceId: 'pa', kind: 'vios', purpose: 'infrastructure' },
    { id: 'v3', name: 'VIOS-3', deviceId: 'pb', kind: 'vios', purpose: 'infrastructure' }, { id: 'v4', name: 'VIOS-4', deviceId: 'pb', kind: 'vios', purpose: 'infrastructure' },
    { id: 'ora', name: 'ORAPRD', deviceId: 'pa', kind: 'lpar', osId: 'ibm-aix', osVersion: '7.3', cores: 8, memoryGB: 512, storage: [{ deviceId: 'fa', via: 'npiv', usableTB: 20 }] },
  ],
  workloads: [{ id: 'claims', name: 'Claims', criticality: 'mission', members: [{ partitionId: 'ora', tier: 'all' }], rpoTargetMin: 5, rtoTargetMin: 240 }],
  links: [
    ...(['a', 'b'] as const).flatMap((f) => {
      const fabric = f.toUpperCase() as 'A' | 'B'
      return [
        { id: `pe${f}`, a: 'pa', b: `e${f}`, kind: 'fc' as const, purpose: 'san' as const, fabric, speedGb: 32, count: 2 }, { id: `fe${f}`, a: 'fa', b: `e${f}`, kind: 'fc' as const, purpose: 'san' as const, fabric, speedGb: 32, count: 2 },
        { id: `pw${f}`, a: 'pb', b: `w${f}`, kind: 'fc' as const, purpose: 'san' as const, fabric, speedGb: 32, count: 2 }, { id: `fw${f}`, a: 'fb', b: `w${f}`, kind: 'fc' as const, purpose: 'san' as const, fabric, speedGb: 32, count: 2 },
      ]
    }),
    { id: 'wan', a: 'fa', b: 'fb', kind: 'dark-fibre', purpose: 'replication', speedGb: 10, distanceKm: 40 },
  ],
  protections: [{ id: 'mm', name: 'Array mirror', kind: 'sync-mirror', scope: { partitionIds: ['ora'] }, fromDeviceId: 'fa', toDeviceId: 'fb', rpoMin: 0, lastTested: '2026-09-01' }],
}
export const harbor = (fn: (e: EnvironmentInput) => void = () => {}) => edit(fn, harborInput)
