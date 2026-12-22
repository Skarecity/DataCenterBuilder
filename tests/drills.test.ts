import { describe, expect, it } from 'vitest'
import { drill, type DrillResult, type Fault } from '@/engine/drills'
import { runDrill } from '@/engine/drills-run'
import { baseline } from '@/engine/drills-world'
import type { Environment } from '@/model/environment'
import { northgate } from './fixtures'
import { catalogWith, edit, harbor } from './flows-fixtures'

const cat = catalogWith()
const run = (e: Environment, ...f: Fault[]) => drill(e, cat, f)
const dev = (id: string): Fault => ({ kind: 'device', id })
const of = (r: DrillResult, id: string) => r.workloads.find((w) => w.workloadId === id)!
const everything = (r: DrillResult) => JSON.stringify(r)
const immutable = { id: 'sg', name: 'Safeguarded Copy', kind: 'immutable-snapshot' as const, scope: { partitionIds: ['prod'] }, fromDeviceId: 'fs', everyMin: 60, retentionDays: 30, lastTested: '2026-10-01' }

describe('storage network', () => {
  it('losing one switch costs redundancy, not service', () => {
    const r = run(northgate(), dev('swa'))
    expect(r.workloads.map((w) => w.status)).toEqual(['degraded', 'degraded'])
    expect(of(r, 'jde').lostRedundancy.join(' ')).toMatch(/SAN-A/)
    expect(of(r, 'jde').lostRedundancy.join(' ')).toMatch(/Nightly save to tape/)
    expect(r.headline).toMatch(/stops none of the recorded workloads/)
  })
  it('losing a whole fabric is the same; losing both is down with the data intact', () => {
    expect(run(northgate(), { kind: 'fabric', id: 'A' }).workloads.map((w) => w.status)).toEqual(['degraded', 'degraded'])
    for (const both of [[dev('swa'), dev('swb')], [{ kind: 'fabric', id: 'A' }, { kind: 'fabric', id: 'B' }]] as Fault[][]) {
      const w = of(run(northgate(), ...both), 'jde')
      expect(w.status).toBe('down')
      expect(w.recovery!.rpoMin).toEqual({ min: 0, max: 0 })
      expect(w.recovery!.protectionId).toBeUndefined()
      expect(w.recovery!.rtoMin).toBeNull()
      expect(w.recovery!.needs.length).toBeGreaterThan(0)
    }
  })
  it('one cut cable of two paths is degraded', () => {
    expect(of(run(northgate(), { kind: 'link', id: 'l1' }), 'jde').status).toBe('degraded')
    expect(of(run(northgate(), { kind: 'link', id: 'l1' }, { kind: 'link', id: 'l4' }), 'jde').status).toBe('down')
  })
})

describe('losing the server', () => {
  const r = run(northgate(), dev('p9')), w = of(r, 'jde')
  it('stops JD Edwards and leaves the warehouse alone', () => {
    expect(w.status).toBe('down')
    expect(of(r, 'wmsw').status).toBe('unaffected')
    expect(w.stopped).toEqual(['prod'])
    expect(w.cause).toMatch(/PROD-S924/)
    expect(w.cause).toMatch(/JDEWEB/) // the web tier survives, and that is said
  })
  it('recovers from tape onto the old server, with up to a day lost', () => {
    expect(w.recovery).toMatchObject({ protectionId: 'pt', targetDeviceId: 'p8', rpoMin: { min: 0, max: 1440 }, fits: false, unproven: true })
    expect(w.recovery!.gaps.join(' ')).toMatch(/128 GB.*384 GB/)
    expect(w.recovery!.gaps.join(' ')).toMatch(/tape drive.*Dayton/i)
    expect([w.meetsRpo, w.meetsRto]).toEqual([false, false])
  })
  it('says that the array still holds the data', () => expect(w.repair).toMatch(/V5030 still holds/))
  it('gives every step a range and a basis, adding up to the total', () => {
    const s = w.recovery!.steps
    expect(s.length).toBeGreaterThan(2)
    for (const x of s) { expect(x.minutes.max).toBeGreaterThan(x.minutes.min); expect(['catalog', 'physics', 'typical']).toContain(x.basis) }
    expect(new Set(s.map((x) => x.title)).size).toBe(s.length)
    expect(w.recovery!.rtoMin!.min).toBeCloseTo(s.reduce((n, x) => n + x.minutes.min, 0), 6)
    expect(w.recovery!.rtoMin!.max).toBeCloseTo(s.reduce((n, x) => n + x.minutes.max, 0), 6)
  })
  it('restore time follows size and drive rate', () => {
    const time = (e: Environment, c = cat) => of(drill(e, c, [dev('fs')]), 'jde').recovery!.steps.find((s) => /restore/i.test(s.title))!
    const half = edit((x) => { x.partitions![1]!.storage![0]!.usableTB = 20 })
    expect(time(half).minutes.max).toBeCloseTo(time(northgate()).minutes.max / 2, 6)
    const tall = edit((x) => { x.devices!.find((d) => d.id === 'tape')!.config!.notes = 'LTO-9, full height' })
    expect(time(tall, catalogWith({ 'lto9-native-mbs': 800 })).minutes.max).toBeCloseTo(time(tall, catalogWith({ 'lto9-native-mbs': 400 })).minutes.max / 2, 6)
    expect(time(tall, catalogWith({ 'lto9-native-mbs': 400 })).basis).toBe('catalog')
  })
  it('headline names what stopped, for how long, and what is lost', () => {
    expect(r.headline).toMatch(/PROD-S924/)
    expect(r.headline).toMatch(/JD Edwards/)
    expect(r.headline).toMatch(/hours/)
    expect(r.headline).toMatch(/up to 1 day|up to 24 hours/)
    expect(r.headline).toMatch(/never been tested/)
    expect(r.headline).toMatch(/unless it is repaired first/)
    expect(r.headline).toMatch(/OLD-S814.*too small/)
  })
  it('an unknown data size gives no time, and says what is needed', () => {
    const u = of(run(edit((x) => { delete x.partitions![1]!.storage![0]!.usableTB }), dev('p9')), 'jde').recovery!
    expect(u.rtoMin).toBeNull()
    expect(u.needs.join(' ')).toMatch(/how much data/i)
    expect(u.rpoMin).toEqual({ min: 0, max: 1440 })
  })
  it('a tested recovery is proven and has a narrower range', () => {
    const t = of(run(edit((x) => { x.protections![0]!.lastTested = '2026-06-01' }), dev('p9')), 'jde').recovery!
    expect(t.unproven).toBe(false)
    expect(t.rtoMin!.max).toBeLessThan(w.recovery!.rtoMin!.max)
    expect(of(run(edit((x) => { delete x.protections![0]!.lastTested }), dev('p9')), 'jde').recovery!.unproven).toBe(true)
  })
})

describe('losing the site', () => {
  const r = run(northgate(), { kind: 'site', id: 'hq' })
  it('recovers from tape onto a server that is too small, and warns about where the tapes were', () => {
    const w = of(r, 'jde')
    expect(w.status).toBe('down')
    expect(w.recovery).toMatchObject({ protectionId: 'pt', targetDeviceId: 'p8', fits: false, complete: false, rpoMin: { min: 0, max: 1440 } })
    expect(w.recovery!.assumptions.join(' ')).toMatch(/kept away from Columbus HQ/)
    expect(w.recovery!.gaps.join(' ')).toMatch(/JDEWEB/) // nothing on record brings the web server back
  })
  it('counts the days since cartridges last left the building, not just since the last backup', () => {
    const e = edit((x) => { Object.assign(x.protections![0]!, { offsiteEveryMin: 10080 }) })
    const w = of(run(e, { kind: 'site', id: 'hq' }), 'jde')
    expect(w.recovery!.rpoMin).toEqual({ min: 0, max: 11520 })
    expect(w.recovery!.assumptions.join(' ')).toMatch(/last cartridges that left Columbus HQ/)
    expect(w.recovery!.assumptions.join(' ')).not.toMatch(/kept away from/)
    // the cartridges in the library are still there when only the array is lost
    expect(of(run(e, dev('fs')), 'jde').recovery!.rpoMin).toEqual({ min: 0, max: 1440 })
  })
  it('a workload with no copy has no way back', () => {
    expect(of(r, 'wmsw')).toMatchObject({ status: 'down' })
    expect(of(r, 'wmsw').recovery).toBeUndefined()
    expect(r.headline).toMatch(/Warehouse management/)
  })
  it('a backup held only in the lost building does not survive', () => {
    const e = edit((x) => { Object.assign(x.protections![0]!, { kind: 'backup-disk', offline: false }) })
    const w = of(run(e, { kind: 'site', id: 'hq' }), 'jde')
    expect(w.recovery).toBeUndefined()
    expect(w.ruledOut.find((x) => x.protectionId === 'pt')!.why).toMatch(/lost/)
  })
})

describe('attack and mistakes', () => {
  const attack = (d: number): Fault => ({ kind: 'ransomware', dwellDays: d })
  it('offline tape older than the attacker is the way back, and may lose everything since', () => {
    const w = of(run(northgate(), attack(14)), 'jde')
    expect(w.recovery!.protectionId).toBe('pt')
    expect(w.recovery!.rpoMin).toEqual({ min: 0, max: 15 * 1440 })
  })
  it('ignores online copies that are not locked', () => {
    const e = edit((x) => { x.protections![0]!.offline = false; x.protections!.push({ ...immutable, kind: 'snapshot' }) })
    const w = of(run(e, attack(14)), 'jde')
    expect(w.status).toBe('down')
    expect(w.recovery).toBeUndefined()
    expect(w.ruledOut.map((x) => x.protectionId)).toEqual(expect.arrayContaining(['pt', 'sg']))
  })
  it('an immutable snapshot changes that', () => {
    const e = edit((x) => { x.protections![0]!.offline = false; x.protections!.push(immutable) })
    expect(of(run(e, attack(14)), 'jde').recovery).toMatchObject({ protectionId: 'sg', rpoMin: { min: 0, max: 14 * 1440 + 60 } })
  })
  it('copies kept for less time than the attacker was inside are no use', () => {
    const w = of(run(edit((x) => { x.protections!.push(immutable) }), attack(45)), 'jde')
    expect(w.recovery).toBeUndefined()
    expect(w.ruledOut.map((x) => x.why).join(' ')).toMatch(/30 days/)
  })
  it('says when retention is not recorded instead of assuming it is enough', () => {
    const w = of(run(edit((x) => { delete x.protections![0]!.retentionDays }), attack(14)), 'jde')
    expect(w.recovery!.gaps.join(' ')).toMatch(/how long.*kept/i)
  })
  it('a mirror never helps with ransomware or a mistake', () => {
    for (const kind of ['sync-mirror', 'active-active', 'async-mirror', 'logical-replication', 'db-replication', 'host-mirror', 'db-active-active'] as const) {
      const e = harbor((x) => { x.protections![0]!.kind = kind })
      for (const f of [attack(7), { kind: 'admin-error', partitionId: 'ora' }] as Fault[]) {
        const w = of(run(e, f), 'claims')
        expect([w.status, w.recovery], kind).toEqual(['down', undefined])
        expect(w.ruledOut[0]!.why).toMatch(/cop/)
      }
    }
  })
  it('a mistake goes back to the newest copy, and an ordinary snapshot will do', () => {
    const e = edit((x) => { x.protections!.push({ ...immutable, kind: 'snapshot' }) })
    const r = run(e, { kind: 'admin-error', partitionId: 'prod' })
    expect(of(r, 'jde').recovery).toMatchObject({ protectionId: 'sg', rpoMin: { min: 0, max: 60 } })
    expect(of(r, 'wmsw').status).toBe('unaffected')
    expect(of(run(northgate(), { kind: 'admin-error', partitionId: 'prod' }), 'jde').recovery!.protectionId).toBe('pt')
  })
})

describe('restart, failover and VIOS', () => {
  it('HA software restarts a virtual machine on the other server', () => {
    const w = of(run(northgate(), dev('esx1')), 'jde')
    expect(w).toMatchObject({ status: 'interrupted', recovery: { protectionId: 'pv', targetDeviceId: 'esx2', rpoMin: { min: 0, max: 0 } } })
  })
  it('with both servers gone nothing restarts it, but the array still has the data', () => {
    const w = of(run(northgate(), dev('esx1'), dev('esx2')), 'wmsw')
    expect(w.status).toBe('down')
    expect(w.recovery!.protectionId).toBeUndefined()
    expect(w.recovery!.rtoMin).toBeNull()
    expect(w.repair).toMatch(/UNITY/)
  })
  it('losing the spare server leaves the other workload exposed', () => {
    const w = of(run(northgate(), dev('esx2')), 'jde')
    expect(w.status).toBe('degraded')
    expect(w.lostRedundancy.join(' ')).toMatch(/vSphere HA/)
  })
  it('a single VIOS takes its partitions with it, and restarting it brings them back', () => {
    const w = of(run(northgate(), { kind: 'partition', id: 'vios1' }), 'jde')
    expect(w.status).toBe('down')
    expect(w.cause).toMatch(/VIOS1/)
    expect(w.recovery!.via).toMatch(/restart/i)
    expect(w.recovery!.rpoMin).toEqual({ min: 0, max: 0 })
  })
  it('one of two VIOS is only a loss of redundancy', () => {
    expect(of(run(harbor(), { kind: 'partition', id: 'v1' }), 'claims').status).toBe('degraded')
    expect(of(run(harbor(), { kind: 'partition', id: 'v1' }, { kind: 'partition', id: 'v2' }), 'claims').status).toBe('down')
  })
  it('one of two web servers is a loss of redundancy; the only database is not', () => {
    const e = edit((x) => {
      x.partitions!.push({ id: 'web2', name: 'JDEWEB2', deviceId: 'esx2', kind: 'vm', storage: [{ deviceId: 'unity', via: 'fc', usableTB: 1 }] })
      x.workloads![0]!.members.push({ partitionId: 'web2', tier: 'web' })
    })
    expect(of(run(e, { kind: 'partition', id: 'web2' }), 'jde')).toMatchObject({ status: 'degraded', stopped: [] })
    expect(of(run(e, { kind: 'partition', id: 'prod' }), 'jde').status).toBe('down')
  })
  it('does not pretend to know whether two databases can stand in for each other', () => {
    const e = edit((x) => {
      x.partitions!.push({ ...x.partitions![1]!, id: 'prod2', name: 'PRODI2' })
      x.workloads![0]!.members.push({ partitionId: 'prod2', tier: 'db' })
    })
    const w = of(run(e, { kind: 'partition', id: 'prod2' }), 'jde')
    expect(w.status).toBe('down')
    expect(w.cause).toMatch(/not recorded/)
  })
  it('a management console going down stops nothing', () => {
    const r = run(northgate(), dev('hmc'))
    expect(r.workloads.every((w) => w.status === 'unaffected')).toBe(true)
    expect(r.headline).toMatch(/HMC1/)
  })
})

describe('arrays and second sites', () => {
  it('a snapshot does not survive its own array', () => {
    const w = of(run(edit((x) => { x.protections!.push(immutable) }), dev('fs')), 'jde')
    expect(w.recovery!.protectionId).toBe('pt')
    expect(w.ruledOut.find((x) => x.protectionId === 'sg')!.why).toMatch(/V5030/)
  })
  it('active-active storage turns an array loss into a pause', () => {
    const w = of(run(harbor((x) => { x.protections![0]!.kind = 'active-active' }), dev('fa')), 'claims')
    expect(w).toMatchObject({ status: 'interrupted', recovery: { protectionId: 'mm', rpoMin: { min: 0, max: 0 } } })
    expect(w.recovery!.rtoMin!.max).toBeLessThan(5)
    expect(w.recovery!.assumptions.join(' ')).toMatch(/quorum/)
  })
  it('a synchronous mirror loses nothing but has to be brought into use', () => {
    for (const f of [dev('fa'), { kind: 'site', id: 'east' }] as Fault[]) {
      const w = of(run(harbor(), f), 'claims')
      expect(w).toMatchObject({ status: 'down', recovery: { protectionId: 'mm', targetDeviceId: 'pb', rpoMin: { min: 0, max: 0 }, unproven: false, fits: true } })
      expect(w.recovery!.rtoMin!.min).toBeGreaterThan(20)
    }
  })
  it('an asynchronous mirror over a WAN loses the lag, or an unknown amount when the lag is not recorded', () => {
    const e = (rpoMin?: number) => harbor((x) => { x.protections = [{ ...x.protections![0]!, kind: 'async-mirror', rpoMin }]; x.links!.at(-1)!.kind = 'wan' })
    expect(of(run(e(3), dev('fa')), 'claims')).toMatchObject({ recovery: { targetDeviceId: 'pb', rpoMin: { min: 0, max: 3 } }, meetsRpo: true })
    const w = of(run(e(), dev('fa')), 'claims')
    expect(w.recovery!.rpoMin).toBeNull()
    expect(w.meetsRpo).toBeUndefined()
    expect(w.recovery!.needs.join(' ')).toMatch(/behind/)
  })
  it('losing the second site leaves production running without its copy', () => {
    const w = of(run(harbor(), { kind: 'site', id: 'west' }), 'claims')
    expect(w.status).toBe('degraded')
    expect(w.lostRedundancy.join(' ')).toMatch(/Array mirror/)
  })
  it('no server at the second site means the mirror cannot be used', () => {
    const e = harbor((x) => { x.devices = x.devices!.filter((d) => d.id !== 'pb'); x.partitions = x.partitions!.filter((p) => p.deviceId !== 'pb'); x.links = x.links!.filter((l) => l.a !== 'pb') })
    const w = of(run(e, { kind: 'site', id: 'east' }), 'claims')
    expect(w.recovery).toMatchObject({ protectionId: 'mm', fits: false, rtoMin: null })
    expect(w.recovery!.gaps.join(' ')).toMatch(/server/)
  })
  it('adds up everything that has to fit on the recovery server', () => {
    const e = harbor((x) => {
      x.partitions!.push({ ...x.partitions!.at(-1)!, id: 'ora2', name: 'ORA2', memoryGB: 768 })
      x.workloads!.push({ id: 'bill', name: 'Billing', members: [{ partitionId: 'ora2', tier: 'all' }] })
      x.protections![0]!.scope = { partitionIds: ['ora', 'ora2'] }
    })
    const r = run(e, { kind: 'site', id: 'east' })
    for (const id of ['claims', 'bill']) expect(of(r, id).recovery).toMatchObject({ fits: false })
    expect(of(r, 'bill').recovery!.gaps.join(' ')).toMatch(/together/)
  })
})

describe('power and network', () => {
  it('one feed of two only costs redundancy, except for equipment with a single cord', () => {
    expect(run(northgate(), { kind: 'power-feed', id: 'hq' }).workloads.map((w) => w.status)).toEqual(['degraded', 'degraded'])
    const e = edit((x) => { x.devices![0]!.config!.powerFeeds = 1 })
    for (const id of ['hq', 'hq:A', 'A']) expect(run(e, { kind: 'power-feed', id }).workloads.map((w) => w.status), id).toEqual(['down', 'degraded'])
    expect(run(northgate(), { kind: 'power-feed', id: 'hq:A' }, { kind: 'power-feed', id: 'hq:B' }).workloads.every((w) => w.status === 'down')).toBe(true)
  })
  it('a site with one feed goes dark, and power coming back brings the data back', () => {
    const w = of(run(edit((x) => { x.sites[0]!.powerFeeds = 1 }), { kind: 'power-feed', id: 'hq' }), 'jde')
    expect(w.status).toBe('down')
    expect(w.recovery).toMatchObject({ rpoMin: { min: 0, max: 0 }, rtoMin: null })
  })
  it('the only core switch cuts the tiers apart; the only firewall cuts off outside users', () => {
    const r = run(northgate(), dev('core'))
    expect(r.workloads.map((w) => w.status)).toEqual(['down', 'down'])
    expect(of(r, 'jde').recovery!.rpoMin).toEqual({ min: 0, max: 0 })
    const fw = of(run(northgate(), dev('fw')), 'jde')
    expect(fw).toMatchObject({ status: 'degraded', usersCutOff: 'remote' })
    expect(fw.cause).toMatch(/outside/)
  })
})

describe('odd environments', () => {
  it('no workloads, no links, unlinked devices, cycles, unknown ids and no faults', () => {
    const none = edit((x) => { x.workloads = [] })
    expect(run(none, dev('p9'))).toMatchObject({ workloads: [] })
    expect(run(none, dev('p9')).headline).toMatch(/No workloads are recorded/)
    const bare = edit((x) => { x.links = [] })
    expect(of(run(bare, dev('p9')), 'jde').status).toBe('down')
    expect(run(bare, dev('swa')).workloads.map((w) => w.status)).toEqual(['unaffected', 'unaffected'])
    expect(run(northgate(), dev('p8')).workloads.every((w) => w.status !== 'down')).toBe(true)
    const loop = edit((x) => { x.links!.push({ id: 'i1', a: 'swa', b: 'swb', kind: 'fc', purpose: 'isl' }, { id: 'i2', a: 'swb', b: 'swa', kind: 'fc', purpose: 'isl' }) })
    expect(of(run(loop, dev('swa')), 'jde').status).toBe('degraded')
    expect(run(northgate(), dev('ghost')).workloads.every((w) => w.status === 'unaffected')).toBe(true)
    expect(run(northgate()).headline).toMatch(/nothing has failed/i)
  })
  it('does not change its input, and gives the same answer twice', () => {
    const e = northgate(), before = structuredClone(e)
    expect(run(e, { kind: 'site', id: 'hq' })).toEqual(run(e, { kind: 'site', id: 'hq' }))
    expect(e).toEqual(before)
  })
  it('timeline runs forward from the fault, and no text has holes in it', () => {
    const faults: Fault[] = [dev('p9'), dev('fs'), dev('esx1'), dev('swa'), dev('core'), { kind: 'site', id: 'hq' }, { kind: 'ransomware', dwellDays: 21 }, { kind: 'admin-error', partitionId: 'prod' }, { kind: 'power-feed', id: 'hq' }, { kind: 'partition', id: 'vios1' }]
    for (const f of faults) for (const e of [northgate(), harbor()]) {
      const r = run(e, f), at = r.timeline.map((t) => t.atMin)
      expect(at).toEqual([...at].sort((a, b) => a - b))
      expect(everything(r)).not.toMatch(/undefined|NaN|\[object|null (hours|days|GB)|Infinity/)
      expect(r.headline.match(/\.(\s|$)/g)!.length, r.headline).toBe(1)
      for (const w of r.workloads) if (w.recovery) expect(w.recovery.unproven || !!w.recovery.protectionId || w.recovery.via.length > 5).toBe(true)
    }
  })
})

describe('any environment', () => {
  // Damages the two sample environments at random, always the same way, and checks what must hold whatever comes out.
  const random = (seed: number) => () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 }
  it('never fails, never contradicts itself', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const r = random(seed), pick = <T>(a: T[]): T => a[Math.floor(r() * a.length)]!
      const kinds = ['active-active', 'sync-mirror', 'async-mirror', 'logical-replication', 'db-replication', 'db-active-active', 'host-mirror', 'cluster-ha', 'restart-ha', 'snapshot', 'immutable-snapshot', 'backup-disk', 'backup-vtl', 'backup-tape', 'backup-cloud', 'vault'] as const
      const e = (seed % 2 ? edit : harbor)((x) => {
        x.links = x.links!.filter(() => r() > 0.25)
        x.links!.forEach((l) => { if (r() < 0.2) delete l.fabric; if (r() < 0.2) delete l.speedGb })
        x.devices!.forEach((d) => { if (r() < 0.2) delete d.productId; if (r() < 0.3) delete d.config; if (r() < 0.1) d.config = { ...d.config, powerFeeds: 1 } })
        x.partitions!.forEach((p) => { p.storage?.forEach((s) => { s.via = pick(['npiv', 'vscsi', 'fc', 'iscsi', 'nvme-of', 'nfs', 'ficon', 'sas', 'internal', 'cloud']); if (r() < 0.2) delete s.usableTB }); if (r() < 0.1) p.storage = [] })
        const ids = x.devices!.map((d) => d.id)
        for (let i = 0; i < 3; i++) x.protections!.push({ id: `x${i}`, name: `Extra ${i}`, kind: pick([...kinds]), scope: r() < 0.5 ? {} : { partitionIds: [pick(x.partitions!).id] }, ...(r() < 0.7 ? { fromDeviceId: pick(ids) } : {}), ...(r() < 0.7 ? { toDeviceId: pick(ids) } : {}), ...(r() < 0.3 ? { toSiteId: pick(x.sites).id } : {}), ...(r() < 0.5 ? { everyMin: 60 } : {}), ...(r() < 0.5 ? { retentionDays: 10 } : {}), offline: r() < 0.3, automated: r() < 0.5 })
      })
      const base = baseline(e, cat) // shared by all drills on one environment, as the search for single points of failure does
      const faults: Fault[] = [
        ...e.devices.map((d) => dev(d.id)), ...e.sites.flatMap((s): Fault[] => [{ kind: 'site', id: s.id }, { kind: 'power-feed', id: s.id }]), { kind: 'fabric', id: 'A' }, { kind: 'fabric', id: `${e.sites[0]!.id}:B` },
        { kind: 'ransomware', dwellDays: 8 }, { kind: 'ransomware', dwellDays: 90 }, ...e.partitions.flatMap((p): Fault[] => [{ kind: 'partition', id: p.id }, { kind: 'admin-error', partitionId: p.id }]), ...e.links.map((l): Fault => ({ kind: 'link', id: l.id })),
      ]
      for (const f of [...faults.map((x) => [x]), [pick(faults), pick(faults)], [pick(faults), pick(faults), pick(faults)]]) {
        const res = runDrill(e, cat, f, base), about = `seed ${seed} ${JSON.stringify(f)}`
        expect(JSON.stringify(res), about).not.toMatch(/undefined|NaN|\[object|Infinity|null (hours|days|GB)/)
        for (const w of res.workloads) {
          expect(['unaffected', 'degraded'].includes(w.status), about).toBe(w.stopped.length === 0 && w.usersCutOff !== 'all' && !(w.status === 'down'))
          expect(w.status === 'unaffected' && w.lostRedundancy.length > 0, about).toBe(false)
          const v = w.recovery
          if (!v) continue
          const p = e.protections.find((x) => x.id === v.protectionId)
          if (f.some((x) => x.kind === 'ransomware') && w.status === 'down' && w.stopped.length && p) expect(p.offline || p.immutable || p.kind === 'immutable-snapshot' || p.kind === 'vault', about).toBe(true)
          for (const s of v.steps) expect(s.minutes.max, `${about} ${s.title}`).toBeGreaterThan(s.minutes.min)
          if (v.rtoMin === null) expect(v.needs.length, about).toBeGreaterThan(0)
          if (v.rtoMin) expect(v.rtoMin.max).toBeCloseTo(v.steps.reduce((n, s) => n + s.minutes.max, 0), 3)
          if (v.targetDeviceId && f.some((x) => x.kind === 'device' && x.id === v.targetDeviceId)) expect(v.via, about).toMatch(/Repair|Return/)
        }
      }
    }
  })
})
