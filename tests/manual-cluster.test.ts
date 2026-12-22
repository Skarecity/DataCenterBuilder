import { describe, expect, it } from 'vitest'
import { loadCatalog } from '@/catalog/node'
import { drill } from '@/engine/drills'
import { weakPoint } from '@/engine/resilience'
import { Environment } from '@/model/environment'

/** Many clusters are set up so that a person has to start the move. The drill has to say so. */
const c = loadCatalog()
const env = (automated?: boolean) => Environment.parse({
  schema: 1, name: 'Mill', sites: [{ id: 's', name: 'Main', role: 'production' }],
  devices: [...['PWR1', 'PWR2'].map((n) => ({ id: n, name: n, siteId: 's', productId: 'ibm-power-s1022', config: { memoryGB: 512 } })), { id: 'fs', name: 'FS', siteId: 's', productId: 'ibm-flashsystem-5300', config: {} }],
  partitions: [{ id: 'erp', name: 'ERPPROD', deviceId: 'PWR1', kind: 'lpar', osId: 'ibm-aix', osVersion: '7.3', cores: 4, memoryGB: 128, storage: [{ deviceId: 'fs', via: 'fc' }] }],
  workloads: [{ id: 'w', name: 'ERP', criticality: 'mission', members: [{ partitionId: 'erp', tier: 'all' }] }],
  links: ['PWR1', 'PWR2'].map((n) => ({ id: n, a: n, b: 'fs', kind: 'fc', purpose: 'san' })),
  protections: [{ id: 'ha', name: 'PowerHA', kind: 'cluster-ha', scope: { partitionIds: ['erp'] }, fromDeviceId: 'PWR1', toDeviceId: 'PWR2', ...(automated === undefined ? {} : { automated }) }],
})
const back = (e: Environment) => drill(e, c, [{ kind: 'device', id: 'PWR1' }]).workloads[0]!.recovery!
describe('a cluster', () => {
  it('takes over by itself when nobody says otherwise', () => {
    const words = JSON.stringify(back(env()).steps)
    expect(words).not.toMatch(/Someone decides/)
    expect(words).toEqual(JSON.stringify(back(env(true)).steps))
  })
  it('waits for a person when the failover is manual', () => {
    const r = back(env(false))
    expect(r.protectionId).toBe('ha')
    expect(JSON.stringify(r.steps)).toMatch(/Someone decides and starts the move/)
    expect(r.rtoMin!.max).toBeGreaterThan(back(env()).rtoMin!.max)
  })
  it('is not called automatic in the list of weak points either', () => {
    const w = (a?: boolean) => { const e = env(a); return JSON.stringify(weakPoint(e, c, { kind: 'device', id: 'PWR1' })) }
    expect(w(false)).not.toBe(w())
  })
})
