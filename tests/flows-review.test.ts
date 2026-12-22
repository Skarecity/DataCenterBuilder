import { describe, expect, it } from 'vitest'
import { loadCatalog } from '@/catalog/node'
import { flow, flowsFor, type Flow, type Hop } from '@/engine/flows'
import { Environment, type EnvironmentInput } from '@/model/environment'
import { catalogWith, harbor } from './flows-fixtures'

/** What an IBM architect disputed in the walks. Each case is a small environment with invented names. */

const real = loadCatalog(), bare = catalogWith()
const text = (f: Flow) => [f.title, f.summary, ...f.hops.flatMap((h) => [h.title, h.what, h.why]), ...f.caveats].join(' ')
const at = (f: Flow, id: string) => f.hops.filter((h) => h.deviceId === id)
const step = (f: Flow, title: RegExp): Hop => { const h = f.hops.find((x) => title.test(x.title)); if (!h) throw new Error(`No step ${title} in: ${f.hops.map((x) => x.title).join(' | ')}`); return h }
const sum = (hops: Hop[], k: 'min' | 'max') => hops.reduce((n, h) => n + (h.us?.[k] ?? 0), 0)

type Parts = NonNullable<EnvironmentInput['partitions']>
type Part = Omit<Parts[number], 'id' | 'name' | 'deviceId' | 'kind'> & { id: string; on: string; kind?: Parts[number]['kind'] }
/** Two servers with a SAN and a LAN at one site, and a third server at another. */
function plant(over: Partial<EnvironmentInput> & { parts: Part[]; server?: string }): Environment {
  const { parts, server = 'ibm-power-s1024', ...rest } = over
  return Environment.parse({
    schema: 1, name: 'Plant',
    sites: [{ id: 'mill', name: 'Mill Lane', role: 'production' }, { id: 'quay', name: 'Quay Street', role: 'dr', distanceKm: 30 }],
    devices: [
      ...['one', 'two'].map((id) => ({ id, name: `SERVER-${id.toUpperCase()}`, siteId: 'mill', productId: server })), { id: 'far', name: 'SERVER-FAR', siteId: 'quay', productId: server },
      { id: 'arr', name: 'ARRAY-1', siteId: 'mill', productId: 'ibm-flashsystem-9500' }, { id: 'arr2', name: 'ARRAY-2', siteId: 'quay', productId: 'ibm-flashsystem-9500' },
      { id: 'sana', name: 'SAN-A', siteId: 'mill', productId: 'ibm-san64b-7' }, { id: 'lan', name: 'LAN-1', siteId: 'mill', productId: 'cisco-nexus-93180yc-fx3' }, { id: 'lan2', name: 'LAN-2', siteId: 'quay', productId: 'cisco-nexus-93180yc-fx3' },
    ],
    partitions: parts.map(({ on, kind = 'lpar', ...p }) => ({ ...p, name: p.id.toUpperCase(), deviceId: on, kind })),
    workloads: [{ id: 'w', name: 'Orders', members: [{ partitionId: parts[0]!.id, tier: 'all' }] }],
    links: [
      ...['one', 'two', 'arr'].map((x) => ({ id: `s-${x}`, a: x, b: 'sana', kind: 'fc' as const, purpose: 'san' as const, speedGb: 32 })), ...['one', 'two'].map((x) => ({ id: `n-${x}`, a: x, b: 'lan', kind: 'eth' as const, purpose: 'lan' as const, speedGb: 25 })),
      { id: 'n-far', a: 'far', b: 'lan2', kind: 'eth', purpose: 'lan', speedGb: 25 }, { id: 'between', a: 'lan', b: 'lan2', kind: 'dark-fibre', purpose: 'replication', speedGb: 10, distanceKm: 30 },
    ],
    ...rest,
  })
}
const disk = [{ deviceId: 'arr', via: 'fc' as const, usableTB: 10 }]

describe('item 6: three kinds of second copy', () => {
  const vm = (productId: string, name: string) => plant({
    server: 'dell-poweredge-r660',
    parts: [{ id: 'sql01', on: 'one', kind: 'vm', osId: 'windows-server', storage: disk }, { id: 'dc01', on: 'far', kind: 'vm', osId: 'windows-server', purpose: 'dr', storage: [{ deviceId: 'arr2', via: 'fc' }] }],
    software: [{ id: 's', productId: 'vmware-vsphere', on: { kind: 'device', id: 'one' } }],
    protections: [{ id: 'r', name, kind: 'logical-replication', productId, scope: { partitionIds: ['sql01'] }, fromDeviceId: 'one', toDeviceId: 'far', rpoMin: 15 }],
  })
  it('a hypervisor sends changed blocks to a machine that is off, and no unrelated machine is named', () => {
    for (const [id, name] of [['vmware-vsphere', 'vSphere Replication'], ['', 'Zerto to Quay Street']] as const) {
      const f = flow(vm(id || (undefined as unknown as string), name), real, 'w', 'async-replication'), t = text(f)
      expect(t).not.toMatch(/DC01|log record|reads the log|live copy|read for reports/)
      expect(f.hops.some((h) => h.partitionId === 'dc01')).toBe(false)
      expect(t).toMatch(/changed blocks|blocks .*have changed/i)
      expect(step(f, /stays off/i).deviceId).toBe('far')
      expect(at(f, 'far').every((h) => !h.waiting)).toBe(true)
    }
  })
  it('a hypervisor copy recorded as a mirror to an array is still sent by the hypervisor', () => {
    const e = vm('vmware-vsphere', 'vSphere Replication')
    Object.assign(e.protections[0]!, { kind: 'async-mirror', fromDeviceId: 'arr', toDeviceId: 'arr2', toSiteId: 'quay' })
    for (const [name, productId] of [['vSphere Replication', 'vmware-vsphere'], ['Zerto', undefined], ['Veeam replicas', 'veeam'], ['RecoverPoint for Virtual Machines', undefined]] as const) {
      Object.assign(e.protections[0]!, { name, productId })
      const f = flow(e, real, 'w', 'async-replication')
      expect(f.hops.map((h) => h.title), name).toEqual(expect.arrayContaining(['Changed blocks are noted', 'Replica disks are updated', 'Second machine stays off']))
      expect(text(f), name).not.toMatch(/Array sends|Second array|DC01/)
      expect(step(f, /^Replica disks/), name).toMatchObject({ deviceId: 'far', toDeviceId: 'arr2' })
    }
    // Site Recovery Manager only starts the recovery: the array may well be what copies.
    Object.assign(e.protections[0]!, { name: 'Site Recovery Manager', productId: undefined })
    expect(text(flow(e, real, 'w', 'async-replication'))).toMatch(/Array sends/)
  })
  it('names one of several servers that could receive a hypervisor copy, and says so', () => {
    const e = vm('vmware-vsphere', 'vSphere Replication')
    e.devices.push({ ...e.devices.find((d) => d.id === 'far')!, id: 'far2', name: 'SERVER-FAR-2' })
    Object.assign(e.protections[0]!, { kind: 'async-mirror', fromDeviceId: 'arr', toDeviceId: 'arr2', toSiteId: 'quay' })
    const f = flow(e, real, 'w', 'async-replication')
    expect(step(f, /^Replica disks/).deviceId).toBe('far')
    expect(f.caveats.join(' ')).toMatch(/any of the servers at Quay Street/i)
  })
  it('a database copy names the standby only when the record supports it', () => {
    const db = (software: EnvironmentInput['software'], extra: Part[] = []) => plant({
      parts: [{ id: 'ora1', on: 'one', osId: 'ibm-aix', storage: disk }, { id: 'nim1', on: 'far', osId: 'ibm-aix' }, ...extra], software,
      protections: [{ id: 'dg', name: 'Data Guard', kind: 'db-replication', scope: { partitionIds: ['ora1'] }, fromDeviceId: 'one', toDeviceId: 'far', rpoMin: 1 }],
    })
    const unknown = flow(db([]), real, 'w', 'async-replication')
    expect(text(unknown)).not.toMatch(/NIM1/)
    expect(unknown.caveats.join(' ')).toMatch(/which partition on SERVER-FAR .*not recorded/i)
    const on = (id: string) => ({ id: `s-${id}`, productId: 'oracle-database', on: { kind: 'partition' as const, id } })
    const known = flow(db([on('ora1'), on('ora2')], [{ id: 'ora2', on: 'far', osId: 'ibm-aix', purpose: 'dr' }]), real, 'w', 'async-replication')
    expect(text(known)).toMatch(/ORA2/)
    expect(text(known)).toMatch(/log records/)
    expect(text(known)).not.toMatch(/NIM1/)
  })
  it('IBM i replication applies journal entries to a live copy', () => {
    const f = flow(plant({
      parts: [{ id: 'prod', on: 'one', osId: 'ibm-i', storage: disk }, { id: 'drprod', on: 'far', osId: 'ibm-i', purpose: 'dr' }],
      protections: [{ id: 'mx', name: 'MIMIX', kind: 'logical-replication', scope: { partitionIds: ['prod'] }, fromDeviceId: 'one', toDeviceId: 'far', rpoMin: 1 }],
    }), real, 'w', 'async-replication')
    expect(text(f)).toMatch(/journal entries/)
    expect(text(f)).toMatch(/live copy/)
    expect(f.hops.some((h) => h.partitionId === 'drprod')).toBe(true)
  })
  it('mirroring done by the operating system leaves the copy closed', () => {
    const f = flow(plant({
      parts: [{ id: 'prod', on: 'one', osId: 'ibm-i', storage: disk }, { id: 'drprod', on: 'far', osId: 'ibm-i', purpose: 'dr' }],
      protections: [{ id: 'gm', name: 'Geographic mirroring', kind: 'host-mirror', scope: { partitionIds: ['prod'] }, fromDeviceId: 'one', toDeviceId: 'far', rpoMin: 0 }],
    }), real, 'w', 'replicated-write')
    expect(text(f)).not.toMatch(/log records|live copy|read for reports|Database sends/)
    expect(text(f)).toMatch(/until .*(opened|started|takes over)/i)
  })
})

describe('item 7: copies from server to server', () => {
  const hana = (to: 'two' | 'far', rpoMin?: number) => plant({
    parts: [{ id: 'hana1', on: 'one', osId: 'suse-linux', storage: disk }, { id: 'hana2', on: to, osId: 'suse-linux', purpose: 'ha', storage: [{ deviceId: to === 'far' ? 'arr2' : 'arr', via: 'fc' }] }],
    software: ['hana1', 'hana2'].map((id) => ({ id: `s-${id}`, productId: 'sap-hana', on: { kind: 'partition' as const, id } })),
    protections: [{ id: 'hsr', name: 'HANA system replication', kind: 'db-replication', scope: { partitionIds: ['hana1'] }, fromDeviceId: 'one', toDeviceId: to, ...(rpoMin === undefined ? {} : { rpoMin }) }],
  })
  const afterCommit = (f: Flow) => f.hops.slice(f.hops.findIndex((h) => /sends/.test(h.title) && h.partitionId === 'hana1'))
  it('goes over the LAN, never the Fibre Channel SAN', () => {
    for (const to of ['two', 'far'] as const) for (const rpo of [0, 5]) {
      const f = flow(hana(to, rpo), real, 'w', rpo ? 'async-replication' : 'replicated-write'), used = f.hops.filter((h) => h.component === 'optics' || h.linkId?.startsWith('n-'))
      expect(used.length).toBeGreaterThan(0)
      if (rpo) expect(afterCommit(f).some((h) => h.linkId?.startsWith('s-') || h.deviceId === 'sana')).toBe(false)
      expect(f.hops.some((h) => h.linkId === 's-two')).toBe(false)
    }
    const none = hana('two', 5)
    none.links = none.links.filter((l) => !l.id.startsWith('n-'))
    const f = flow(none, real, 'w', 'async-replication')
    expect(f.hops.some((h) => h.linkId === 's-two')).toBe(false)
    expect(f.caveats.join(' ')).toMatch(/No link between SERVER-ONE and SERVER-TWO/)
  })
  it('waits when synchronous, and does not when it runs behind', () => {
    const sync = flow(hana('two', 0), real, 'w', 'replicated-write')
    expect(flowsFor(hana('two', 0), 'w')).not.toContain('async-replication')
    expect(at(sync, 'two').some((h) => h.waiting && h.us)).toBe(true)
    expect(sync.summary).not.toMatch(/without holding/)
    expect(at(flow(hana('two', 5), real, 'w', 'async-replication'), 'two').every((h) => !h.waiting)).toBe(true)
  })
  it('speaks of a second site and of losing one only when there are two', () => {
    const near = flow(hana('two', 5), real, 'w', 'async-replication'), far = flow(hana('far', 5), real, 'w', 'async-replication')
    expect(near.title).not.toMatch(/site/i)
    expect(far.title).toMatch(/second site/i)
    expect(text(near)).not.toMatch(/survives the loss of (the first site|Mill Lane)/)
    expect(text(near)).toMatch(/survives the loss of SERVER-ONE/)
    expect(text(near)).toMatch(/both .*ARRAY-1/i) // both copies sit on one array here
    expect(text(far)).toMatch(/survives the loss of Mill Lane/)
  })
  it('counts the nearby synchronous copy in the wait when a second copy runs behind', () => {
    const e = hana('two', 0)
    e.protections.push({ ...e.protections[0]!, id: 'hsr2', name: 'HANA system replication to Quay Street', toDeviceId: 'far', rpoMin: 5 })
    expect(flowsFor(e, 'w')).toEqual(expect.arrayContaining(['replicated-write', 'async-replication']))
    const both = flow(e, real, 'w', 'async-replication')
    expect(both.totalUs).toEqual(flow(e, real, 'w', 'replicated-write').totalUs)
  })
})

describe('item 13: tape speed', () => {
  const tape = (library: { productId?: string; config: object; name?: string }) => {
    const e = plant({
      parts: [{ id: 'prod', on: 'one', osId: 'ibm-i', storage: disk }],
      protections: [{ id: 'b', name: 'BRMS to tape', kind: 'backup-tape', productId: 'ibm-brms', scope: { partitionIds: ['prod'] }, fromDeviceId: 'one', toDeviceId: 'lib' }],
    })
    e.devices.push(...Environment.parse({ schema: 1, name: 'x', sites: [{ id: 'mill', name: 'Mill Lane', role: 'production' }], devices: [{ id: 'lib', name: library.name ?? 'LIBRARY', siteId: 'mill', category: 'tape-library', ...library }] }).devices)
    e.links.push({ id: 'lib', a: 'lib', b: 'sana', kind: 'fc', purpose: 'backup', speedGb: 32, count: 2, assumed: [] })
    const f = flow(e, real, 'w', 'backup')
    return { f, drives: step(f, /^Tape drives?/) }
  }
  it('follows the generation and the height of the drive', () => {
    const each = (productId: string, notes: string, drivesInstalled: number) => tape({ productId, config: { notes, drivesInstalled } }).drives.rateMBs! / drivesInstalled
    expect(each('ibm-ts4300', 'LTO-7', 2)).toBe(300)
    expect(each('ibm-ts4300', 'LTO-9, 3 drives', 3)).toBe(300)
    expect(each('ibm-ts2900', 'LTO-9', 1)).toBe(300)
    expect(each('ibm-ts4500', 'LTO-9', 4)).toBe(400)
    expect(each('ibm-ts4500', 'LTO-8', 4)).toBe(360)
    expect(each('ibm-ts4300', 'LTO-8 half-height', 2)).toBe(300)
    expect(each('ibm-ts4300', 'one LTO-9 full-height drive', 1)).toBe(400)
    expect(each('ibm-ts4300', 'LTO-6', 1)).toBe(160)
  })
  it('marks a figure as published only when the catalog holds it', () => {
    expect(tape({ productId: 'ibm-ts4500', config: { notes: 'LTO-9', drivesInstalled: 4 } }).drives.basis).toBe('catalog')
    expect(tape({ productId: 'ibm-ts4300', config: { notes: 'LTO-7', drivesInstalled: 2 } }).drives.basis).toBe('typical')
  })
  it('treats two drives as two streams', () => {
    const { f } = tape({ productId: 'ibm-ts4300', config: { notes: 'LTO-7', drivesInstalled: 2 } })
    expect(f.bottleneck).toMatch(/2 tape drives in LIBRARY, at 300 MB\/s each/)
    expect(f.caveats.join(' ')).toMatch(/one drive writes one stream|split/i)
    expect(f.durationMin!.max).toBeCloseTo(10e6 / 300 / 60, 0) // one stream, on one drive
  })
  it('says when the generation is a guess', () => {
    const { f, drives } = tape({ productId: 'ibm-ts4500', config: {} })
    expect(f.caveats.join(' ')).toMatch(/generation .*not recorded/i)
    expect(drives.basis).toBe('typical')
  })
})

describe('item 14: a backup in the cloud', () => {
  const cloud = (device: boolean) => plant({
    parts: [{ id: 'prod', on: 'one', osId: 'ibm-aix', storage: disk }],
    sites: [{ id: 'mill', name: 'Mill Lane', role: 'production' }, { id: 'quay', name: 'IBM Cloud Frankfurt', role: 'dr', kind: 'cloud', region: 'Frankfurt' }],
    ...(device ? {} : { devices: [{ id: 'one', name: 'SERVER-ONE', siteId: 'mill', productId: 'ibm-power-s1024' }, { id: 'arr', name: 'ARRAY-1', siteId: 'mill', productId: 'ibm-flashsystem-9500' }], links: [] }),
    protections: [{ id: 'c', name: 'Backup to the cloud', kind: 'backup-cloud', productId: 'ibm-cloud-object-storage', scope: {}, fromDeviceId: 'one', toSiteId: 'quay', immutable: true, retentionDays: 30 }],
  })
  it('names the object storage and the place that are on record', () => {
    for (const device of [true, false]) for (const k of ['backup', 'restore'] as const) {
      const f = flow(cloud(device), real, 'w', k)
      expect(text(f)).not.toMatch(/keeps its copies is not recorded/)
      expect(text(f)).toMatch(/IBM Cloud Object Storage/)
      expect(text(f)).toMatch(/Frankfurt/)
    }
  })
  it('shows the way there', () => {
    expect(flow(cloud(true), real, 'w', 'backup').hops.map((h) => h.linkId)).toEqual(expect.arrayContaining(['n-one', 'between']))
  })
  it('still asks when neither place nor service is recorded', () => {
    const e = cloud(true)
    delete e.protections[0]!.toSiteId
    delete e.protections[0]!.productId
    expect(text(flow(e, real, 'w', 'backup'))).toMatch(/keeps its copies is not recorded/)
  })
})

describe('item 16: published figures hold only for the products they name', () => {
  const on = (productId: string | undefined, extra: object = {}) => {
    const e = plant({ parts: [{ id: 'prod', on: 'one', osId: 'ibm-aix', storage: disk }] })
    Object.assign(e.devices.find((d) => d.id === 'arr')!, { productId, category: 'storage-array', ...extra })
    return e
  }
  const read = (productId: string | undefined, kind: 'read-hit' | 'read-miss', extra?: object) => { const f = flow(on(productId, extra), real, 'w', kind); return { f, h: at(f, 'arr').find((h) => h.us)! } }
  it('uses the sourced figure where it applies, and a range where it does not', () => {
    expect(read('ibm-flashsystem-9600', 'read-hit').h).toMatchObject({ us: { min: 50, max: 50 }, basis: 'catalog' })
    for (const id of ['ibm-ds8950f', 'pure-flasharray-x', 'ibm-storwize-v5000', 'dell-powerstore', undefined]) for (const k of ['read-hit', 'read-miss'] as const) {
      const { h } = read(id, k)
      expect(h.basis, `${id} ${k}`).toBe('typical')
      expect(h.us!.max, `${id} ${k}`).toBeGreaterThan(h.us!.min)
    }
  })
  it('never beats the best case the maker publishes', () => {
    expect(read('ibm-ds8950f', 'read-hit').h.us!.min).toBeGreaterThanOrEqual(80)
    expect(read('pure-flasharray-x', 'read-hit').h.us!.min).toBeGreaterThanOrEqual(250)
    expect(read('ibm-flashsystem-c200', 'read-miss').h).toMatchObject({ us: { min: 1000, max: 2000 }, basis: 'catalog' })
  })
  it('gives an array that may hold spinning disk a range that reaches spinning disk', () => {
    for (const id of ['ibm-storwize-v5000', 'ibm-storwize-v7000', 'ibm-flashsystem-5035', 'dell-unity-xt', 'netapp-fas', undefined]) {
      const { f, h } = read(id, 'read-miss')
      expect(h.us!.max, String(id)).toBeGreaterThanOrEqual(3000)
      expect(f.title, String(id)).not.toMatch(/flash/i)
      expect(text(f), String(id)).toMatch(/spinning disk/)
      expect(h.what, String(id)).not.toMatch(/its flash/)
    }
    expect(read('dell-unity-xt', 'read-miss', { config: { notes: 'all-flash' } }).f.title).toMatch(/flash/i)
    expect(text(flow(on('ibm-storwize-v5000'), real, 'w', 'write'))).not.toMatch(/flash/i)
  })
  it('holds processors and switches to the same rule', () => {
    const memory = flow(on('ibm-flashsystem-9600'), real, 'w', 'read-hit').hops[1]!
    expect(memory.basis).toBe('typical') // the figure is for Power11, this is a Power10
    const e = on('ibm-flashsystem-9600')
    Object.assign(e.devices.find((d) => d.id === 'one')!, { productId: 'ibm-power-s1124' })
    expect(flow(e, real, 'w', 'read-hit').hops[1]!.basis).toBe('catalog')
    Object.assign(e.devices.find((d) => d.id === 'sana')!, { productId: 'ibm-san256b-7' })
    expect(flow(e, real, 'w', 'read-hit').hops.find((h) => h.deviceId === 'sana')!.basis).toBe('typical') // the figure is for fixed switches, not directors
  })
  it('an array behind a virtualizer brings its own drives', () => {
    const e = on('ibm-svc-sv3', { category: 'storage-virtualizer', name: 'SVC-1' })
    e.devices.push({ ...e.devices.find((d) => d.id === 'arr')!, id: 'back', name: 'UNITY-1', productId: 'dell-unity-xt', category: 'storage-array' })
    e.links.push({ ...e.links.find((l) => l.id === 's-arr')!, id: 's-back', a: 'back' })
    expect(at(flow(e, real, 'w', 'read-miss'), 'back')[0]!.us!.max).toBeGreaterThanOrEqual(3000)
    expect(text(flow(e, real, 'w', 'write'))).not.toMatch(/SVC-1 writes the data from cache to its drives/)
  })
})

describe('item 20: how a snapshot keeps the old data', () => {
  const e = plant({
    parts: [{ id: 'prod', on: 'one', osId: 'ibm-aix', storage: disk }],
    protections: [{ id: 's', name: 'Safeguarded Copy', kind: 'immutable-snapshot', scope: {}, fromDeviceId: 'arr', everyMin: 240, retentionDays: 14, immutable: true }],
  })
  it('is true for arrays that copy aside and for arrays that write elsewhere', () => {
    const t = text(flow(e, real, 'w', 'snapshot'))
    expect(t).not.toMatch(/stores the new one separately/)
    expect(t).toMatch(/before it is replaced/)
    expect(text(flow(e, real, 'w', 'restore'))).not.toMatch(/points the volumes back at the blocks/)
  })
})

describe('item 21: reading from the second copy', () => {
  const db = (osId: string, name: string, productId?: string, kind: 'db-replication' | 'logical-replication' = 'db-replication') => text(flow(plant({
    parts: [{ id: 'a1', on: 'one', osId, storage: disk }, { id: 'b1', on: 'far', osId, purpose: 'dr' }],
    software: productId ? ['a1', 'b1'].map((id) => ({ id: `s-${id}`, productId, on: { kind: 'partition' as const, id } })) : [],
    protections: [{ id: 'r', name, kind, scope: { partitionIds: ['a1'] }, fromDeviceId: 'one', toDeviceId: 'far', rpoMin: 1 }],
  }), real, 'w', 'async-replication'))
  it('is promised only where it is true, and otherwise says what it needs', () => {
    expect(db('ibm-i', 'MIMIX', undefined, 'logical-replication')).toMatch(/can be read for reports/)
    for (const [os, name, id, needs] of [
      ['suse-linux', 'HANA system replication', 'sap-hana', /read-enabled/], ['ibm-aix', 'Data Guard', 'oracle-database', /Active Data Guard/],
      ['ibm-aix', 'HADR', 'ibm-db2', /reads on standby/i], ['linux', 'Log shipping', undefined, /depends on/],
    ] as const) {
      const t = db(os, name, id)
      expect(t, name).not.toMatch(/The copy can be read for reports/)
      expect(t, name).toMatch(needs)
    }
  })
})

describe('item 23: backing up a virtual machine', () => {
  const vm = (change: (e: Environment) => void = () => {}) => {
    const e = plant({
      server: 'dell-poweredge-r660',
      parts: [{ id: 'sql01', on: 'one', kind: 'vm', osId: 'windows-server', storage: disk }, { id: 'veeam01', on: 'two', kind: 'vm', osId: 'windows-server', purpose: 'infrastructure', storage: disk }],
      software: [{ id: 'v', productId: 'vmware-vsphere', on: { kind: 'device', id: 'one' } }],
      protections: [{ id: 'b', name: 'Veeam to disk', kind: 'backup-disk', productId: 'veeam', scope: { partitionIds: ['sql01'] }, fromDeviceId: 'one', toDeviceId: 'dd' }],
    })
    e.devices.push({ ...e.devices[0]!, id: 'dd', name: 'DATADOMAIN', productId: 'dell-data-domain' })
    e.links.push({ id: 'n-dd', a: 'dd', b: 'lan', kind: 'eth', purpose: 'backup', speedGb: 25, count: 1, assumed: [] })
    change(e)
    return e
  }
  it('takes a snapshot, lets the proxy read it, stores it and removes the snapshot', () => {
    const f = flow(vm(), real, 'w', 'backup'), order = [/^Snapshot of the/i, /^Proxy reads/i, /^Backup system stores/i, /^Snapshot is removed/i].map((t) => f.hops.indexOf(step(f, t)))
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    expect(text(f)).not.toMatch(/SQL01 reads its data into memory/)
    expect(step(f, /^Proxy reads/i)).toMatchObject({ deviceId: 'two', partitionId: 'veeam01' })
    expect(f.hops.map((h) => h.linkId).filter(Boolean)).toEqual(['s-arr', 's-two', 'n-two', 'n-dd'])
    expect(f.durationMin).toBeTruthy()
  })
  it('names a link with no recorded speed and does not give a complete time', () => {
    const f = flow(vm((e) => { delete e.links.find((l) => l.id === 'n-dd')!.speedGb }), real, 'w', 'backup')
    expect(f.durationMin).toBeNull()
    expect(f.atLeastMin!.max).toBeGreaterThan(0)
    expect(f.caveats.join(' ')).toMatch(/DATADOMAIN to LAN-1/)
    expect(f.summary).toMatch(/not recorded/)
    expect(f.hops.every((h) => !h.us)).toBe(true)
  })
  it('restores the machine through the proxy, and mentions starting it from the backup', () => {
    const f = flow(vm(), real, 'w', 'restore')
    expect(text(f)).not.toMatch(/SQL01 unpacks/)
    expect(f.caveats.join(' ')).toMatch(/start .*straight from the backup/i)
    expect(f.hops.every((h) => h.waiting)).toBe(true)
  })
  it('lets a partition with its own backup program read its own data', () => {
    const f = flow(plant({
      parts: [{ id: 'prod', on: 'one', osId: 'ibm-aix', storage: disk }],
      protections: [{ id: 'b', name: 'Storage Protect', kind: 'backup-disk', productId: 'ibm-storage-protect', scope: { partitionIds: ['prod'] }, fromDeviceId: 'one', toDeviceId: 'two' }],
    }), real, 'w', 'backup')
    expect(text(f)).toMatch(/PROD reads its data/)
    expect(text(f)).not.toMatch(/snapshot/i)
  })
})

describe('item 24: a switch is described as what it is', () => {
  it('uses network words for a network switch on dark fibre, and SAN words for a SAN switch on a carrier link', () => {
    const e = plant({
      parts: [{ id: 'prod', on: 'one', osId: 'ibm-i', storage: disk }, { id: 'drprod', on: 'far', osId: 'ibm-i', purpose: 'dr' }],
      protections: [{ id: 'mx', name: 'MIMIX', kind: 'logical-replication', scope: { partitionIds: ['prod'] }, fromDeviceId: 'one', toDeviceId: 'far', rpoMin: 1 }],
    })
    const lan = flow(e, real, 'w', 'async-replication').hops.filter((h) => h.deviceId === 'lan' || h.deviceId === 'lan2')
    expect(lan.filter((h) => h.component === 'asic').length).toBeGreaterThan(1)
    for (const h of lan) expect(`${h.title} ${h.what} ${h.why}`).not.toMatch(/zone|frame|storage/i)

    e.protections = [{ ...e.protections[0]!, name: 'Metro Mirror', kind: 'sync-mirror', fromDeviceId: 'arr', toDeviceId: 'arr2' }]
    e.devices.push({ ...e.devices.find((d) => d.id === 'sana')!, id: 'sanb', name: 'SAN-B', siteId: 'quay' })
    e.links.push({ id: 'isl', a: 'sana', b: 'sanb', kind: 'wan', purpose: 'replication', count: 1, distanceKm: 30, assumed: [] }, { id: 's-arr2', a: 'arr2', b: 'sanb', kind: 'fc', purpose: 'san', count: 1, assumed: [] })
    const san = flow(e, real, 'w', 'replicated-write').hops.filter((h) => h.deviceId === 'sana' && h.component === 'asic')
    expect(san.length).toBeGreaterThan(1)
    for (const h of san) expect(`${h.title} ${h.why}`).not.toMatch(/Network switch|address/)
  })
})

describe('what else a client engineer would dispute', () => {
  const plain = (id: string, tier: 'web' | 'app' | 'db', software: EnvironmentInput['software'] = []) => plant({
    parts: [{ id, on: 'one', kind: 'vm', osId: 'windows-server', storage: disk }], software, workloads: [{ id: 'w', name: 'File services', members: [{ partitionId: id, tier }] }],
  })
  it('does not give a file or web server a database it does not have', () => {
    for (const kind of ['read-hit', 'write'] as const) for (const tier of ['web', 'app'] as const) expect(text(flow(plain('files', tier), real, 'w', kind)), `${tier} ${kind}`).not.toMatch(/database|transaction|buffer pool/i)
    expect(text(flow(plain('db', 'db'), real, 'w', 'write'))).toMatch(/The database on DB/)
    expect(text(flow(plain('db', 'app', [{ id: 's', productId: 'oracle-database', on: { kind: 'partition', id: 'db' } }]), real, 'w', 'write'))).toMatch(/The database on DB/)
  })
})

describe('wording that depends on the equipment', () => {
  const local = (productId = 'ibm-ts2900', name = 'LIBRARY') => plant({
    parts: [{ id: 'prod', on: 'one', osId: 'ibm-i', storage: [{ deviceId: 'one', via: 'internal', usableTB: 6 }] }],
    devices: [{ id: 'one', name: 'SERVER-ONE', siteId: 'mill', productId: 'ibm-power-s1022' }, { id: 'lib', name, siteId: 'mill', category: 'tape-library', ...(productId ? { productId } : {}) }],
    links: [{ id: 'sas', a: 'one', b: 'lib', kind: 'sas', purpose: 'backup' }],
    protections: [{ id: 'b', name: 'BRMS nightly', kind: 'backup-tape', productId: 'ibm-brms', scope: { partitionIds: ['prod'] }, fromDeviceId: 'one', toDeviceId: 'lib' }],
  })
  it('names whose drives answer', () => {
    expect(flow(local(), real, 'w', 'read-miss').summary).toMatch(/has to come from its own drives/)
    const e = plant({ parts: [{ id: 'prod', on: 'one', osId: 'ibm-aix', storage: disk }] })
    Object.assign(e.devices.find((d) => d.id === 'arr')!, { productId: 'ibm-svc' })
    for (const k of ['read-miss', 'user-transaction'] as const) {
      expect(text(flow(e, real, 'w', k)), k).toMatch(/drives behind (it|ARRAY-1)/)
      expect(text(flow(e, real, 'w', k)), k).not.toMatch(/its drives|the drives of ARRAY-1/)
    }
  })
  it('does not turn one tape drive into a library, or lose an array that is not there', () => {
    const one = text(flow(local(), real, 'w', 'backup')), bare1 = flow(local('', 'Tape drive'), real, 'w', 'backup')
    expect(one).not.toMatch(/its drives write|loss of the array|number of tape drives is not recorded/)
    expect(`${text(bare1)} ${bare1.bottleneck}`).not.toMatch(/tape drive in Tape drive|number of tape drives|loads the cartridges/i)
  })
  it('says how often cartridges leave the building when that is recorded', () => {
    const e = local()
    Object.assign(e.protections[0]!, { offline: true })
    expect(step(flow(e, real, 'w', 'backup'), /goes offline/).why).toMatch(/only if it is also kept somewhere else/)
    e.protections[0]!.offsiteEveryMin = 10080
    expect(step(flow(e, real, 'w', 'backup'), /goes offline/).why).toMatch(/leave the building every week/)
  })
  it('says that members of a mainframe cluster also talk to each other', () => {
    const e = plant({ server: 'ibm-z17', parts: [{ id: 'prda', on: 'one', osId: 'ibm-zos', storage: disk }], protections: [{ id: 'px', name: 'Parallel Sysplex', kind: 'cluster-ha', scope: { partitionIds: ['prda'] }, fromDeviceId: 'one' }] })
    expect(flow(e, real, 'w', 'write').caveats.join(' ')).toMatch(/coupling facility/)
    expect(text(flow(e, real, 'w', 'read-hit'))).not.toMatch(/operating system caches files/)
  })
})

describe('item 25: two details of timing', () => {
  it('prints no virtual SCSI figure for NPIV', () => {
    const npiv = step(flow(harbor(), real, 'claims', 'read-hit'), /^VIOS shares/)
    expect(npiv.basis).toBe('typical')
    expect(npiv.us!.max).toBeGreaterThan(npiv.us!.min)
    expect(flow(harbor(), real, 'claims', 'read-hit').caveats.join(' ')).toMatch(/no figure .*NPIV|NPIV .*no figure/i)
    const vscsi = step(flow(harbor((e) => { e.partitions!.at(-1)!.storage![0]!.via = 'vscsi' }), real, 'claims', 'read-hit'), /^VIOS maps/)
    expect(vscsi).toMatchObject({ us: { min: 33, max: 33 }, basis: 'catalog' })
  })
  it('counts only the slower of two copies that are written side by side', () => {
    const f = flow(harbor(), bare, 'claims', 'replicated-write')
    const near = f.hops.filter((h) => h.branch === 'near'), far = f.hops.filter((h) => h.branch === 'far'), rest = f.hops.filter((h) => h.waiting && !h.branch)
    expect(near.length).toBeGreaterThan(0)
    expect(far.length).toBeGreaterThan(near.length)
    for (const k of ['min', 'max'] as const) expect(f.totalUs[k]).toBeCloseTo(sum(rest, k) + Math.max(sum(near, k), sum(far, k)), 6)
    expect(text(f)).toMatch(/at the same time/i)
  })
  it('never makes a mirrored write quicker than the same write without the mirror', () => {
    const kinds = ['active-active', 'sync-mirror', 'host-mirror', 'db-active-active', 'db-replication', 'logical-replication'] as const
    for (const kind of kinds) for (const to of ['fb', 'pb'] as const) {
      const mirrored = flow(harbor((e) => { Object.assign(e.protections![0]!, { kind, toDeviceId: to }) }), bare, 'claims', 'replicated-write').totalUs
      const plain = flow(harbor((e) => { e.protections = [] }), bare, 'claims', 'write').totalUs
      expect(mirrored.min, `${kind} ${to}`).toBeGreaterThanOrEqual(plain.min - 1e-6)
      expect(mirrored.max, `${kind} ${to}`).toBeGreaterThanOrEqual(plain.max - 1e-6)
    }
  })
})
