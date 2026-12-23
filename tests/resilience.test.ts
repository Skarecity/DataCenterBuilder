import { describe, expect, it } from 'vitest'
import { drill, singlePointsOfFailure, type Fault } from '@/engine/drills'
import { Environment } from '@/model/environment'
import { northgate } from './fixtures'
import { catalogWith, edit, harbor } from './flows-fixtures'

const cat = catalogWith()
const ids = (e: Environment) => singlePointsOfFailure(e, cat).map((x) => x.id).sort()

describe('single points of failure', () => {
  it('finds each part that stops a workload alone, and nothing that has a spare', () => {
    expect(ids(northgate())).toEqual(['core', 'fs', 'p9', 'unity', 'vios1'])
  })
  it('says which workloads and why, in the client\'s names', () => {
    const v = singlePointsOfFailure(northgate(), cat).find((x) => x.id === 'vios1')!
    expect(v).toMatchObject({ kind: 'partition', workloads: ['jde'] })
    expect(v.why).toMatch(/VIOS1/)
    expect(singlePointsOfFailure(northgate(), cat).find((x) => x.id === 'core')!.workloads).toEqual(['jde', 'wmsw'])
  })
  it('dual VIOS and dual fabric are not single points; mirrored arrays that switch by themselves are not either', () => {
    expect(ids(harbor())).toEqual(['fa', 'pa'])
    expect(ids(harbor((x) => { x.protections![0]!.kind = 'active-active' }))).toEqual(['pa'])
  })
  it('reports a single fabric and a single power feed', () => {
    const oneFabric = edit((x) => { x.links = x.links!.filter((l) => l.fabric !== 'B') })
    expect(singlePointsOfFailure(oneFabric, cat).map((x) => `${x.kind} ${x.id}`)).toEqual(expect.arrayContaining(['device swa', 'fabric A']))
    const onePower = edit((x) => { x.sites[0]!.powerFeeds = 1 })
    expect(singlePointsOfFailure(onePower, cat)).toContainEqual(expect.objectContaining({ kind: 'power-feed', id: 'hq', workloads: ['jde', 'wmsw'] }))
  })
  it('every entry can be run as a fault and stops what it says', () => {
    const e = edit((x) => { x.sites[0]!.powerFeeds = 1; x.links = x.links!.filter((l) => l.fabric !== 'B') })
    for (const s of singlePointsOfFailure(e, cat)) {
      const down = drill(e, cat, [{ kind: s.kind, id: s.id } as Fault]).workloads.filter((w) => w.status === 'down').map((w) => w.workloadId)
      expect(down).toEqual(s.workloads)
    }
  })
  it('is empty when there are no workloads', () => expect(singlePointsOfFailure(edit((x) => { x.workloads = [] }), cat)).toEqual([]))
  it('handles 2,000 virtual machines in a few seconds', () => {
    const e = Environment.parse({
      schema: 1, name: 'Big', sites: [{ id: 's', name: 'S', role: 'production' }],
      devices: [
        ...['a', 'b'].map((x) => ({ id: `sw${x}`, name: `SAN-${x}`, siteId: 's', productId: 'ibm-san64b-7' })), ...['a', 'b'].map((x) => ({ id: `core${x}`, name: `CORE-${x}`, siteId: 's', productId: 'cisco-nexus-93180yc-fx3' })),
        { id: 'arr', name: 'ARRAY', siteId: 's', productId: 'ibm-flashsystem-7300' }, ...Array.from({ length: 60 }, (_, i) => ({ id: `h${i}`, name: `ESX${i}`, siteId: 's', productId: 'dell-poweredge-r760', config: { memoryGB: 2048 } })),
      ],
      partitions: Array.from({ length: 2000 }, (_, i) => ({ id: `vm${i}`, name: `VM${i}`, deviceId: `h${i % 60}`, kind: 'vm', memoryGB: 16, storage: [{ deviceId: 'arr', via: 'fc', usableTB: 0.1 }] })),
      workloads: Array.from({ length: 200 }, (_, i) => ({ id: `w${i}`, name: `App ${i}`, members: [{ partitionId: `vm${i}`, tier: 'app' }, { partitionId: `vm${i + 300}`, tier: 'db' }] })),
      links: [...Array.from({ length: 60 }, (_, i) => i).flatMap((i) => ['a', 'b'].flatMap((x) => [{ id: `f${i}${x}`, a: `h${i}`, b: `sw${x}`, kind: 'fc', purpose: 'san', fabric: x.toUpperCase() }, { id: `n${i}${x}`, a: `h${i}`, b: `core${x}`, kind: 'eth', purpose: 'lan' }])), ...['a', 'b'].map((x) => ({ id: `s${x}`, a: 'arr', b: `sw${x}`, kind: 'fc', purpose: 'san', fabric: x.toUpperCase() }))],
      protections: [{ id: 'ha', name: 'vSphere HA', kind: 'restart-ha', scope: {}, fromDeviceId: 'h0', automated: true }],
    })
    const start = performance.now(), found = singlePointsOfFailure(e, cat)
    expect(found.map((x) => x.id)).toEqual(['arr'])
    expect(performance.now() - start).toBeLessThan(4000)
  })
})
