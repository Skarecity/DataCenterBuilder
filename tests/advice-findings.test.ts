import { describe, expect, it } from 'vitest'
import type { Catalog } from '@/catalog/load'
import { findings, type Finding } from '@/engine/advice'
import { ruleOf } from '@/engine/findings'
import { Environment } from '@/model/environment'
import { adviceCatalog, TODAY } from './advice-catalog'
import { after, config, drop, plus, set } from './advice-checks'
import { northgate } from './fixtures'
import { bank, brook, harbour, meridian, messy } from './fixtures-advice'

const catalog = adviceCatalog()
const run = (e: Environment, c: Catalog = catalog, today = TODAY) => findings(e, c, today)
const about = (fs: Finding[], id: string) => fs.find((f) => f.id === id || f.ruleId === id)
const strong = (fs: Finding[]) => fs.filter((f) => f.severity !== 'strength')

describe('Northgate, the client every architect has met', () => {
  const found = run(northgate())

  it('raises what an architect would raise, in that order', () => {
    const at = (s: string) => strong(found).filter((f) => f.severity === s).map((f) => f.id)
    expect([at('critical'), at('high')]).toEqual([[], ['site-loss:hq', 'targets-missed', 'no-backup', 'hw-support:storage']])
    expect(at('medium').slice(0, 4)).toEqual(['no-locked-copy:cannot', 'backups-at-home', 'recovery-server:dr:power', 'untested-recovery'])
  })
  it('names their equipment and their business', () => {
    expect(about(found, 'site-loss')!.title).toBe('If Columbus HQ is lost, JD Edwards and Warehouse management have no current copy at Dayton warehouse')
    expect(about(found, 'single-vios')!.title).toBe('PROD-S924 has one Virtual I/O Server, so updating it stops PRODI and DEVI')
    for (const f of strong(found)) expect(f.evidence.length, f.id).toBeGreaterThan(0)
  })
  it('puts one entry where several systems share one cause', () => {
    const level = found.filter((f) => f.id.startsWith('os-support:ibm-i'))
    expect(level).toHaveLength(1)
    expect(level[0]!.evidence.map((e) => e.id).sort()).toEqual(['dev', 'prod'])
  })
  it('says what is good', () => {
    expect(found.filter((f) => f.severity === 'strength').map((f) => f.id)).toEqual(['offline-copy', 'restart', 'dual-fabric'])
  })
  it('asks about what the client did not mention, and never accuses', () => {
    for (const id of ['no-backup', 'backups-at-home', 'mfa-unknown', 'detection-unknown', 'monitoring-unknown', 'automation-unknown', 'no-targets']) {
      const f = about(found, id)!
      expect(f.confidence, id).toBe('ask')
      expect(f.question, id).toMatch(/\?$/)
      expect(f.title, id).toMatch(/^(We|Nobody)/)
    }
  })
})

describe('every finding, on every client', () => {
  it.each(Object.entries({ northgate, harbour, meridian, bank, brook, messy }))('%s: sorted, complete, and pointing at things that exist', (_, make) => {
    const env = make(), found = run(env), rank = ['critical', 'high', 'medium', 'low', 'strength'], order = found.map((f) => rank.indexOf(f.severity))
    expect(order).toEqual([...order].sort((a, b) => a - b))
    expect(new Set(found.map((f) => f.id)).size).toBe(found.length)
    const lists = { site: env.sites, rack: env.racks, device: env.devices, partition: env.partitions, workload: env.workloads, link: env.links, protection: env.protections }
    for (const f of found) {
      expect(f.ruleId).toBe(ruleOf(f.id))
      if (f.confidence === 'ask') expect(f.question, f.id).toMatch(/\?$/)
      for (const e of f.evidence) expect((lists[e.kind] as { id: string }[]).some((x) => x.id === e.id), `${f.id} points at ${e.kind} ${e.id}`).toBe(true)
      expect(f.consequence, f.id).toMatch(/[.?]$/)
      expect(f.title, f.id).not.toMatch(/\.$/)
    }
    expect(run(env)).toEqual(found) // the same question gets the same answer
  })
  it('does not scare a well-run client', () => {
    const found = run(meridian())
    expect(found.filter((f) => f.severity === 'critical' || f.severity === 'high')).toEqual([])
    expect(found.filter((f) => f.severity === 'strength').length).toBeGreaterThan(5)
  })
  it('has something sensible to say about an almost empty paste', () => {
    const e = Environment.parse({ schema: 1, name: 'x', sites: [{ id: 's', name: 'Main', role: 'production' }] })
    expect(run(e).filter((f) => f.severity === 'critical' || f.severity === 'high')).toEqual([])
    expect(() => run(messy(), adviceCatalog(() => []))).not.toThrow() // and works before any research is there
  })
})

/** Each rule: a client it applies to, and the smallest change that settles it. */
const RULES: [rule: string, fires: Environment, silent: Environment][] = [
  ['site-loss', northgate(), harbour()],
  ['targets-missed', northgate(), after(northgate, set('workloads', 'jde', { rpoTargetMin: undefined, rtoTargetMin: undefined }))],
  ['no-backup', northgate(), after(northgate, set('protections', 'pt', { scope: { partitionIds: ['prod', 'dev', 'web', 'wms'] } }))],
  ['no-backup', after(brook, drop('protections', 'vee'), plus('protections', { id: 'snap', name: 'Hourly snapshots', kind: 'snapshot', scope: { deviceIds: ['pure'] }, fromDeviceId: 'pure', everyMin: 60 })), brook()],
  ['untested-recovery', northgate(), after(northgate, set('protections', 'pt', { lastTested: '2026-05-01' }))],
  ['stale-test', harbour(), after(harbour, set('protections', 'mm', { lastTested: '2026-05-01' }))],
  ['test-unknown', brook(), after(brook, set('protections', 'vee', { lastTested: '2026-05-01' }))],
  ['backups-at-home', brook(), after(brook, plus('sites', { id: 'z', name: 'Branch', role: 'backup' }), set('protections', 'vee', { toSiteId: 'z', toDeviceId: undefined }))],
  ['recovery-server', northgate(), after(northgate, drop('devices', 'p8'))],
  ['manual-failover', harbour(), after(harbour, set('protections', 'mm', { automated: true }))],
  ['no-targets', brook(), after(brook, set('workloads', 'pm', { rtoTargetMin: 60 }), set('workloads', 'fs', { rtoTargetMin: 600 }))],
  ['no-locked-copy:cannot', northgate(), after(northgate, set('devices', 'fs', { productId: 'ibm-flashsystem-5600' }), set('devices', 'unity', { productId: 'dell-powerstore' }))],
  ['no-locked-copy:can', harbour(), after(harbour, plus('protections', { id: 'im', name: 'Locked', kind: 'immutable-snapshot', scope: { deviceIds: ['fa'] }, fromDeviceId: 'fa', everyMin: 360, retentionDays: 30, immutable: true }))],
  ['no-locked-copy:unknown', messy(), northgate()],
  ['short-retention', after(meridian, set('protections', 'sgc', { retentionDays: 7 }), set('protections', 'bck', { retentionDays: 14 })), meridian()],
  ['mfa-unknown', northgate(), after(northgate, plus('software', { id: 'duo', label: 'Duo for administrators', on: { kind: 'environment' } }))],
  ['clean-room', after(meridian, drop('software', 'cln')), meridian()],
  ['not-encrypted', after(northgate, config('fs', { encrypted: false })), northgate()],
  ['detection-unknown', northgate(), meridian()],
  ['single-server', northgate(), meridian()],
  ['no-restart', after(northgate, drop('protections', 'pv')), northgate()],
  ['single-vios', northgate(), after(northgate, plus('partitions', { id: 'v2', name: 'VIOS2', deviceId: 'p9', kind: 'vios', osId: 'ibm-vios', osVersion: '3.1.4', purpose: 'infrastructure' }))],
  ['single-fabric', after(northgate, drop('links', 'l2', 'l4', 'l7', 'l9', 'l11')), northgate()],
  ['single-network', northgate(), meridian()],
  ['single-array', northgate(), harbour()],
  ['headroom', brook(), after(brook, config('e1', { memoryGB: 1024 }), config('e2', { memoryGB: 1024 }))],
  ['single-feed', brook(), after(brook, set('sites', 'o', { powerFeeds: 2 }))],
  ['no-ups', after(brook, set('sites', 'o', { ups: false })), brook()],
  ['no-generator', brook(), after(brook, set('sites', 'o', { generator: true }))],
  ['single-cord', after(meridian, config('h1', { powerFeeds: 1 })), meridian()],
  ['single-console', northgate(), after(northgate, plus('devices', { id: 'hmc2', name: 'HMC2', siteId: 'hq', productId: 'ibm-hmc-7063-cr2' }))],
  ['storage-full', northgate(), after(northgate, config('fs', { usedTB: 30 }))],
  ['sync-distance', after(harbour, set('sites', 'second', { distanceKm: 900 }), set('links', 'mir', { distanceKm: 900 })), harbour()],
  ['open-line', bank(), after(bank, set('links', 'gm', { encrypted: true }))],
  ['monitoring-unknown', northgate(), meridian()],
  ['automation-unknown', northgate(), meridian()],
  ['unrecognised', messy(), northgate()],
  ['no-cabling', messy(), northgate()],
  ['old-generation', northgate(), after(northgate, set('devices', 'p9', { productId: 'ibm-power-s1122', config: { coresInstalled: 8 } }))],
  ['app-support', messy(), northgate()],
  ['first-test', after(northgate, plus('protections', { id: 'n', name: 'New copy', kind: 'async-mirror', scope: { partitionIds: ['prod'] }, fromDeviceId: 'fs', toSiteId: 'dr', rpoMin: 5, assumed: [{ field: 'proposed', value: 'x', why: 'y' }] })), northgate()],
  ['recovery-order', after(meridian, plus('partitions', { id: 'big', name: 'REPORTS', deviceId: 'h1', kind: 'lpar', osId: 'suse-sles', osVersion: '15 SP7', cores: 2, memoryGB: 64, storage: [{ deviceId: 'a1', via: 'npiv', usableTB: 1 }] }), plus('workloads', { id: 'rep', name: 'Reports', criticality: 'support', members: [{ partitionId: 'big' }] }), set('protections', 'pbr', { scope: { partitionIds: ['as1', 'as2', 'w1', 'w2', 'w3', 'big'] } })), meridian()],
  ['server-full', after(northgate, config('p9', { memoryGB: 450 })), northgate()],
  ['speed-mismatch', after(northgate, set('links', 'l2', { speedGb: 4 })), northgate()],
  ['single-carrier', after(harbour, drop('links', 'wan'), set('links', 'mir', { count: 1 })), harbour()],
  ['rack-limits', after(brook, plus('racks', { id: 'r', siteId: 'o', name: 'Rack 1' }), plus('devices', ...Array.from({ length: 14 }, (_, i) => ({ id: `x${i}`, name: `NODE${i + 1}`, siteId: 'o', rackId: 'r', productId: 'dell-poweredge-r760' })))), brook()],
  ['beside-cluster', after(meridian, plus('partitions', { id: 'was', name: 'wasapp01', deviceId: 'h2', kind: 'lpar', osId: 'red-hat-enterprise-linux', osVersion: '9' }), plus('workloads', { id: 'intra', name: 'Intranet', productId: 'websphere-application-server', criticality: 'support', members: [{ partitionId: 'was', tier: 'app' }] })), meridian()],
  ['sw-support', northgate(), meridian()],
  ['hw-support:power:recovery', northgate(), after(northgate, drop('devices', 'p8'))],
  ['on-extension', after(northgate, plus('software', { id: 'x', label: 'Extended support contract', on: { kind: 'device', id: 'fs' } })), northgate()],
  ['level-on-hardware', after(northgate, plus('partitions', { id: 'x', name: 'DRTEST', deviceId: 'p8', kind: 'lpar', osId: 'ibm-i', osVersion: '7.5' })), northgate()],
]
describe('each rule speaks when it should and is quiet when it should not', () => {
  it.each(RULES)('%s', (id, fires, silent) => {
    expect(about(run(fires), id)?.severity, 'should be raised').toBeDefined()
    expect(about(run(silent), id)?.title, 'should not be raised').toBeUndefined()
  })
})

describe('silence and certainty', () => {
  it('asks about a second building when none was mentioned, and is sure when the paste shows what is there', () => {
    expect(about(run(messy()), 'site-loss')).toMatchObject({ confidence: 'ask', severity: 'high' })
    expect(about(run(northgate()), 'site-loss')).toMatchObject({ confidence: 'likely', severity: 'high' })
    expect(about(run(brook()), 'site-loss')).toMatchObject({ confidence: 'likely', severity: 'critical' }) // every known copy is in the same room
  })
  it('does not count snapshots inside the same array as a backup, and says why', () => {
    const f = about(run(RULES.find((r) => r[0] === 'no-backup' && r[1].name.startsWith('Brook'))![1]), 'no-backup')!
    expect(f.consequence).toMatch(/snapshot|same array/i)
  })
  it('gives the real reason when a copy arrives in time and the server is too small', () => {
    expect(about(run(harbour()), 'targets-missed')!.consequence).toMatch(/PWR-B, which is too small/)
    expect(about(run(harbour()), 'targets-missed')!.consequence).toMatch(/lose no finished work at all/)
  })
  it('does not praise a restart that cannot restart everything', () => {
    expect(about(run(brook()), 'restart')).toBeUndefined()
  })
  it('credits a mirror that loses nothing', () => {
    expect(about(run(bank()), 'second-site')!.consequence).toMatch(/lose no finished work/)
    expect(about(run(meridian()), 'second-site')!.consequence).toMatch(/about 5 minutes of work/)
  })
})

describe('more than one application on the day', () => {
  it('does not blame the important application for a small one that lands on the same server', () => {
    const found = run(RULES.find((r) => r[0] === 'recovery-order')![1])
    expect(about(found, 'targets-missed')).toBeUndefined()
    expect(about(found, 'recovery-order:h3')!.question).toMatch(/^HANA-3 can carry SAP S\/4HANA/)
  })
  it('sees an edit even when the same object is asked about again', () => {
    const e = northgate(), had = run(e).length
    e.protections = []
    expect(run(e).length).not.toBe(had)
  })
})

describe('support dates against today', () => {
  const box = after(meridian, set('devices', 'a1', { productId: 'dated' })), dated = (eos: string) => adviceCatalog((l) => [...l, { ...l.find((p) => p.id === 'ibm-flashsystem-7600')!, id: 'dated', name: 'Dated Array', status: 'withdrawn', lifecycle: { endOfSupport: eos, src: ['s1'], confidence: 'verified' } }])
  const at = (eos: string) => run(box, dated(eos)).find((f) => f.id === 'hw-support:storage')
  it('separates ended, within six months, later, and far away', () => {
    expect(at('2026-12-21')).toMatchObject({ severity: 'high', title: 'FS-1 has been out of support since December 21, 2026' })
    expect(at('2027-02-01')).toMatchObject({ severity: 'medium', title: 'FS-1 loses support on February 1, 2027' })
    expect(at('2027-12-01')).toMatchObject({ severity: 'low' })
    expect(at('2028-11-30')).toMatchObject({ severity: 'low' })
    expect(at('2029-01-31')).toBeUndefined()
  })
  it('follows the date it is given, not the clock', () => {
    const e = harbour(), sev = (today: string) => run(e, catalog, today).find((f) => f.id === 'os-support:ibm-aix:7.2 TL5')?.severity
    expect([sev('2025-01-01'), sev('2026-01-01'), sev('2026-12-22'), sev('2027-08-01')]).toEqual([undefined, 'low', 'low', 'high'])
  })
  it('gives the machine type the last word, because two servers can share a sales name', () => {
    expect(run(northgate()).some((f) => f.id === 'hw-support:power')).toBe(false) // a 9009-42G
    expect(run(after(northgate, config('p9', { machineType: '9009-42A' }))).some((f) => f.id === 'hw-support:power')).toBe(true)
  })
  it('asks for the technology level when only the version was given', () => {
    const f = run(after(harbour, set('partitions', 'ora', { osVersion: '7.2' }))).find((x) => x.id.startsWith('os-support:ibm-aix:7.2'))!
    expect(f).toMatchObject({ confidence: 'likely' })
    expect(f.question).toMatch(/technology level/)
  })
  it('reads the same level in every way people write it', () => {
    for (const osVersion of ['7.2 TL5', '7200-05', '7200-05-06', '7.2 TL5 SP6']) expect(run(after(harbour, set('partitions', 'ora', { osVersion }))).find((x) => x.id === 'os-support:ibm-aix:7.2 TL5')?.confidence, osVersion).toBe('certain')
  })
})
