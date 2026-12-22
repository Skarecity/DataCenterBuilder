import { describe, expect, it } from 'vitest'
import { compare, findings, options, type Option } from '@/engine/advice'
import type { Environment } from '@/model/environment'
import { after, config, drop, keepsItsWord, plus, set } from './advice-checks'
import { adviceCatalog, TODAY } from './advice-catalog'
import { northgate } from './fixtures'
import { bank, brook, harbour, meridian, messy } from './fixtures-advice'

const catalog = adviceCatalog()
const offer = (env: Environment, id: string) => { const all = options(env, catalog, TODAY), o = all.find((x) => x.id === id || x.id.startsWith(`${id}:`)); if (!o) throw new Error(`${id} is not on offer, only ${all.map((x) => x.id).join(', ')}`); return o }
const on = (o: Option) => [o.pitch, ...o.gains, ...o.tradeoffs, ...o.alternatives, ...o.prerequisites.map((p) => p.text)].join('\n')

/** Less common situations, each with the option that is meant for it. */
const VARIANTS: [what: string, env: Environment, option: string][] = [
  ['locked copies and nowhere to open them', after(meridian, drop('software', 'cln')), 'clean-room'],
  ['locked copies that are gone after two weeks', after(meridian, set('protections', 'sgc', { retentionDays: 7 }), set('protections', 'bck', { retentionDays: 14 })), 'extend-retention'],
  ['an array without encryption', after(northgate, config('fs', { encrypted: false })), 'encrypt-storage'],
  ['one storage switch', after(northgate, drop('devices', 'swb'), drop('links', 'l2', 'l4', 'l7', 'l9', 'l11')), 'second-fabric'],
  ['two servers and nothing that restarts', after(northgate, drop('protections', 'pv')), 'restart-ha'],
  ['two Power servers and nothing that restarts', after(harbour, plus('devices', { id: 'pc', name: 'PWR-C', siteId: 'main', productId: 'ibm-power-s1122', config: { coresInstalled: 24, coresActive: 24, memoryGB: 1024 } }), plus('links', { id: 'c1', a: 'pc', b: 'sw0A', kind: 'fc', purpose: 'san', fabric: 'A', speedGb: 32 }, { id: 'c2', a: 'pc', b: 'sw0B', kind: 'fc', purpose: 'san', fabric: 'B', speedGb: 32 })), 'restart-ha'],
  ['a current array that is nearly full', after(meridian, config('a1', { usedTB: 280 })), 'add-capacity'],
  ['one fast and one slow storage path', after(northgate, set('links', 'l2', { speedGb: 4 })), 'match-speeds'],
  ['two sites joined by one line', after(harbour, drop('links', 'wan'), set('links', 'mir', { count: 1 })), 'second-line'],
  ['no batteries', after(brook, set('sites', 'o', { ups: false })), 'ups'],
  ['a server with one cord', after(meridian, config('h1', { powerFeeds: 1 })), 'dual-cord'],
  ['a rack that draws too much', after(brook, plus('racks', { id: 'r', siteId: 'o', name: 'Rack 1' }), plus('devices', ...Array.from({ length: 14 }, (_, i) => ({ id: `x${i}`, name: `NODE${i + 1}`, siteId: 'o', rackId: 'r', productId: 'dell-poweredge-r760' })))), 'spread-racks'],
  ['a mirror over 900 km', after(harbour, set('workloads', 'claims', { rpoTargetMin: 10 }), set('sites', 'second', { distanceKm: 900 }), set('links', 'mir', { distanceKm: 900 }), set('links', 'wan', { distanceKm: 900 })), 'run-behind'],
  ['Oracle with nothing at the second site', after(harbour, drop('protections', 'mm')), 'database-replication'],
  ['two sites close enough to share data', after(harbour, drop('protections', 'mm')), 'active-active-storage'],
  ['an application beside the cluster', after(meridian, plus('partitions', { id: 'was', name: 'wasapp01', deviceId: 'h2', kind: 'lpar', osId: 'red-hat-enterprise-linux', osVersion: '9', cores: 2, memoryGB: 64, storage: [{ deviceId: 'a1', via: 'npiv', usableTB: 1 }] }), plus('workloads', { id: 'intra', name: 'Intranet', productId: 'websphere-application-server', criticality: 'support', members: [{ partitionId: 'was', tier: 'app' }] })), 'containers'],
  ['a mainframe without a sysplex', after(bank, drop('protections', 'plex')), 'activate-cores'],
  ['a mirror and no tape', after(harbour, drop('protections', 'bk')), 'backup-platform'],
  ['a cloud site already in use', after(messy, plus('sites', { id: 'cl', name: 'IBM Cloud', role: 'cloud', kind: 'cloud' })), 'powervs-recovery'],
]

describe('the option that is meant for each situation', () => {
  it.each(VARIANTS)('%s', (_, env, id) => { expect(offer(env, id).closes.length).toBeGreaterThan(0) })
})
for (const [what, env] of VARIANTS) keepsItsWord(what, env, catalog)

describe('what an architect would check in a proposal', () => {
  it('refuses live storage at both sites when they are too far apart, and says why', () => {
    const near = after(harbour, drop('protections', 'mm')), far = after(() => structuredClone(near), set('sites', 'second', { distanceKm: 900 }), drop('links', 'mir', 'wan'))
    expect(offer(near, 'active-active-storage').title).toMatch(/Mill Road/)
    const o = offer(far, 'active-active-storage')
    expect(o.title).toMatch(/another room/) // still possible inside one building
    expect(on(o)).toMatch(/not possible here: Mill Road is 900 km away, a round trip of at least 9 ms, and the limit is 1 ms/)
    const mirror = o.apply(far).protections.find((p) => p.kind === 'active-active')!
    expect(far.devices.find((d) => d.id === mirror.fromDeviceId)!.siteId).toBe(o.apply(far).devices.find((d) => d.id === mirror.toDeviceId)!.siteId)
  })
  it('asks for consent before zero loss becomes five minutes', () => {
    const o = offer(after(harbour, set('sites', 'second', { distanceKm: 900 }), set('links', 'mir', { distanceKm: 900 })), 'run-behind')
    expect(o.prerequisites[0]).toMatchObject({ met: false })
  })
  it('sizes the recovery server from what runs today, and puts it in the right place', () => {
    const e = offer(northgate(), 'replicate-async').apply(northgate()), prod = northgate().partitions.find((p) => p.id === 'prod')!
    const servers = e.devices.filter((d) => d.siteId === 'dr' && /^ibm-power/.test(d.productId ?? ''))
    expect(servers.some((d) => d.productId === 'ibm-power-s1122' && d.config.memoryGB! >= prod.memoryGB! && d.config.coresActive! >= prod.cores!)).toBe(true)
    const mirror = e.protections.find((p) => p.kind === 'async-mirror' && p.toSiteId === 'dr')!
    expect(e.devices.find((d) => d.id === mirror.toDeviceId)!.siteId).toBe('dr')
    expect(e.links.some((l) => [l.a, l.b].map((x) => e.devices.find((d) => d.id === x)!.siteId).sort().join() === 'dr,hq')).toBe(true)
  })
  it('cables a second server to both fabrics', () => {
    const e = offer(northgate(), 'second-server').apply(northgate()), id = e.devices.find((d) => !northgate().devices.some((x) => x.id === d.id) && d.siteId === 'hq')!.id
    expect(e.links.filter((l) => (l.a === id || l.b === id) && l.kind === 'fc').map((l) => l.fabric).sort()).toEqual(['A', 'B'])
  })
  it('gives the recovery site a partition of its own when software does the copying', () => {
    const e = offer(northgate(), 'logical-replication').apply(northgate()), host = e.protections.find((p) => p.kind === 'logical-replication')!.toDeviceId
    expect(e.partitions.some((p) => p.deviceId === host && p.osId === 'ibm-i' && p.purpose === 'dr')).toBe(true)
  })
  it('raises the level first when the new server cannot run the old one', () => {
    const o = offer(northgate(), 'refresh'), e = o.apply(northgate())
    expect(e.devices.find((d) => d.id === 'p9')!.productId).toBe('ibm-power-s1122')
    expect(e.partitions.find((p) => p.id === 'prod')!.osVersion).toBe('7.5') // 7.6 cannot be reached from 7.3 in one step, and is too new
    expect(o.prerequisites.map((p) => p.text).join()).toMatch(/7\.3 to 7\.5 first/)
  })
  it('names the steps in between', () => {
    const only = adviceCatalog((l) => l.map((p) => (p.id === 'ibm-i' ? { ...p, versions: p.versions!.filter((v) => v.version !== '7.5') } : p)))
    const env = after(northgate, set('devices', 'p9', { productId: 'ibm-power-s1122', config: { coresInstalled: 8, memoryGB: 512 } }))
    const o = options(env, only, TODAY).find((x) => x.id === 'upgrade-ibm-i')!
    expect(on(o)).toMatch(/7\.4/)
  })
  it('uses what they already own before selling something new', () => {
    const o = offer(brook(), 'immutable-snapshots')
    expect(o).toMatchObject({ products: ['pure-flasharray-x'], vendorNeutral: true, effort: 'days' })
    expect(offer(brook(), 'backup-platform').products).toEqual(['veeam'])
    expect(offer(brook(), 'backup-platform').title).toMatch(/Veeam/)
  })
  it('replaces an array that cannot lock its copies, and does not offer the feature on it', () => {
    const ids = options(northgate(), catalog, TODAY).map((o) => o.id)
    expect(ids).not.toContain('immutable-snapshots')
    expect(ids).toEqual(expect.arrayContaining(['replace-storage:ibm-storwize-v5000', 'consolidate-storage']))
  })
  it('offers to keep what they have, with what that costs', () => {
    const o = offer(northgate(), 'extend-hardware-support')
    expect(o.title).toMatch(/^Keep V5030/)
    expect(o.tradeoffs.length).toBeGreaterThan(2)
    expect(findings(o.apply(northgate()), catalog, TODAY).some((f) => f.ruleId === 'on-extension')).toBe(true)
  })
  it('offers containers only where a cluster is there and the vendor supports it', () => {
    for (const make of [northgate, harbour, bank, brook, messy, meridian]) expect(options(make(), catalog, TODAY).some((o) => o.id === 'containers')).toBe(false)
  })
  it('says which copies are still missing after a mirror', () => {
    expect(on(offer(northgate(), 'replicate-async'))).toMatch(/Locked copies are still needed/)
    const { findings: f } = compare(northgate(), offer(northgate(), 'logical-replication').apply(northgate()), catalog, TODAY)
    expect(f.remaining.some((x) => x.ruleId === 'no-locked-copy')).toBe(true)
  })
})
