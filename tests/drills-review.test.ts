import { describe, expect, it } from 'vitest'
import { loadCatalog } from '@/catalog/node'
import { drill, singlePointsOfFailure, type DrillResult, type Fault } from '@/engine/drills'
import { Environment, type EnvironmentInput } from '@/model/environment'
import { catalogWith } from './flows-fixtures'

/** What an IBM architect disputed in the failure drills, one group per point, each on the smallest environment that shows it. */

const cat = catalogWith()
type Input = EnvironmentInput
type Device = NonNullable<Input['devices']>[number]
type Link = NonNullable<Input['links']>[number]
type Partition = NonNullable<Input['partitions']>[number]

const guess = [{ field: 'link', value: 'cabled', why: 'Not stated.' }]
const make = (x: Omit<Input, 'schema' | 'name' | 'sites'> & { sites?: Input['sites'] }) => Environment.parse({ schema: 1, name: 'Review', sites: [{ id: 'one', name: 'Mill Street', role: 'production' }], ...x })
const box = (id: string, productId: string, x: Partial<Device> = {}): Device => ({ id, name: id.toUpperCase(), siteId: 'one', productId, ...x })
const power = (id: string, x: Partial<Device> = {}) => box(id, 'ibm-power-s1022', { config: { coresInstalled: 16, coresActive: 16, memoryGB: 1024 }, ...x })
const esx = (id: string, x: Partial<Device> = {}) => box(id, 'dell-poweredge-r760', { config: { coresInstalled: 32, memoryGB: 512 }, ...x })
const array = (id: string, x: Partial<Device> = {}) => box(id, 'ibm-flashsystem-7300', { config: { usableTB: 100, usedTB: 10 }, ...x })
/** Cables each machine to each switch. */
const san = (machines: string[], switches: string[], x: Partial<Link> = {}): Link[] => machines.flatMap((a) => switches.map((b): Link => ({ id: `${a}-${b}`, a, b, kind: 'fc', purpose: 'san', ...x })))
const lan = (machines: string[], switches: string[], x: Partial<Link> = {}): Link[] => machines.flatMap((a) => switches.map((b): Link => ({ id: `${a}-${b}`, a, b, kind: 'eth', purpose: 'lan', ...x })))
const lpar = (id: string, deviceId: string, store: string, x: Partial<Partition> = {}): Partition => ({ id, name: id, deviceId, kind: 'lpar', osId: 'ibm-aix', cores: 4, memoryGB: 128, storage: [{ deviceId: store, via: 'fc', usableTB: 4 }], ...x })
const vm = (id: string, deviceId: string, store: string, x: Partial<Partition> = {}): Partition => lpar(id, deviceId, store, { kind: 'vm', osId: 'windows-server', memoryGB: 32, ...x })
const work = (name: string, ...members: { partitionId: string; tier?: 'web' | 'app' | 'db' | 'all' }[]) => ({ id: name.toLowerCase(), name, members })

const dev = (id: string): Fault => ({ kind: 'device', id }), stop = (id: string): Fault => ({ kind: 'partition', id }), lose = (id: string): Fault => ({ kind: 'site', id })
const run = (e: Environment, ...f: Fault[]) => drill(e, cat, f)
const of = (r: DrillResult, id: string) => r.workloads.find((w) => w.workloadId === id)!
const said = (r: DrillResult) => JSON.stringify(r)
const weak = (e: Environment, id: string) => singlePointsOfFailure(e, cat).find((x) => x.id === id)
const TWO: Input['sites'] = [{ id: 'one', name: 'Mill Street', role: 'production' }, { id: 'two', name: 'Dock Road', role: 'dr', distanceKm: 28 }]

describe('1: the array behind a virtualizer', () => {
  const svc = (more: Device[] = []) => make({
    devices: [power('p1'), box('svc1', 'ibm-svc-sv3'), box('unity1', 'dell-unity-xt'), box('sw', 'ibm-san64b-7'), ...more],
    partitions: [lpar('erp', 'p1', 'svc1')], workloads: [work('ERP', { partitionId: 'erp' })], links: san(['p1', 'svc1', 'unity1', ...more.map((d) => d.id)], ['sw']),
  })
  it('stops the work when it fails, and is a single point of failure', () => {
    const r = run(svc(), dev('unity1')), w = of(r, 'erp')
    expect(w.status).toBe('down')
    expect(w.cause).toMatch(/SVC1/)
    expect(w.cause).toMatch(/UNITY1/)
    expect(weak(svc(), 'unity1')).toBeDefined()
  })
  it('is not claimed to be harmless when nobody recorded which array it is', () => {
    const r = run(svc([box('unity2', 'dell-unity-xt')]), dev('unity1')), w = of(r, 'erp')
    expect(w.status).toBe('degraded')
    expect(w.mayStop).toMatch(/SVC1/)
    expect(r.headline).toMatch(/may stop ERP/)
    expect(said(r)).not.toMatch(/stops none|keeps running/)
  })
})

describe('2: a standby on the array that failed', () => {
  const guard = (second: string) => make({
    devices: [power('p1'), power('p2'), array('fs1'), array('fs2'), box('sw', 'ibm-san64b-7')],
    partitions: [lpar('ora1', 'p1', 'fs1'), lpar('ora2', 'p2', second, { purpose: 'ha' })], workloads: [work('Claims', { partitionId: 'ora1', tier: 'db' })],
    links: san(['p1', 'p2', 'fs1', 'fs2'], ['sw']),
    protections: [{ id: 'dg', name: 'Data Guard', kind: 'db-replication', scope: { partitionIds: ['ora1'] }, fromDeviceId: 'p1', toDeviceId: 'p2', rpoMin: 0, lastTested: '2026-09-01' }],
  })
  it('is no way back, and the plan says why', () => {
    const w = of(run(guard('fs1'), dev('fs1')), 'claims')
    expect(w.recovery?.protectionId).toBeUndefined()
    expect(w.ruledOut.find((x) => x.protectionId === 'dg')!.why).toMatch(/ora2.*same array.*FS1|ora2.*FS1.*same array/)
  })
  it('still works when it has an array of its own', () => {
    expect(of(run(guard('fs2'), dev('fs1')), 'claims')).toMatchObject({ status: 'down', recovery: { protectionId: 'dg', targetDeviceId: 'p2' } })
  })
})

describe('3: an automatic local copy of the database', () => {
  const hana = make({
    sites: [...TWO!.slice(0, 1), { id: 'cloud', name: 'Frankfurt', role: 'cloud', kind: 'cloud' }],
    devices: [power('p1'), power('p2'), array('fs1'), box('sw', 'ibm-san64b-7'), box('pvs', 'ibm-power-virtual-server', { siteId: 'cloud', category: 'cloud-compute' })],
    partitions: [lpar('hana1', 'p1', 'fs1', { osId: 'suse-sles' }), lpar('hana2', 'p2', 'fs1', { osId: 'suse-sles', purpose: 'ha' })],
    workloads: [{ ...work('S4', { partitionId: 'hana1', tier: 'db' }), rpoTargetMin: 0, rtoTargetMin: 60 }], links: san(['p1', 'p2', 'fs1'], ['sw']),
    protections: [
      { id: 'near', name: 'HANA replication', kind: 'db-replication', scope: { partitionIds: ['hana1'] }, fromDeviceId: 'p1', toDeviceId: 'p2', rpoMin: 0, automated: true, lastTested: '2026-10-01' },
      { id: 'far', name: 'HANA replication to Frankfurt', kind: 'db-replication', scope: { partitionIds: ['hana1'] }, fromDeviceId: 'p1', toDeviceId: 'pvs', toSiteId: 'cloud', rpoMin: 5, lastTested: '2026-10-01' },
    ],
  })
  it('takes over in minutes and loses nothing, whether the server or only the partition stops', () => {
    for (const f of [dev('p1'), stop('hana1')]) {
      const w = of(run(hana, f), 's4')
      expect(w).toMatchObject({ status: 'interrupted', recovery: { protectionId: 'near', targetDeviceId: 'p2', rpoMin: { min: 0, max: 0 } }, meetsRpo: true, meetsRto: true })
      expect(w.recovery!.rtoMin!.max).toBeLessThan(30)
      expect(w.recovery!.steps.map((s) => s.title).join(' ')).toMatch(/hana2/)
    }
    expect(weak(hana, 'p1')).toBeUndefined()
  })
  it('is not held against the client in the list of single points of failure', () => {
    // The array still stops both copies. What is automatic is named, with the reason why it does not help.
    const why = weak(hana, 'fs1')!.why
    expect(why).not.toMatch(/nothing on record takes over/i)
    expect(why).toMatch(/HANA replication/)
  })
})

describe('4: what counts as work lost', () => {
  const sap = (x: Partial<Input> = {}) => make({
    sites: [{ id: 'one', name: 'Leipzig', role: 'production' }, { id: 'cloud', name: 'Frankfurt', role: 'cloud', kind: 'cloud' }],
    devices: [power('p1'), array('fs1'), box('sw', 'ibm-san64b-7'), box('tl', 'ibm-ts4300'), box('pvs', 'ibm-power-virtual-server', { siteId: 'cloud', category: 'cloud-compute' })],
    partitions: [lpar('db', 'p1', 'fs1'), lpar('app', 'p1', 'fs1')], links: san(['p1', 'fs1', 'tl'], ['sw']),
    workloads: [{ ...work('SAP', { partitionId: 'db', tier: 'db' }, { partitionId: 'app', tier: 'app' }), rtoTargetMin: 60 }],
    protections: [
      { id: 'hsr', name: 'Replication', kind: 'db-replication', scope: { partitionIds: ['db'] }, toDeviceId: 'pvs', toSiteId: 'cloud', rpoMin: 5, lastTested: '2026-10-01', testTookMin: 95 },
      { id: 'tape', name: 'Tape', kind: 'backup-tape', scope: { partitionIds: ['db', 'app'] }, toDeviceId: 'tl', everyMin: 1440, offsiteEveryMin: 10080 },
      { id: 'cos', name: 'Object storage', kind: 'backup-cloud', scope: { partitionIds: ['db', 'app'] }, toSiteId: 'cloud', everyMin: 1440 },
    ], ...x,
  })
  it('is counted on the database, and the older application server is only mentioned', () => {
    const w = of(run(sap(), lose('one')), 'sap')
    expect(w.recovery!.rpoMin).toEqual({ min: 0, max: 5 })
    expect(w.recovery!.assumptions.join(' ')).toMatch(/app comes back from a copy up to 1 day old/)
  })
  it('never carries cartridges into a cloud', () => {
    const w = of(run(sap(), lose('one')), 'sap')
    expect(said(run(sap(), lose('one')))).not.toMatch(/Cartridges travel/)
    expect([w.recovery!.protectionId, ...w.recovery!.also.map((x) => x.protectionId)]).toContain('cos')
    expect(w.ruledOut.find((x) => x.protectionId === 'tape')!.why).toMatch(/cloud/)
    const only = sap(), tape = { ...only, protections: only.protections.filter((p) => p.id === 'tape') }
    expect(of(run(tape, lose('one')), 'sap').recovery).toBeUndefined()
  })
  it('shows the recovery time the client measured, and whether it meets their target', () => {
    const e = sap(), alone = Environment.parse({ ...e, partitions: e.partitions.filter((p) => p.id === 'db'), workloads: [{ ...e.workloads[0]!, members: [{ partitionId: 'db', tier: 'db' }] }] })
    const r = run(alone, lose('one')), w = of(r, 'sap')
    expect(w.recovery!.tested).toMatchObject({ protectionId: 'hsr', minutes: 95, missesTarget: true })
    expect(w.meetsRto).toBe(false)
    expect(r.headline).toMatch(/your own last test of Replication took 95 minutes/)
    expect(r.headline).toMatch(/target of 1 hour|1 hour.*target/)
    const easier = Environment.parse({ ...alone, workloads: [{ ...alone.workloads[0]!, rtoTargetMin: 120 }] })
    expect(of(run(easier, lose('one')), 'sap')).toMatchObject({ meetsRto: true, recovery: { tested: { missesTarget: false } } })
  })
})

describe('5: the server dies, its disks do not', () => {
  const hosts = (x: Partial<Input> = {}) => make({
    devices: [esx('h1'), esx('h2'), array('fs1'), box('sw', 'ibm-san64b-7'), box('dd', 'dell-powerprotect-dd')],
    partitions: [vm('files', 'h1', 'fs1')], workloads: [work('Files', { partitionId: 'files' })], links: san(['h1', 'h2', 'fs1'], ['sw']),
    protections: [{ id: 'bk', name: 'Veeam', kind: 'backup-disk', scope: { partitionIds: ['files'] }, toDeviceId: 'dd', everyMin: 1440 }], ...x,
  })
  it('starts on the other server, by hand, with no saved work lost', () => {
    const r = run(hosts(), dev('h1')), w = of(r, 'files')
    expect(w).toMatchObject({ status: 'down', recovery: { targetDeviceId: 'h2', rpoMin: { min: 0, max: 0 } } })
    expect(w.recovery!.protectionId).toBeUndefined()
    expect(w.recovery!.assumptions.join(' ')).toMatch(/High availability is not recorded.*by hand/)
    expect(r.headline).toMatch(/unless it is repaired first/)
  })
  it('leaves automatic restart in front when that is recorded', () => {
    const e = hosts(), ha = Environment.parse({ ...e, protections: [...e.protections, { id: 'ha', name: 'vSphere HA', kind: 'restart-ha', scope: { partitionIds: ['files'] }, automated: true }] })
    expect(of(run(ha, dev('h1')), 'files')).toMatchObject({ status: 'interrupted', recovery: { protectionId: 'ha' } })
  })
  it('needs the same processor type, a path to the disks, and disks outside the server', () => {
    const other = hosts({ devices: [esx('h1'), power('h2'), array('fs1'), box('sw', 'ibm-san64b-7'), box('dd', 'dell-powerprotect-dd')] })
    const unplugged = hosts({ links: [...san(['h1', 'fs1'], ['sw']), ...san(['h2'], ['far'])], devices: [esx('h1'), esx('h2'), array('fs1'), box('sw', 'ibm-san64b-7'), box('far', 'ibm-san64b-7'), box('dd', 'dell-powerprotect-dd')] })
    const inside = hosts({ partitions: [vm('files', 'h1', 'h1')] })
    for (const e of [other, unplugged, inside]) expect(of(run(e, dev('h1')), 'files').recovery?.rpoMin?.max).not.toBe(0)
  })
  it('keeps the repair in view when the length of the recovery is unknown', () => {
    const e = hosts({ devices: [esx('h1'), array('fs1'), box('sw', 'ibm-san64b-7'), box('dd', 'dell-powerprotect-dd'), esx('dr', { siteId: 'two' })], sites: TWO, links: san(['h1', 'fs1'], ['sw']) })
    const r = run(e, dev('h1'))
    expect(of(r, 'files').recovery!.rtoMin).toBeNull()
    expect(r.headline).toMatch(/unless it is repaired first/)
  })
})

describe('6: replication of whole virtual machines', () => {
  const zerto = (store = 'fs2') => make({
    sites: TWO, devices: [esx('h1'), array('fs1'), esx('h2', { siteId: 'two' }), array('fs2', { siteId: 'two' }), box('sw1', 'ibm-san64b-7'), box('sw2', 'ibm-san64b-7', { siteId: 'two' })],
    partitions: [vm('sql01', 'h1', 'fs1'), vm('dc01', 'h2', store, { purpose: 'dr' })], workloads: [work('Transport', { partitionId: 'sql01', tier: 'db' })], links: [...san(['h1', 'fs1'], ['sw1']), ...san(['h2', 'fs2'], ['sw2'])],
    protections: [{ id: 'vr', name: 'vSphere Replication', kind: 'logical-replication', productId: 'vmware-vsphere', scope: { partitionIds: ['sql01'] }, toDeviceId: 'h2', toSiteId: 'two', rpoMin: 15, lastTested: '2026-05-01' }],
  })
  it('starts the replica of the same machine, and never an unrelated one', () => {
    const r = run(zerto(), lose('one')), w = of(r, 'transport')
    expect(w).toMatchObject({ status: 'down', recovery: { protectionId: 'vr', targetDeviceId: 'h2', rpoMin: { min: 0, max: 15 } } })
    expect(said(r)).not.toMatch(/dc01/)
    expect(w.recovery!.steps.map((s) => s.title).join(' ')).toMatch(/replica of sql01 starts on H2/i)
    expect(w.recovery!.assumptions.join(' ')).not.toMatch(/journal/)
  })
})

describe('8: Parallel Sysplex', () => {
  const plex = make({
    devices: [box('z1', 'ibm-z16', { config: { coresInstalled: 20, coresActive: 8, memoryGB: 1024 } }), box('z2', 'ibm-z16', { config: { coresInstalled: 20, coresActive: 8, memoryGB: 1024 } }), box('ds1', 'ibm-ds8a50'), box('sw', 'ibm-san64b-7')],
    partitions: [lpar('sysa', 'z1', 'ds1', { osId: 'ibm-zos' }), lpar('sysb', 'z2', 'ds1', { osId: 'ibm-zos' })], workloads: [work('Core', { partitionId: 'sysa' }, { partitionId: 'sysb' })], links: san(['z1', 'z2', 'ds1'], ['sw'], { kind: 'ficon' }),
    protections: [{ id: 'plex', name: 'Parallel Sysplex', kind: 'cluster-ha', scope: { partitionIds: ['sysa', 'sysb'] } }],
  })
  it('carries on without one of its systems, assuming data sharing', () => {
    for (const f of [stop('sysa'), dev('z1')]) {
      const w = of(run(plex, f), 'core')
      expect(w).toMatchObject({ status: 'degraded', stopped: [] })
      expect(w.lostRedundancy.join(' ')).toMatch(/sysa.*sysb.*data sharing/)
    }
    expect(weak(plex, 'z1')).toBeUndefined()
  })
  it('stops when the data is gone or damaged, or no system is left', () => {
    for (const f of [[dev('ds1')], [stop('sysa'), stop('sysb')], [{ kind: 'admin-error', partitionId: 'sysa' }]] as Fault[][]) expect(of(run(plex, ...f), 'core').status, JSON.stringify(f)).toBe('down')
  })
})

describe('9: remote restart', () => {
  const restart = (automated: boolean) => make({
    sites: TWO, devices: [power('p1'), power('p2'), power('p3'), array('fs1'), power('far', { siteId: 'two' }), array('fs2', { siteId: 'two' }), box('sw1', 'ibm-san64b-7'), box('sw2', 'ibm-san64b-7', { siteId: 'two' })],
    partitions: [lpar('app', 'p1', 'fs1')], workloads: [work('App', { partitionId: 'app' })], links: [...san(['p1', 'p2', 'p3', 'fs1'], ['sw1']), ...san(['far', 'fs2'], ['sw2'])],
    protections: [
      { id: 'rr', name: 'Remote restart', kind: 'restart-ha', scope: { partitionIds: ['app'] }, toDeviceId: 'p2', automated, lastTested: '2026-09-01' },
      { id: 'am', name: 'Array mirror', kind: 'async-mirror', scope: { partitionIds: ['app'] }, fromDeviceId: 'fs1', toDeviceId: 'fs2', toSiteId: 'two', rpoMin: 1, lastTested: '2026-09-01' },
    ],
  })
  it('is work for people unless it is recorded as automatic', () => {
    const w = of(run(restart(false), dev('p1')), 'app')
    expect(w).toMatchObject({ status: 'down', recovery: { protectionId: 'rr', targetDeviceId: 'p2' } })
    expect(w.recovery!.steps[0]!.title).toMatch(/decides/)
    expect(of(run(restart(true), dev('p1')), 'app').status).toBe('interrupted')
  })
  it('never goes beyond its target or its site', () => {
    for (const automated of [true, false]) {
      const w = of(run(restart(automated), lose('one')), 'app')
      expect(w.recovery!.protectionId).toBe('am')
      expect(w.ruledOut.map((x) => x.protectionId)).toContain('rr')
      expect(of(run(restart(automated), dev('p1'), dev('p2')), 'app').recovery!.protectionId).not.toBe('rr')
    }
  })
})

describe('11: cabling that was assumed', () => {
  const pair = (assumed: Link['assumed'], x: Partial<Input> = {}) => make({
    devices: [power('p1'), array('fs1'), box('sw', 'ibm-san64b-7'), box('core1', 'cisco-catalyst-9500'), box('core2', 'cisco-catalyst-9500'), box('fw', 'fortinet-fortigate-600f')],
    partitions: [lpar('erp', 'p1', 'fs1')], workloads: [work('ERP', { partitionId: 'erp' })],
    links: [...san(['p1', 'fs1'], ['sw'], { assumed }), ...lan(['p1'], ['core1', 'core2'], { assumed }), ...lan(['fw'], ['core1'], { assumed })], ...x,
  })
  it('is named where a person reads about the stop, and only then', () => {
    const r = run(pair(guess), dev('sw')), w = of(r, 'erp')
    expect(w).toMatchObject({ status: 'down', cablingAssumed: true })
    expect(w.cause).toMatch(/cabling.*assumed.*check/i)
    expect(weak(pair(guess), 'sw')).toMatchObject({ cablingAssumed: true, why: expect.stringMatching(/cabling.*assumed.*check/i) })
    for (const text of [said(run(pair([]), dev('sw'))), weak(pair([]), 'sw')!.why, weak(pair(guess), 'p1')!.why]) expect(text).not.toMatch(/cabling/i)
  })
  it('a dead switch with a live twin cuts off people outside, not people inside', () => {
    expect(of(run(pair([]), dev('core1')), 'erp')).toMatchObject({ status: 'degraded', usersCutOff: 'remote' })
    expect(weak(pair([]), 'core1')).toBeUndefined()
    expect(of(run(pair([]), dev('core1'), dev('core2')), 'erp')).toMatchObject({ status: 'down', usersCutOff: 'all' })
  })
})

describe('15: a mainframe with an automatic synchronous mirror', () => {
  const gdps = make({
    sites: TWO, devices: [box('z1', 'ibm-z16'), box('ds1', 'ibm-ds8a50'), box('z2', 'ibm-z15', { siteId: 'two' }), box('ds2', 'ibm-ds8a50', { siteId: 'two' }), box('sw1', 'ibm-san64b-7'), box('sw2', 'ibm-san64b-7', { siteId: 'two' })],
    partitions: [lpar('sysa', 'z1', 'ds1', { osId: 'ibm-zos' })], workloads: [{ ...work('Core', { partitionId: 'sysa' }), rtoTargetMin: 120 }], links: [...san(['z1', 'ds1'], ['sw1'], { kind: 'ficon' }), ...san(['z2', 'ds2'], ['sw2'], { kind: 'ficon' })],
    protections: [{ id: 'mm', name: 'Metro Mirror', kind: 'sync-mirror', scope: { partitionIds: ['sysa'] }, fromDeviceId: 'ds1', toDeviceId: 'ds2', toSiteId: 'two', rpoMin: 0, automated: true, lastTested: '2026-09-01', testTookMin: 180 }],
  })
  it('shows the outcome with HyperSwap and without it, and says which is not known', () => {
    const r = run(gdps, dev('ds1')), w = of(r, 'core')
    expect(w.status).toBe('down')
    expect(w.recovery!.quicker).toMatchObject({ via: 'HyperSwap' })
    expect(w.recovery!.quicker!.rtoMin.max).toBeLessThan(0.2)
    expect(w.recovery!.assumptions.join(' ')).toMatch(/notes.*automatic.*not whether HyperSwap/)
    expect(r.headline).toMatch(/HyperSwap/)
    expect(w.recovery!.tested).toMatchObject({ minutes: 180, missesTarget: true })
  })
  it('uses the figure from the catalog', () => {
    expect(JSON.stringify(loadCatalog().concepts.get('gdps'))).toMatch(/under 10 seconds/i)
  })
  it('does not promise HyperSwap for a lost building, or for other systems', () => {
    expect(of(run(gdps, lose('one')), 'core').recovery!.quicker).toBeUndefined()
  })
  it('names the automation in the list of single points of failure', () => {
    expect(weak(gdps, 'ds1')!.why).not.toMatch(/nothing on record takes over/i)
    expect(weak(gdps, 'ds1')!.why).toMatch(/Metro Mirror.*HyperSwap/)
  })
})

describe('17: losing the equipment that recovery depends on', () => {
  const mirrored = make({
    sites: TWO, devices: [power('p1'), array('fs1'), power('p2', { siteId: 'two' }), array('fs2', { siteId: 'two' }), box('sw1', 'ibm-san64b-7'), box('sw2', 'ibm-san64b-7', { siteId: 'two' }), array('spare')],
    partitions: [lpar('erp', 'p1', 'fs1')], workloads: [work('ERP', { partitionId: 'erp' })], links: [...san(['p1', 'fs1', 'spare'], ['sw1']), ...san(['p2', 'fs2'], ['sw2'])],
    protections: [{ id: 'am', name: 'Array mirror', kind: 'async-mirror', scope: { partitionIds: ['erp'] }, fromDeviceId: 'fs1', toDeviceId: 'fs2', toSiteId: 'two', rpoMin: 5 }],
  })
  it('leaves the work running without a recovery site', () => {
    for (const id of ['p2', 'fs2']) {
      const r = run(mirrored, dev(id)), w = of(r, 'erp')
      expect(w.status, id).toBe('degraded')
      expect(w.lostRedundancy.join(' '), id).toMatch(new RegExp(`ERP has no recovery site until ${id.toUpperCase()} is back`))
    }
  })
  it('includes the array that holds the replica of a server', () => {
    const replica = Environment.parse({ ...mirrored, partitions: [...mirrored.partitions, lpar('std', 'p2', 'fs2', { purpose: 'dr' })], protections: [{ id: 'db', name: 'Log shipping', kind: 'db-replication', scope: { partitionIds: ['erp'] }, toDeviceId: 'p2', toSiteId: 'two', rpoMin: 5 }] })
    expect(of(run(replica, dev('fs2')), 'erp').lostRedundancy.join(' ')).toMatch(/no recovery site until FS2 is back/)
  })
  it('claims nothing about work that is not recorded', () => {
    const r = run(mirrored, dev('spare'))
    expect(r.headline).toMatch(/none of the recorded workloads/)
    expect(r.headline).toMatch(/what uses it is not recorded/)
  })
})

describe('18: work lost to ransomware', () => {
  it('is at most the time the attacker was inside, because newer copies may be clean', () => {
    const e = make({
      devices: [power('p1'), array('fs1'), box('tl', 'ibm-ts4300'), box('sw', 'ibm-san64b-7')], partitions: [lpar('erp', 'p1', 'fs1')], workloads: [work('ERP', { partitionId: 'erp' })], links: san(['p1', 'fs1', 'tl'], ['sw']),
      protections: [{ id: 'tape', name: 'Tape', kind: 'backup-tape', scope: { partitionIds: ['erp'] }, toDeviceId: 'tl', everyMin: 1440, retentionDays: 60, offline: true, lastTested: '2026-09-01' }],
    }), r = run(e, { kind: 'ransomware', dwellDays: 14 })
    expect(of(r, 'erp').recovery!.rpoMin).toEqual({ min: 0, max: 15 * 1440 })
    expect(r.headline).toMatch(/loses up to 15 days of work/)
  })
})

describe('19: an array at the other site that only the mirror reaches', () => {
  const metro = (more: Partial<Input> = {}) => make({
    sites: TWO, devices: [power('p1'), array('fs1'), power('p2', { siteId: 'two' }), array('fs2', { siteId: 'two' }), box('sw1', 'ibm-san64b-7'), box('sw2', 'ibm-san64b-7', { siteId: 'two' })],
    partitions: [lpar('db', 'p1', 'fs1')], workloads: [work('Records', { partitionId: 'db' })], links: [...san(['p1', 'fs1'], ['sw1']), ...san(['p2', 'fs2'], ['sw2']), { id: 'dwdm', a: 'sw1', b: 'sw2', kind: 'dark-fibre', purpose: 'replication', distanceKm: 28 }],
    protections: [{ id: 'mm', name: 'Metro Mirror', kind: 'sync-mirror', scope: { partitionIds: ['db'] }, fromDeviceId: 'fs1', toDeviceId: 'fs2', toSiteId: 'two', rpoMin: 0 }], ...more,
  })
  it('is used from the server beside it, and staying put is offered with its conditions', () => {
    const w = of(run(metro(), dev('fs1')), 'records')
    expect(w.recovery!.targetDeviceId).toBe('p2')
    expect(w.recovery!.assumptions.join(' ')).toMatch(/P1.*zon.*map.*about 0\.3 ms/)
  })
  it('is used from where the work runs now when the storage networks are joined', () => {
    const e = metro(), joined = Environment.parse({ ...e, links: e.links.map((l) => (l.id === 'dwdm' ? { ...l, purpose: 'isl' } : l)) })
    expect(of(run(joined, dev('fs1')), 'records').recovery!.targetDeviceId).toBe('p1')
  })
})

describe('22: a power feed, and how many supplies each machine has', () => {
  const fed = (feeds?: 1 | 2) => make({
    devices: [power('p1', { config: { powerFeeds: 2 } }), array('fs1', { config: { powerFeeds: 2 } }), box('sw', 'ibm-san24b-6', feeds ? { config: { powerFeeds: feeds } } : {})],
    partitions: [lpar('erp', 'p1', 'fs1')], workloads: [work('ERP', { partitionId: 'erp' })], links: san(['p1', 'fs1'], ['sw']),
  })
  const cut = (feeds?: 1 | 2) => run(fed(feeds), { kind: 'power-feed', id: 'one' })
  it('says which machines are assumed to have two', () => {
    expect(cut().headline).toMatch(/assuming that SW has two power supplies/)
    expect(of(cut(), 'erp').lostRedundancy.join(' ')).toMatch(/SW has two power supplies.*not recorded/)
    expect(said(cut(2))).not.toMatch(/assum/)
    expect(of(cut(1), 'erp').status).toBe('down')
  })
})

describe('read again as the client\'s engineer', () => {
  const backup = (x: Partial<NonNullable<Input['protections']>[number]> = {}) => ({ id: 'bk', name: 'Backup', kind: 'backup-tape' as const, scope: { partitionIds: ['erp'] }, toDeviceId: 'lib', everyMin: 1440, offsiteEveryMin: 1440, lastTested: '2026-09-01', ...x })
  const tape = (dr: Partial<Device>, x: Partial<Input> = {}) => make({
    sites: TWO, devices: [power('p1'), array('fs1'), box('lib', 'ibm-ts4300', { config: { drives: 2, notes: 'LTO-9, full height' } }), power('dr', { siteId: 'two', ...dr }), box('sw', 'ibm-san64b-7')],
    partitions: [lpar('erp', 'p1', 'fs1')], workloads: [work('Orders', { partitionId: 'erp' })], links: san(['p1', 'fs1', 'lib'], ['sw']), protections: [backup()], ...x,
  })
  const small = { config: { coresInstalled: 4, coresActive: 4, memoryGB: 32 } }

  it('writes names the way the client does', () => {
    const e = make({ devices: [power('p1'), array('fs1')], partitions: [lpar('payroll', 'p1', 'fs1')], workloads: [work('Pay', { partitionId: 'payroll' })], links: san(['p1'], ['fs1']) })
    expect(of(run(e, dev('p1')), 'pay').cause).toMatch(/^payroll runs on P1/)
    expect(of(run(e, dev('fs1')), 'pay').cause).toMatch(/^The data of payroll/)
  })
  it('says once what several servers have in common', () => {
    const e = make({ devices: [power('p1'), array('fs1')], partitions: ['a1', 'b1', 'c1'].map((x) => lpar(x, 'p1', 'fs1')), workloads: [work('Pay', { partitionId: 'a1', tier: 'app' }, { partitionId: 'b1', tier: 'db' }), work('Tax', { partitionId: 'c1' })], links: san(['p1'], ['fs1']) })
    expect(of(run(e, dev('fs1')), 'pay').cause).toBe('The data of a1 and b1 is on FS1, which has failed.')
    expect(weak(e, 'fs1')!.why).toMatch(/The data of a1 and b1 is on FS1; the data of c1 is on FS1\./)
  })
  it('uses the remote restart on record, tested or not, before inventing a move by hand', () => {
    const e = make({
      devices: [power('p1'), power('p2'), array('fs1'), box('sw', 'ibm-san64b-7')], partitions: [lpar('app', 'p1', 'fs1')], workloads: [work('App', { partitionId: 'app' })], links: san(['p1', 'p2', 'fs1'], ['sw']),
      protections: [{ id: 'rr', name: 'Remote restart', kind: 'restart-ha', scope: { partitionIds: ['app'] }, toDeviceId: 'p2' }],
    })
    const r = run(e, dev('p1'))
    expect(of(r, 'app').recovery).toMatchObject({ protectionId: 'rr', targetDeviceId: 'p2' })
    expect(said(r)).not.toMatch(/does not cover this move/)
  })
  it('names the next way back when a start by hand may not fit, on another server', () => {
    const e = (kind: 'sync-mirror' | 'backup-disk') => make({
      sites: TWO, devices: [power('p1'), box('p2', 'ibm-power-s1022'), array('fs1'), power('p3', { siteId: 'two' }), array('fs2', { siteId: 'two' }), box('sw', 'ibm-san64b-7')], partitions: [lpar('app', 'p1', 'fs1')], workloads: [work('App', { partitionId: 'app' })],
      links: [...san(['p1', 'p2', 'fs1'], ['sw']), ...san(['p3'], ['fs2'])], protections: [{ id: 'cp', name: 'Second copy', kind, scope: { partitionIds: ['app'] }, fromDeviceId: 'fs1', toDeviceId: kind === 'sync-mirror' ? 'fs2' : 'fs1', everyMin: 1440, lastTested: '2026-09-01' }],
    })
    const w = of(run(e('sync-mirror'), dev('p1')), 'app').recovery!
    expect(w).toMatchObject({ targetDeviceId: 'p2', fits: 'unknown' })
    expect(w.gaps.join(' ')).toMatch(/Whether P2 has room for app is not recorded/)
    expect(w.assumptions.join(' ')).toMatch(/next way back is Second copy on P3/)
    expect(said(run(e('backup-disk'), dev('p1')))).not.toMatch(/next way back is Second copy on P2/)
  })
  it('restores to the server that still works, and does not call it too small when storage is what is missing', () => {
    const r = run(tape(small), dev('fs1'))
    expect(of(r, 'orders').recovery).toMatchObject({ targetDeviceId: 'p1' })
    expect(r.headline).not.toMatch(/too small/)
    expect(r.headline).toMatch(/depends on how soon storage/)
    expect(run(tape(small), dev('p1')).headline).toMatch(/DR, where it would run, is too small/)
  })
  it('does not speak of the old library when cartridges are read somewhere else', () => {
    const r = of(run(tape({}), lose('one')), 'orders').recovery!
    expect(r.targetDeviceId).toBe('dr')
    expect(r.gaps.join(' ')).toMatch(/No working tape drive is recorded at Dock Road/)
    expect([...r.gaps, ...r.needs, ...r.assumptions].join(' ')).not.toMatch(/FS1|LIB/)
  })
  it('does not load cartridges into virtual tape', () => {
    const e = tape({}), more = Environment.parse({ ...e, devices: [...e.devices, box('vtl', 'generic-vtl', { siteId: 'two' })] })
    expect(of(drill(more, loadCatalog(), [lose('one')]), 'orders').recovery!.gaps.join(' ')).toMatch(/No working tape drive is recorded at Dock Road/)
  })
  it('misses the only server a backup could be restored to', () => {
    const w = of(run(tape({}), dev('dr')), 'orders')
    expect(w.status).toBe('degraded')
    expect(w.lostRedundancy.join(' ')).toMatch(/Orders has no server at another site to be restored on until DR is back/)
  })
  it('warns when the measured time is longer than the estimate, target or not', () => {
    const e = make({
      sites: TWO, devices: [power('p1'), array('fs1'), power('p2', { siteId: 'two' }), array('fs2', { siteId: 'two' })], partitions: [lpar('erp', 'p1', 'fs1')], workloads: [work('Orders', { partitionId: 'erp' })],
      links: [...san(['p1'], ['fs1']), ...san(['p2'], ['fs2'])], protections: [{ id: 'mm', name: 'Metro Mirror', kind: 'sync-mirror', scope: { partitionIds: ['erp'] }, fromDeviceId: 'fs1', toDeviceId: 'fs2', rpoMin: 0, lastTested: '2026-09-01', testTookMin: 2400 }],
    })
    expect(of(run(e, lose('one')), 'orders').recovery!.gaps.join(' ')).toMatch(/last test of Metro Mirror took .*longer than the typical range/)
  })
  it('does not promise a virtualizer its own drives', () => {
    const e = make({ devices: [power('p1'), box('svc1', 'ibm-svc-sv3'), box('u1', 'dell-unity-xt'), box('sw', 'ibm-san64b-7')], partitions: [lpar('erp', 'p1', 'svc1')], workloads: [work('ERP', { partitionId: 'erp' })], links: san(['p1', 'svc1', 'u1'], ['sw']) })
    expect(of(run(e, dev('svc1')), 'erp').repair).toMatch(/If SVC1 can be repaired, nothing is lost/)
    expect(of(run(e, dev('u1')), 'erp').repair).toMatch(/If U1 can be repaired with its drives intact/)
  })
})

describe('a mirror that the operating system keeps', () => {
  const mirror = (toDeviceId: string, x: { rpoMin?: number; osId?: string } = {}) => make({
    sites: TWO, devices: [power('p1'), array('fs1'), array('fs2'), power('p2', { siteId: 'two' }), array('fs3', { siteId: 'two' }), box('sw', 'ibm-san64b-7')],
    partitions: [lpar('erp', 'p1', 'fs1', { osId: x.osId ?? 'ibm-aix' }), lpar('spare', 'p2', 'fs3', { osId: x.osId ?? 'ibm-aix', purpose: 'dr' })], workloads: [work('Orders', { partitionId: 'erp' })],
    links: [...san(['p1', 'fs1', 'fs2'], ['sw']), ...san(['p2'], ['fs3'])],
    protections: [{ id: 'hm', name: 'Mirroring', kind: 'host-mirror', scope: { partitionIds: ['erp'] }, fromDeviceId: toDeviceId === 'p2' ? 'p1' : 'fs1', toDeviceId, rpoMin: x.rpoMin, lastTested: '2026-09-01' }],
  })
  it('carries on when the server writes to both arrays itself', () => {
    expect(of(run(mirror('fs2'), dev('fs1')), 'orders').status).toBe('degraded')
  })
  it('stops, and may lose the last minutes, when the second copy runs behind', () => {
    const w = of(run(mirror('p2', { rpoMin: 5 }), dev('fs1')), 'orders')
    expect(w).toMatchObject({ status: 'down', recovery: { protectionId: 'hm', targetDeviceId: 'p2', rpoMin: { min: 0, max: 5 } } })
    expect(of(run(mirror('p2', { rpoMin: 5 }), lose('one')), 'orders').recovery!.rpoMin).toEqual({ min: 0, max: 5 })
  })
  it('has to be switched over on IBM i, where the other system holds the copy', () => {
    const w = of(run(mirror('p2', { rpoMin: 0, osId: 'ibm-i' }), dev('fs1')), 'orders')
    expect(w).toMatchObject({ status: 'down', recovery: { protectionId: 'hm', targetDeviceId: 'p2', rpoMin: { min: 0, max: 0 } } })
    expect(w.recovery!.steps.map((s) => s.title).join(' ')).toMatch(/spare becomes production/)
  })
})

describe('a restore over a line whose speed nobody recorded', () => {
  const restore = (gb?: number) => make({
    devices: [power('p1'), array('fs1'), box('lib', 'ibm-ts4300', { config: { drives: 1, notes: 'LTO-9, full height' } })], partitions: [lpar('erp', 'p1', 'fs1')],
    workloads: [{ ...work('Orders', { partitionId: 'erp' }), rtoTargetMin: 60000 }], links: [...san(['p1'], ['fs1'], { speedGb: 32 }), ...san(['p1'], ['lib'], { speedGb: gb })],
    protections: [{ id: 'bk', name: 'Backup', kind: 'backup-tape', scope: { partitionIds: ['erp'] }, toDeviceId: 'lib', everyMin: 1440, lastTested: '2026-09-01' }],
  })
  const wrong: Fault = { kind: 'admin-error', partitionId: 'erp' }
  it('has a time that is a minimum, and says what is missing', () => {
    const r = run(restore(), wrong), w = of(r, 'orders')
    expect(w.recovery!.atLeast).toBe(true)
    expect(w.meetsRto).toBeUndefined()
    expect(r.headline).toMatch(/or longer/)
    expect(w.recovery!.steps.find((s) => /restored from tape/.test(s.title))!.detail).toMatch(/speed of P1 to LIB is not recorded/)
  })
  it('has a full time when the speeds are known', () => {
    const r = run(restore(32), wrong), w = of(r, 'orders')
    expect(w.recovery!.atLeast).toBeUndefined()
    expect(w.meetsRto).toBe(true)
    expect(r.headline).not.toMatch(/or longer/)
  })
})
