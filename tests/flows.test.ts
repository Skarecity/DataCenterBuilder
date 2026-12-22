import { describe, expect, it } from 'vitest'
import { flow, flowsFor, type Flow, type FlowKind } from '@/engine/flows'
import { northgate } from './fixtures'
import { catalogWith, edit, harbor } from './flows-fixtures'

const cat = catalogWith()
const deviceTrail = (f: Flow) => f.hops.map((h) => h.deviceId).filter((x, i, a) => x !== a[i - 1])
const partTrail = (f: Flow) => f.hops.map((h) => h.partitionId).filter((x) => x).filter((x, i, a) => x !== a[i - 1])
const text = (f: Flow) => [f.summary, ...f.hops.flatMap((h) => [h.title, h.what, h.why]), ...f.caveats].join(' ')
const ALL: FlowKind[] = ['read-hit', 'read-miss', 'write', 'replicated-write', 'async-replication', 'snapshot', 'backup', 'restore', 'user-transaction']

describe('which flows are offered', () => {
  it('offers only what the environment can do', () => {
    expect(flowsFor(northgate(), 'jde')).toEqual(['read-hit', 'read-miss', 'write', 'backup', 'restore', 'user-transaction'])
    expect(flowsFor(northgate(), 'wmsw')).toEqual(['read-hit', 'read-miss', 'write', 'user-transaction'])
  })
  it('replaces the plain write when every write is mirrored', () => {
    expect(flowsFor(harbor(), 'claims')).toEqual(['read-hit', 'read-miss', 'replicated-write', 'user-transaction'])
  })
  it('keeps the plain write beside asynchronous replication and offers snapshots', () => {
    const e = harbor((x) => {
      x.protections![0]!.kind = 'async-mirror'
      x.protections!.push({ id: 'sg', name: 'Safeguarded', kind: 'immutable-snapshot', fromDeviceId: 'fa', scope: {}, everyMin: 60 })
    })
    expect(flowsFor(e, 'claims')).toEqual(['read-hit', 'read-miss', 'write', 'async-replication', 'snapshot', 'restore', 'user-transaction'])
  })
  it('returns nothing for an unknown workload, and an explained empty flow rather than an error', () => {
    expect(flowsFor(northgate(), 'nope')).toEqual([])
    const f = flow(northgate(), cat, 'jde', 'replicated-write')
    expect(f.hops).toEqual([])
    expect(f.totalUs).toEqual({ min: 0, max: 0 })
    expect(f.caveats[0]).toMatch(/no synchronous/i)
    expect(flow(northgate(), cat, 'nope', 'write').hops).toEqual([])
  })
})

describe('read', () => {
  it('goes PRODI, VIOS1, a switch, V5030 and back, in order', () => {
    const f = flow(northgate(), cat, 'jde', 'read-miss')
    expect(deviceTrail(f)).toEqual(['p9', 'swa', 'fs', 'swa', 'p9'])
    expect(partTrail(f)).toEqual(['prod', 'vios1', 'prod'])
    expect(f.hops.map((h) => h.linkId).filter(Boolean)).toEqual(['l1', 'l3', 'l3', 'l1'])
    expect(f.hops[0]!.partitionId).toBe('prod')
    expect(f.hops.at(-1)!.partitionId).toBe('prod')
  })
  it('each travelling hop follows a real link between the devices it names', () => {
    for (const e of [northgate(), harbor()]) for (const w of e.workloads) for (const k of flowsFor(e, w.id)) for (const h of flow(e, cat, w.id, k).hops) {
      if (!h.linkId) continue
      const l = e.links.find((x) => x.id === h.linkId)!
      expect([l.a, l.b].sort()).toEqual([h.deviceId, h.toDeviceId].sort())
    }
  })
  it('explains memory first, in the words of the platform', () => {
    expect(text(flow(northgate(), cat, 'jde', 'read-hit'))).toMatch(/single-level store/)
    expect(text(flow(harbor(), cat, 'claims', 'read-hit'))).toMatch(/buffer/)
  })
  it('a cache hit never touches the flash; a miss does', () => {
    expect(flow(northgate(), cat, 'jde', 'read-hit').hops.some((h) => h.component === 'drive')).toBe(false)
    expect(flow(northgate(), cat, 'jde', 'read-miss').hops.some((h) => h.component === 'drive' && h.deviceId === 'fs')).toBe(true)
  })
  it('has no VIOS hop when storage is attached natively', () => {
    const e = edit((x) => { x.partitions![1]!.storage![0]!.via = 'fc' })
    const f = flow(e, cat, 'jde', 'read-miss')
    expect(partTrail(f)).toEqual(['prod'])
    expect(text(f)).not.toMatch(/VIOS/)
  })
  it('virtual SCSI says that the VIOS owns the disk', () => {
    const e = edit((x) => { x.partitions![1]!.storage![0]!.via = 'vscsi' })
    expect(text(flow(e, cat, 'jde', 'read-miss'))).toMatch(/VIOS1 owns the disk/)
    expect(text(flow(northgate(), cat, 'jde', 'read-miss'))).not.toMatch(/owns the disk/)
  })
  it('VMware goes through the datastore and the hypervisor chooses the path', () => {
    const t = text(flow(northgate(), cat, 'wmsw', 'read-miss'))
    expect(t).toMatch(/VMFS/)
    expect(t).not.toMatch(/VIOS/)
  })
  it('internal disk never touches the SAN', () => {
    const e = edit((x) => { x.partitions![1]!.storage = [{ deviceId: 'p9', via: 'internal', usableTB: 4 }] })
    expect(flowsFor(e, 'jde')).not.toContain('read-hit')
    for (const k of ['read-miss', 'write'] as const) expect(deviceTrail(flow(e, cat, 'jde', k))).toEqual(['p9'])
  })
  it('a mainframe uses the channel subsystem and FICON', () => {
    const e = harbor((x) => {
      x.devices![0]!.productId = 'ibm-z16'
      x.partitions = [{ id: 'ora', name: 'SYSA', deviceId: 'pa', kind: 'lpar', osId: 'ibm-zos', storage: [{ deviceId: 'fa', via: 'ficon', usableTB: 20 }] }]
    })
    const t = text(flow(e, cat, 'claims', 'read-miss'))
    expect(t).toMatch(/channel subsystem/)
    expect(t).not.toMatch(/VIOS|multipathing driver/)
  })
  it('uses fabric B when fabric A is not cabled, and says so when no link is recorded', () => {
    const b = edit((x) => { x.links = x.links!.filter((l) => l.id !== 'l1') })
    expect(deviceTrail(flow(b, cat, 'jde', 'read-hit'))).toEqual(['p9', 'swb', 'fs', 'swb', 'p9'])
    const none = edit((x) => { x.links = [] })
    const f = flow(none, cat, 'jde', 'read-hit')
    expect(deviceTrail(f)).toEqual(['p9', 'fs', 'p9'])
    expect(f.hops.every((h) => !h.linkId)).toBe(true)
    expect(f.caveats.join(' ')).toMatch(/No link between PROD-S924 and V5030/)
  })
  it('says when NPIV is recorded without a VIOS', () => {
    const e = edit((x) => { x.partitions = x.partitions!.filter((p) => p.kind !== 'vios') })
    expect(flow(e, cat, 'jde', 'read-hit').caveats.join(' ')).toMatch(/no Virtual I\/O Server is recorded/i)
  })
})

describe('time', () => {
  it('total is the sum of the hops the application waits for, and of two copies written together only the slower', () => {
    for (const e of [northgate(), harbor(), harbor((x) => { x.protections![0]!.kind = 'async-mirror' })]) for (const w of e.workloads) for (const k of flowsFor(e, w.id)) {
      const f = flow(e, cat, w.id, k), sum = (end: 'min' | 'max', branch?: 'near' | 'far') => f.hops.filter((h) => h.waiting && h.branch === branch).reduce((n, h) => n + (h.us?.[end] ?? 0), 0)
      for (const end of ['min', 'max'] as const) expect(f.totalUs[end]).toBeCloseTo(sum(end) + Math.max(sum(end, 'near'), sum(end, 'far')), 6)
      if (k !== 'replicated-write') expect(f.hops.some((h) => h.branch)).toBe(false)
    }
  })
  it('labels a catalog figure as catalog and a textbook figure as a range', () => {
    const f = flow(harbor(), catalogWith({ 'latency-flash-miss-us': 111 }), 'claims', 'read-miss')
    const flash = f.hops.find((h) => h.component === 'drive')!
    expect([flash.us, flash.basis]).toEqual([{ min: 111, max: 111 }, 'catalog'])
    for (const e of [northgate(), harbor()]) for (const w of e.workloads) for (const k of flowsFor(e, w.id)) for (const h of flow(e, cat, w.id, k).hops) {
      if (h.us && h.basis === 'typical') expect(h.us.max, `${k}: ${h.title}`).toBeGreaterThan(h.us.min)
    }
  })
  it('distance costs kilometres times two times the catalog figure', () => {
    const f = flow(harbor(), catalogWith({ 'fibre-latency-us-per-km-oneway': 4.9 }), 'claims', 'replicated-write')
    const light = f.hops.filter((h) => h.basis === 'physics')
    expect(light.map((h) => [h.deviceId, h.toDeviceId])).toEqual([['fa', 'fb'], ['fb', 'fa']])
    expect(light.reduce((n, h) => n + h.us!.min, 0)).toBeCloseTo(40 * 2 * 4.9, 6)
  })
  it('uses the recorded round trip when there is one', () => {
    const f = flow(harbor((x) => { x.links!.at(-1)!.rttMs = 1.2 }), cat, 'claims', 'replicated-write')
    expect(f.hops.filter((h) => h.stated).reduce((n, h) => n + h.us!.min, 0)).toBeCloseTo(1200, 6)
  })
  it('leaves out distance it does not know, and says what is missing', () => {
    const f = flow(harbor((x) => { delete x.links!.at(-1)!.distanceKm; delete x.sites[1]!.distanceKm }), cat, 'claims', 'replicated-write')
    expect(f.hops.some((h) => h.basis === 'physics' && h.us)).toBe(false)
    expect(f.caveats.join(' ')).toMatch(/distance between FLASH-EAST and FLASH-WEST is not recorded/i)
  })
})

describe('write', () => {
  it('acknowledges after both canisters hold the data; flash comes later and nobody waits', () => {
    const f = flow(northgate(), cat, 'jde', 'write')
    const mirror = f.hops.findIndex((h) => /second/i.test(h.what) && h.component === 'controller'), destage = f.hops.findIndex((h) => h.component === 'drive')
    const home = f.hops.findIndex((h, i) => i > mirror && h.partitionId === 'prod')
    expect(mirror).toBeGreaterThan(0)
    expect(home).toBeGreaterThan(mirror)
    expect(destage).toBeGreaterThan(home)
    expect(f.hops[destage]!.waiting).toBe(false)
    expect(f.hops.slice(0, destage).every((h) => h.waiting)).toBe(true)
  })
  it('a synchronous mirror makes the application wait for the second site', () => {
    const f = flow(harbor(), cat, 'claims', 'replicated-write')
    expect(f.hops.filter((h) => h.deviceId === 'fb' && h.component === 'controller').every((h) => h.waiting)).toBe(true)
    const back = f.hops.findIndex((h) => h.deviceId === 'fb' && h.toDeviceId === 'fa')
    expect(f.hops.findIndex((h, i) => i > back && h.partitionId === 'ora')).toBeGreaterThan(back)
  })
  it('an asynchronous mirror does not', () => {
    const f = flow(harbor((x) => { x.protections![0]!.kind = 'async-mirror' }), cat, 'claims', 'async-replication')
    const remote = f.hops.filter((h) => h.deviceId === 'fb' || h.toDeviceId === 'fb')
    expect(remote.length).toBeGreaterThan(0)
    expect(remote.every((h) => !h.waiting)).toBe(true)
    expect(f.totalUs).toEqual(flow(harbor((x) => { x.protections![0]!.kind = 'async-mirror' }), cat, 'claims', 'write').totalUs)
  })
  it('logical replication travels server to server over the network, not array to array', () => {
    const e = harbor((x) => {
      x.protections = [{ id: 'mx', name: 'Journal replication', kind: 'logical-replication', scope: { partitionIds: ['ora'] }, fromDeviceId: 'pa', toDeviceId: 'pb', rpoMin: 1 }]
      x.links!.push({ id: 'hosts', a: 'pa', b: 'pb', kind: 'wan', purpose: 'wan', distanceKm: 40, speedGb: 1 })
    })
    const f = flow(e, cat, 'claims', 'async-replication')
    expect(f.hops.some((h) => h.linkId === 'hosts' && !h.waiting)).toBe(true)
    expect(f.hops.some((h) => h.linkId === 'wan')).toBe(false)
  })
})

describe('copies', () => {
  it('a snapshot moves no data and names the array', () => {
    const e = harbor((x) => { x.protections = [{ id: 'sn', name: 'Hourly snapshot', kind: 'snapshot', scope: {}, fromDeviceId: 'fa', everyMin: 60 }] })
    const f = flow(e, cat, 'claims', 'snapshot')
    expect(f.hops.every((h) => h.deviceId === 'fa' && !h.linkId)).toBe(true)
    expect(f.totalUs).toEqual({ min: 0, max: 0 })
    expect(text(f)).toMatch(/no data (moves|is copied)/i)
  })
  it('a tape backup is held to the slowest stage, computed from size and rates', () => {
    const f = flow(northgate(), catalogWith({ 'lto9-native-mbs': 400 }), 'jde', 'backup')
    expect(f.hops.map((h) => h.linkId).filter(Boolean)).toEqual(['l3', 'l1', 'l1', 'l5'])
    expect(f.bottleneck).toMatch(/tape drives/i)
    // 40 TB on two drives at 400 MB/s is 13.9 hours; the range must contain it.
    expect(f.durationMin!.min).toBeLessThan(833)
    expect(f.durationMin!.max).toBeGreaterThan(833)
    expect(f.hops.every((h) => !h.waiting)).toBe(true)
  })
  it('a slow link becomes the bottleneck', () => {
    const e = edit((x) => { Object.assign(x.links!.find((l) => l.id === 'l5')!, { speedGb: 2, count: 1 }) })
    expect(flow(e, cat, 'jde', 'backup').bottleneck).toMatch(/SAN-A/)
  })
  it('a restore runs the other way and the application waits', () => {
    const f = flow(northgate(), cat, 'jde', 'restore')
    expect(f.hops.map((h) => h.linkId).filter(Boolean)).toEqual(['l5', 'l1', 'l1', 'l3'])
    expect(f.totalUs.max).toBeCloseTo(f.durationMin!.max * 60e6, -3)
  })
  it('gives no duration when the data size is unknown, and asks', () => {
    const f = flow(edit((x) => { delete x.partitions![1]!.storage![0]!.usableTB }), cat, 'jde', 'backup')
    expect(f.durationMin).toBeNull()
    expect(f.caveats.join(' ')).toMatch(/how much data/i)
  })
})

describe('user transaction', () => {
  it('enters at the firewall, visits each tier, reads storage and returns', () => {
    const f = flow(northgate(), cat, 'jde', 'user-transaction')
    expect(deviceTrail(f)).toEqual(['fw', 'core', 'esx1', 'core', 'p9', 'fs', 'p9', 'core', 'esx1', 'core', 'fw'])
    expect(partTrail(f)).toEqual(['web', 'prod', 'web'])
  })
  it('two tiers on one server talk inside it', () => {
    const e = edit((x) => { x.partitions!.find((p) => p.id === 'web')!.deviceId = 'p9' })
    const f = flow(e, cat, 'jde', 'user-transaction')
    expect(text(f)).toMatch(/never leaves PROD-S924/)
  })
  it('works for one site with no links', () => {
    const f = flow(edit((x) => { x.links = []; x.sites = [x.sites[0]!]; x.devices = x.devices!.filter((d) => d.siteId === 'hq') }), cat, 'jde', 'user-transaction')
    expect(f.hops.length).toBeGreaterThan(3)
    expect(f.caveats.length).toBeGreaterThan(0)
  })
})

describe('writing', () => {
  it('keeps titles under six words and names devices in the text', () => {
    const envs = [northgate(), harbor(), harbor((x) => { x.protections = [{ id: 'l', name: 'Log shipping', kind: 'db-replication', scope: {}, fromDeviceId: 'pa', toDeviceId: 'pb' }, { id: 's', name: 'Snaps', kind: 'immutable-snapshot', scope: {}, fromDeviceId: 'fa' }] })]
    for (const e of envs) for (const w of e.workloads) for (const k of ALL) {
      const f = flow(e, cat, w.id, k)
      for (const h of f.hops) {
        expect(h.title.split(/\s+/).length, h.title).toBeLessThan(6)
        expect(h.what.length).toBeGreaterThan(20)
        expect(h.why.length).toBeGreaterThan(20)
        expect(`${h.what} ${h.why}`).not.toMatch(/undefined|null|NaN|\[object/)
      }
    }
  })
  it('gives the same answer twice', () => {
    for (const k of ALL) expect(flow(northgate(), cat, 'jde', k)).toEqual(flow(northgate(), cat, 'jde', k))
  })
})

describe('any storage attachment', () => {
  it('every way of attaching storage, with every protection, gives a complete and consistent flow', () => {
    const vias = ['npiv', 'vscsi', 'fc', 'iscsi', 'nvme-of', 'nfs', 'smb', 'ficon', 'sas', 'internal', 'cloud'] as const
    const kinds = ['active-active', 'sync-mirror', 'async-mirror', 'logical-replication', 'db-replication', 'db-active-active', 'host-mirror', 'snapshot', 'immutable-snapshot', 'backup-disk', 'backup-vtl', 'backup-tape', 'backup-cloud', 'vault'] as const
    const hosts = ['lpar', 'vm', 'container-node', 'bare-metal', 'cloud-instance'] as const
    for (const via of vias) for (const kind of kinds) for (const host of hosts) for (const cabled of [true, false]) for (const toDeviceId of ['fb', 'pb', undefined]) {
      const e = harbor((x) => {
        Object.assign(x.partitions!.at(-1)!, { kind: host, storage: [{ deviceId: via === 'internal' ? 'pa' : 'fa', via, usableTB: 5 }] })
        x.protections = [{ id: 'p', name: 'Copy', kind, scope: { partitionIds: ['ora'] }, fromDeviceId: 'fa', toDeviceId, everyMin: 60 }]
        if (!cabled) x.links = []
      })
      for (const k of flowsFor(e, 'claims')) {
        const f = flow(e, cat, 'claims', k), about = `${via} ${kind} ${host} ${cabled} ${toDeviceId} ${k}`
        expect(f.hops.length, about).toBeGreaterThan(1)
        expect(JSON.stringify(f), about).not.toMatch(/undefined|NaN|\[object|Infinity/)
        expect(f.caveats.every((c) => c.length > 10), about).toBe(true)
        for (const h of f.hops) {
          expect(h.title.split(/\s+/).length, `${about}: ${h.title}`).toBeLessThan(6)
          expect(e.devices.some((d) => d.id === h.deviceId), about).toBe(true)
        }
        if (/^(read|write)/.test(k) && via !== 'npiv' && via !== 'vscsi') expect(JSON.stringify(f.hops), about).not.toMatch(/VIOS|Virtual I\/O/)
        if (via === 'internal' && /^(read|write)/.test(k)) expect(new Set(f.hops.map((h) => h.deviceId)), about).toEqual(new Set(['pa']))
      }
    }
  }, 30_000) // 4,620 combinations
})
