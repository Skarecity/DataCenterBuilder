import { describe, expect, it } from 'vitest'
import { CAPABILITIES, type CapabilityId } from '@/catalog/registry'
import { capabilities, compare, options } from '@/engine/advice'
import { facilities } from '@/engine/facilities'
import type { Environment } from '@/model/environment'
import { adviceCatalog, TODAY } from './advice-catalog'
import { northgate } from './fixtures'
import { bank, brook, harbour, meridian, messy } from './fixtures-advice'

const catalog = adviceCatalog(), offers = options(northgate(), catalog, TODAY)
const apply = (...ids: string[]) => ids.reduce((e, id) => offers.find((o) => o.id === id)!.apply(e), northgate())
const have = (e: Environment) => [...capabilities(e, catalog)].filter(([, x]) => x.have).map(([id]) => id)

describe('capabilities', () => {
  it('answers for every capability on the list, and names what gives it', () => {
    for (const make of [northgate, harbour, meridian, bank, brook, messy]) {
      const all = capabilities(make(), catalog)
      expect([...all.keys()]).toEqual(Object.keys(CAPABILITIES))
      for (const [id, x] of all) expect(x.by.length > 0, id).toBe(x.have)
    }
  })
  it('counts what is in use, not what a product could do', () => {
    expect(have(harbour())).not.toContain('immutable-copy') // the arrays offer it, and nobody turned it on
    expect(have(northgate())).toEqual(expect.arrayContaining(['local-ha', 'offline-copy', 'redundant-fabric']))
    for (const id of ['async-replication', 'sync-replication', 'offsite-backup', 'mfa', 'redundant-io-server'] satisfies CapabilityId[]) expect(have(northgate())).not.toContain(id)
  })
  it('sees that the well-run client is well run', () => {
    expect(have(meridian())).toEqual(expect.arrayContaining(['async-replication', 'immutable-copy', 'offline-copy', 'clean-room-recovery', 'mfa', 'redundant-io-server', 'containers', 'automation', 'observability', 'encryption-in-flight']))
  })
})

describe('compare', () => {
  it('finds nothing to say about two equal environments', () => {
    const r = compare(northgate(), northgate(), catalog, TODAY)
    expect(r.findings.closed).toEqual([]); expect(r.findings.added).toEqual([]); expect(r.devices).toEqual({ added: [], removed: [] })
    expect(r.capabilities.every((x) => x.before === x.after)).toBe(true)
    for (const d of r.drills) expect(d.after).toEqual(d.before)
  })
  it('runs the four hard days, on their own equipment', () => {
    expect(compare(northgate(), northgate(), catalog, TODAY).drills.map((d) => [d.label, d.fault])).toEqual([
      ['Columbus HQ is lost', { kind: 'site', id: 'hq' }], ['Ransomware, after 21 days unnoticed', { kind: 'ransomware', dwellDays: 21 }],
      ['Storage array V5030 is lost', { kind: 'device', id: 'fs' }], ['PROD-S924 is lost, the server behind JD Edwards', { kind: 'device', id: 'p9' }],
    ])
  })
  it('shows a plan end to end: what closes, what remains, what is new, and what the rooms have to carry', () => {
    const after = apply('replicate-async', 'object-storage-copy', 'mfa'), r = compare(northgate(), after, catalog, TODAY)
    const ids = (k: 'closed' | 'remaining' | 'added') => r.findings[k].map((f) => f.id)
    expect(ids('closed')).toEqual(expect.arrayContaining(['site-loss:hq', 'no-backup', 'mfa-unknown', 'no-locked-copy:cannot']))
    expect(ids('remaining')).toEqual(expect.arrayContaining(['single-server', 'single-vios']))
    expect(ids('added')).toContain('first-test') // a new copy is not a recovery until someone has tried it
    expect([...ids('closed'), ...ids('remaining')].filter((x) => x === 'single-server')).toHaveLength(1)
    const site = r.drills.find((d) => d.fault.kind === 'site')!, jde = (x: typeof site.before) => x.workloads.find((w) => w.workloadId === 'jde')!
    expect(jde(site.before).recovery?.complete ?? false).toBe(false)
    expect(jde(site.after)).toMatchObject({ meetsRpo: true, meetsRto: true })
    const dr = r.facilities.find((f) => f.siteId === 'dr')!, real = facilities(after, catalog).find((f) => f.siteId === 'dr')!
    expect(dr.after).toMatchObject({ watts: real.watts, rackUnits: real.rackUnitsUsed, kg: real.kg })
    expect(dr.after!.rackUnits).toBeGreaterThan(dr.before!.rackUnits)
  })
  it('lists a rented site that only the plan has, and no floor space for a cloud', () => {
    const plan = options(brook(), catalog, TODAY).find((o) => o.id === 'replicate-async')!.apply(brook()), added = compare(brook(), plan, catalog, TODAY).facilities.find((f) => f.name === 'Recovery site')!
    expect(added.before).toBeUndefined(); expect(added.after!.rackUnits).toBeGreaterThan(0)
    expect(compare(northgate(), apply('object-storage-copy'), catalog, TODAY).facilities.map((f) => f.siteId)).toEqual(['hq', 'dr'])
  })
  it('counts a replaced machine as one out and one in, though it keeps its id', () => {
    expect(compare(northgate(), apply('refresh:power'), catalog, TODAY).devices).toEqual({ added: ['p9'], removed: ['p9'] })
  })
  it('does not ask for a drill on a machine the plan takes away', () => {
    const r = compare(northgate(), apply('consolidate-storage'), catalog, TODAY)
    for (const d of r.drills) if (d.fault.kind === 'device') expect(apply('consolidate-storage').devices.some((x) => x.id === (d.fault as { id: string }).id)).toBe(true)
  })
  it('works backwards too, for a client who asks what taking something out would do', () => {
    const r = compare(apply('second-vios'), northgate(), catalog, TODAY)
    expect(r.findings.added.map((f) => f.id)).toContain('single-vios')
  })
})
