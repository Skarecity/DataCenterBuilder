import { capabilities, compare, findings, options } from '@/engine/advice'
import type { Environment } from '@/model/environment'
import { describe, expect, it } from 'vitest'
import { adviceCatalog, TODAY as T } from './advice-catalog'
import { after, config, drop, plus, set } from './advice-checks'
import { northgate } from './fixtures'
import { bank, brook, harbour, meridian } from './fixtures-advice'

/** What real pastes and the sample clients taught us, after the first set of rules was written. */

const c = adviceCatalog()
const run = (e: Environment) => findings(e, c, T), offer = (e: Environment, id: string) => options(e, c, T).find((o) => o.id === id)
const about = (e: Environment, id: string) => run(e).find((f) => f.id === id)

describe('tapes that leave the building', () => {
  const tapes = (offsiteEveryMin: number) => after(harbour, drop('protections', 'mm'), set('protections', 'bk', { offsiteEveryMin }))

  it('says what a weekly collection costs instead of asking', () => {
    const f = about(tapes(10080), 'backups-at-home:collected')!
    expect(f.title).toBe('The tapes leave Harbour House once a week, so a fire there could cost up to 8 days of work')
    expect(f.confidence).toBe('certain')
    expect(f.question).toBeUndefined()
    expect(about(tapes(10080), 'backups-at-home')).toBeUndefined()
  })
  it('does not claim that loss when a live copy exists elsewhere', () => {
    const f = about(after(harbour, set('protections', 'bk', { offsiteEveryMin: 10080 })), 'backups-at-home:collected')!
    expect(f.title).not.toMatch(/could cost/)
    expect(f.severity).toBe('low')
  })
  it('gives credit for a daily collection, and drops the finding and the option', () => {
    const e = tapes(1440)
    expect(run(e).some((f) => f.ruleId === 'backups-at-home')).toBe(false)
    expect(about(e, 'tapes-collected')!.severity).toBe('strength')
    expect(about(tapes(10080), 'tapes-collected')).toBeUndefined()
    expect(offer(e, 'tape-offsite')).toBeUndefined()
  })
  it('proposes to send weekly tapes more often, which closes the finding and shortens the loss', () => {
    const e = tapes(10080), o = offer(e, 'tape-offsite')!, next = o.apply(e)
    expect(o.title).toMatch(/every working day instead of once a week/)
    expect(o.closes).toContain('backups-at-home:collected')
    expect(next.protections).toHaveLength(e.protections.length)
    const day = compare(e, next, c, T).drills[0]!, rpo = (r: typeof day.before) => r.workloads[0]!.recovery!.rpoMin!.max
    expect([rpo(day.before), rpo(day.after)]).toEqual([11520, 2880])
  })
  it('counts as a backup outside the building', () => {
    expect(capabilities(tapes(10080), c).get('offsite-backup')!.have).toBe(true)
    expect(capabilities(after(harbour, drop('protections', 'mm')), c).get('offsite-backup')!.have).toBe(false)
  })
  it('does not say that the tapes go with the building', () => expect(about(tapes(10080), 'site-loss:main')!.consequence).not.toMatch(/could take/))
})

describe('what matters to the business', () => {
  const stated = (over: object) => after(northgate, set('workloads', 'jde', { criticality: 'business', ...over }))
  it('treats stated targets as a sign that the work matters', () => {
    expect(about(stated({ rpoTargetMin: 15, rtoTargetMin: 240 }), 'hw-support:storage')!.severity).toBe('high')
    expect(about(stated({ rpoTargetMin: undefined, rtoTargetMin: undefined }), 'hw-support:storage')!.severity).toBe('medium')
  })
  it('judges hardware and operating systems by one rule: high once the maker sells no cover at all', () => {
    const old = after(harbour, set('workloads', 'claims', { criticality: 'business' }), set('partitions', 'ora', { osVersion: '7.1 TL5' }))
    expect(about(old, 'os-support:ibm-aix:7.1 TL5')!.severity).toBe('high')
    expect(about(stated({ rpoTargetMin: 15, rtoTargetMin: 240 }), 'os-support:ibm-i:7.3')!.severity).toBe('medium') // extended support is still sold
  })
  it('says "could" when only the slow end of the estimate misses the target', () => {
    const e = after(harbour, config('pb', { coresActive: 24 }), set('workloads', 'claims', { rtoTargetMin: 120 })), f = about(e, 'targets-missed')!
    expect(f.title).toMatch(/^Claims could miss its recovery targets/)
    expect(f).toMatchObject({ severity: 'high', confidence: 'likely' })
  })
})

describe('sentences', () => {
  it('says what one password can do when no second factor is asked for', () => expect(about(northgate(), 'mfa-unknown')!.consequence).toMatch(/^If they do not, one stolen password for /))
  it('names two machines in a title and counts the rest', () => {
    const e = after(northgate, plus('devices', ...[2, 3, 4].map((n) => ({ id: `v${n}`, name: `V5030-${n}`, siteId: 'hq', productId: 'ibm-storwize-v5000' }))))
    expect(about(e, 'hw-support:storage')!.title).toMatch(/^V5030 and three more machines have been out of support/)
    for (const x of [northgate(), harbour(), bank(), brook(), meridian(), e]) for (const { title } of [...run(x), ...options(x, c, T)]) expect(title, title).not.toMatch(/\S, [^,]+ and (?!\d+ more)\S+ (?:have|are|run|reach|and buy|each|on)\b/)
  })
})

describe('praise and blame from the same facts', () => {
  const oneBox = () => after(bank, set('partitions', 'syb', { deviceId: 'z1' }), drop('devices', 'z2'))
  it('does not praise a cluster whose members share one machine', () => {
    expect(about(bank(), 'restart')).toBeDefined()
    expect(about(oneBox(), 'restart')).toBeUndefined()
    expect(about(oneBox(), 'single-server')!.consequence).toMatch(/Parallel Sysplex does not help/)
  })
  const half = () => after(meridian, drop('protections', 'pbr'), drop('workloads', 'portal'))
  it('keeps the database and the application servers apart when only the data is copied', () => {
    expect(about(half(), 'site-loss:m1:servers')!.title).toBe('If Zurich is lost, the data of SAP S/4HANA is safe at Basel, but s4app01 and s4app02 are not there to use it')
    expect(about(half(), 'site-loss:m1:servers')!.severity).toBe('medium')
    expect(about(half(), 'second-site')!.title).toBe('hanap01 has a current copy at Basel')
  })
  it('asks what is on the virtual tape instead of saying there is no backup', () => {
    const e = after(bank, drop('protections', 'vtb')), f = about(e, 'no-backup:mainframe')!
    expect(f.title).toBe('We do not know what SYSA and SYSB write to TS77-1')
    expect(about(e, 'no-backup')).toBeUndefined()
    expect(f.closes).toContain('virtual-tape-backup')
  })
})

describe('storage over Ethernet', () => {
  it('connects an array to the second switch when there is one', () => {
    const e = after(brook, plus('devices', { id: 'sw2', name: 'SWITCH-2', siteId: 'o', productId: 'cisco-nexus-93180yc-fx3' }), plus('links', ...['e1', 'e2'].map((a) => ({ id: `${a}-2`, a, b: 'sw2', kind: 'eth' as const, purpose: 'lan' as const, speedGb: 25 })), { id: 'isl', a: 'sw', b: 'sw2', kind: 'eth', purpose: 'lan', speedGb: 100 }))
    const f = about(e, 'single-fabric')!, o = offer(e, 'second-fabric')!
    expect(f.closes).toContain('second-fabric')
    expect(o.title).toBe('Connect PURE-1 to SWITCH-2 as well')
    expect(o.apply(e).devices).toHaveLength(e.devices.length)
  })
})
