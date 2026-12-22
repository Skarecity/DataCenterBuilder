import { describe, expect, it } from 'vitest'
import { loadCatalog } from '@/catalog/node'
import { findings, options, type Finding } from '@/engine/advice'
import { contextFor, SEVERITIES } from '@/engine/findings'
import { strengths } from '@/engine/findings/strengths'
import { importText } from '@/import'
import type { Environment } from '@/model/environment'
import { SAMPLES } from '@/samples'
import { adviceCatalog, TODAY as T } from './advice-catalog'
import { after, drop, plus, set, type Change } from './advice-checks'
import { northgate } from './fixtures'
import { bank, brook, harbour, meridian, messy } from './fixtures-advice'

/** What an IBM architect found wrong when they read the advice for the sample clients. */

const c = adviceCatalog(), run = (e: Environment) => findings(e, c, T), about = (e: Environment, id: string) => run(e).find((f) => f.id === id)
const texts = (f: Finding) => [f.title, f.consequence, f.question ?? '', ...f.evidence.map((e) => e.note)].join(' ')

describe('a cluster is praised for what it covers', () => {
  const oneBox = after(bank, set('partitions', 'syb', { deviceId: 'z1' }))
  it('claims the loss of a server only when a member runs on another machine', () => {
    expect(about(bank(), 'restart')!.title).toBe('SYSA and SYSB survive the loss of a server')
    expect(about(oneBox, 'restart')).toBeUndefined()
  })
  it('says that one image may stop, once the drill agrees, and that the machine is still one', () => {
    const say = (status: 'degraded' | 'down') => {
      const x = contextFor(oneBox, c, T)
      x.drill = () => ({ workloads: [{ workloadId: 'core', status, lostRedundancy: [], cause: '', stopped: [], ruledOut: [] }], timeline: [], headline: '' })
      return strengths(x).find((f) => f.id === 'restart:image')
    }
    expect(say('degraded')!.title).toBe('SYSA or SYSB can stop without stopping Core banking')
    expect(say('degraded')!.consequence).toMatch(/run on CEC1, so .* does not help when the machine itself fails/)
    expect(say('down')).toBeUndefined()
  })
})

/** Harbour with its database mirrored to Mill Road, and the application server left out. */
const half: Change = set('protections', 'mm', { scope: { partitionIds: ['ora'], deviceIds: [] } })
describe('an application whose data has a copy elsewhere', () => {
  it('is not said to have no copy when only its application server lacks one', () => {
    const e = after(harbour, half), f = run(e).find((x) => x.ruleId === 'site-loss')!
    expect(f.title).toBe('If Harbour House is lost, the data of Claims is safe at Mill Road, but claimsapp is not there to use it')
    expect(f.consequence).toMatch(/holds no data of its own/)
    expect(f.severity).toBe('medium')
    expect(about(e, 'second-site')!.title).toBe('oraprod has a current copy at Mill Road')
  })
  it('names the tools that could build it again', () => {
    const e = after(harbour, half, plus('software', { id: 'tf', productId: 'terraform', label: 'Terraform', on: { kind: 'environment' } }))
    expect(run(e).find((x) => x.ruleId === 'site-loss')!.question).toMatch(/Terraform/)
  })
  it('is kept apart from another application that has none', () => {
    const e = after(harbour, half, plus('partitions', { id: 'hr', name: 'hrdb', deviceId: 'pa', kind: 'lpar', osId: 'ibm-aix', osVersion: '7.3 TL3', cores: 1, memoryGB: 32, storage: [{ deviceId: 'fa', via: 'npiv' }] }), plus('workloads', { id: 'hrw', name: 'Payroll', criticality: 'mission', members: [{ partitionId: 'hr', tier: 'all' }] }))
    const all = run(e).filter((x) => x.ruleId === 'site-loss')
    expect(all.map((f) => f.title)).toEqual(['If Harbour House is lost, Payroll has no current copy at Mill Road', 'If Harbour House is lost, the data of Claims is safe at Mill Road, but claimsapp is not there to use it'])
    expect(texts(all[0]!)).not.toMatch(/no replicated data|keeps a current copy of the data there/) // Mill Road does receive the data of Claims
    expect(options(e, c, T).find((o) => o.id === 'replicate-async')!.closes).toEqual(expect.arrayContaining(all.map((f) => f.id)))
  })
  it('is not said to have one live copy, and its application server can be built again', () => {
    const f = about(after(harbour, half), 'single-array')!
    expect(f.title).toBe('FLASH-A holds the only live copy of claimsapp')
    expect(f.consequence).toMatch(/holds no data of its own/)
    expect(f.consequence).not.toMatch(/Claims goes back to the last backup/)
    expect(f.severity).toBe('low')
  })
  it('gets no credit for a second database on the same array', () => {
    const e = after(harbour, drop('protections', 'mm'), plus('devices', { id: 'pc', name: 'PWR-C', siteId: 'main', productId: 'ibm-power-s1022', config: { memoryGB: 1024 } }), plus('partitions', { id: 'ora2', name: 'orastby', deviceId: 'pc', kind: 'lpar', osId: 'ibm-aix', osVersion: '7.3 TL3', purpose: 'ha', storage: [{ deviceId: 'fa', via: 'npiv' }] }), plus('protections', { id: 'dg', name: 'Data Guard', kind: 'db-replication', scope: { partitionIds: ['ora'] }, fromDeviceId: 'pa', toDeviceId: 'pc', rpoMin: 0 }))
    expect(about(e, 'single-array')!.title).toBe('FLASH-A holds the only live copy of its data')
  })
})

const guess = (what: string): Change => (e) => { for (const l of e.links) if ([l.a, l.b].includes(what)) l.assumed = [{ field: 'path', value: `${what} is on the network`, why: 'the text does not describe the network cabling' }] }
describe('cabling that we assumed', () => {
  it.each([['single-network', brook, 'sw', 'may reach'], ['single-fabric', brook, 'pure', 'may reach']] as const)('%s says so, asks for a check, and stays at medium or below', (rule, make, device, hedge) => {
    const known = make().devices.some((d) => d.id === device) ? device : make().devices.find((d) => /PURE/.test(d.name))!.id
    const stated = about(make(), rule)!, f = about(after(make, guess(known)), rule)!
    expect(stated.consequence).not.toMatch(/assumed/)
    expect(f).toMatchObject({ confidence: 'ask' })
    expect(f.title).toMatch(hedge)
    expect(f.consequence).toMatch(/We assumed (?:this|part of this) cabling/)
    expect(f.question).toMatch(/check/)
    expect(f.evidence.some((e) => e.kind === 'link' && /^Assumed: /.test(e.note))).toBe(true)
    expect(SEVERITIES.indexOf(f.severity)).toBeGreaterThanOrEqual(SEVERITIES.indexOf('medium'))
  })
  it('covers the only line between two sites', () => {
    const e = after(harbour, drop('links', 'wan'), set('links', 'mir', { count: 1, assumed: [{ field: 'path', value: 'a link to Mill Road', why: 'data is copied there' }] })), f = about(e, 'single-carrier:second')!
    expect(f.title).toBe('Harbour House and Mill Road may be joined by one line')
    expect(f.consequence).toMatch(/We assumed this cabling/)
  })
  it('does not call a line assumed that the client told us about', () => {
    const e = after(harbour, drop('links', 'wan'), set('links', 'mir', { count: 1, origin: 'Dark fiber to Mill Road', assumed: [{ field: 'path', value: 'the link ends at FLASH-A and FLASH-B', why: 'the text does not say where' }] }))
    expect(about(e, 'single-carrier:second')).toMatchObject({ title: 'Harbour House and Mill Road are joined by one line', confidence: 'likely' })
  })
  it('makes no difference when only the speed was filled in', () => {
    const e = after(harbour, drop('links', 'wan'), set('links', 'mir', { count: 1, assumed: [{ field: 'speedGb', value: '32 Gb/s', why: 'usual' }] }))
    expect(about(e, 'single-carrier:second')!.consequence).not.toMatch(/assumed/)
  })
  it('praises two routes only as far as we know them', () => {
    const f = about(after(harbour, guess('fa')), 'dual-fabric')!
    expect(f).toMatchObject({ severity: 'strength', confidence: 'likely' })
    expect(f.consequence).toMatch(/We assumed/)
    expect(about(harbour(), 'dual-fabric')).toMatchObject({ confidence: 'certain' })
  })
  it('has to be checked before money is spent on it', () => {
    const checks = (e: Environment) => options(e, c, T).find((o) => o.id === 'second-network')!.prerequisites.map((p) => p.text).join(' ')
    expect(checks(after(brook, guess('sw')))).toMatch(/cabling has been checked/)
    expect(checks(brook())).not.toMatch(/cabling has been checked/)
  })
})

describe("the client's own tested time", () => {
  const took = (min: number, target = 240) => after(bank, set('partitions', 'syb', { deviceId: 'z1' }), ...['hs', 'gmp', 'plex'].map((id) => set('protections', id, { testTookMin: min })), set('workloads', 'core', { rtoTargetMin: target }))
  it('is a finding when it is longer than the target', () => {
    const f = about(took(180, 120), 'test-too-slow')!
    expect(f).toMatchObject({ severity: 'high', confidence: 'certain', title: 'Core banking took 3 hours to recover in the last test, and you allow 2 hours' })
    expect(f.consequence).toMatch(/June 6, 2026/)
  })
  it('counts for more than our estimate, either way', () => {
    const missed = (e: Environment) => about(e, 'targets-missed')
    expect(about(took(95, 120), 'test-too-slow')).toBeUndefined()
    // Losing one machine is another matter: the neighbour is too small, and the far copy loses work they may not lose.
    const site = (e: Environment) => missed(e)?.evidence.filter((x) => /if Charlotte is lost/.test(x.note)) ?? []
    expect(site(took(95, 120))).toEqual([])
    expect(site(after(() => took(95, 120), ...['hs', 'gmp', 'plex'].map((id) => set('protections', id, { testTookMin: undefined }))))).not.toEqual([])
    expect(about(took(180, 120), 'test-too-slow')).toBeDefined()
    expect(site(took(180, 120))).toEqual([]) // told once, not twice
  })
  it('is given to the minute, so that a near miss reads as one', () => {
    expect(about(took(125, 120), 'test-too-slow')!.title).toBe('Core banking took 2 hours 5 minutes to recover in the last test, and you allow 2 hours')
  })
  it('is part of the praise for having tested', () => {
    expect(about(took(95, 120), 'tested-recovery')!.consequence).toMatch(/that it takes 95 minutes/)
  })
})

const real = loadCatalog()

describe('a new server for systems nobody described', () => {
  const bare = (e: Environment) => { const x = structuredClone(e), p = x.partitions.find((y) => y.id === 'prod')!, d = x.devices.find((y) => y.id === p.deviceId)!; delete p.cores; delete p.memoryGB; for (const k of ['cores', 'coresActive', 'coresInstalled', 'memoryGB'] as const) delete (d.config as Record<string, unknown>)[k]; return x }
  const servers = (e: Environment, next: Environment) => next.devices.filter((d) => /^ibm-power-/.test(d.productId ?? '') && !e.devices.some((x) => x.id === d.id && x.productId === d.productId))
  const e = bare(northgate()), all = options(e, real, T).filter((o) => ['refresh:power', 'replicate-async', 'second-server', 'logical-replication'].includes(o.id) && servers(e, o.apply(e)).length)
  it('is left without a size, and says why', () => {
    expect(all.length).toBeGreaterThan(0)
    for (const o of all) for (const d of servers(e, o.apply(e))) {
      expect(d.config.memoryGB, `${o.id}: ${d.name}`).toBeUndefined()
      expect(d.config.coresActive, `${o.id}: ${d.name}`).toBeUndefined()
      expect(d.assumed.find((x) => x.field === 'memoryGB'), `${o.id}: ${d.name}`).toMatchObject({ value: 'still to be sized', why: expect.stringMatching(/do not know/) })
    }
  })
  it('is not promised to be large enough', () => {
    for (const o of all) expect([o.title, o.pitch, ...o.gains, ...o.prerequisites.map((x) => x.text)].join(' '), o.id).not.toMatch(/\d+ GB of memory|carries everything/)
  })
  it('has its size when the systems are described', () => {
    const known = northgate(), o = options(known, real, T).find((x) => x.id === all[0]!.id)!
    for (const d of servers(known, o.apply(known))) expect(d.config.memoryGB).toBeGreaterThan(0)
  })
})
const clients: [string, Environment, typeof real][] = [...SAMPLES.map((s): [string, Environment, typeof real] => [s.id, importText(s.text, real).env, real]), ...Object.entries({ northgate, harbour, meridian, bank, brook, messy }).map(([n, make]): [string, Environment, typeof real] => [n, make(), c])]
describe.each(clients)('%s', (_, env, catalog) => {
  const found = findings(env, catalog, T), offers = options(env, catalog, T), level = (id: string) => SEVERITIES.indexOf(found.find((f) => f.id === id)!.severity)
  const stopgap = (id: string) => /^extend-(?:hardware|os|app)-support$/.test(id)
  it('puts options that settle the most first', () => {
    const real = offers.filter((o) => !stopgap(o.id)), score = (o: (typeof offers)[number]) => [...SEVERITIES.slice(0, 4).map((_s, i) => -o.closes.filter((id) => level(id) === i).length), ['days', 'weeks', 'months'].indexOf(o.effort)]
    for (let i = 1; i < real.length; i++) { const [a, b] = [score(real[i - 1]!), score(real[i]!)], at = a.findIndex((x, k) => x !== b[k]); if (at >= 0) expect(a[at]!, `${real[i - 1]!.id} before ${real[i]!.id}`).toBeLessThan(b[at]!) }
  })
  it('never puts a stopgap before something that fixes the cause', () => {
    offers.forEach((o, i) => { if (stopgap(o.id)) for (const later of offers.slice(i + 1).filter((x) => !stopgap(x.id))) expect(later.closes.filter((id) => o.closes.includes(id)), `${o.id} before ${later.id}`).toEqual([]) })
  })
  it('does not deny a copy that it praises', () => {
    const praised = found.filter((f) => f.ruleId === 'second-site').flatMap((f) => f.title.split(/ ha(?:s|ve) a current copy/)[0]!.split(/, | and /))
    for (const f of found.filter((x) => x.ruleId === 'site-loss' && /no current copy/.test(x.title))) for (const name of praised) expect(f.title.replace(/^If .* is lost, /, '').split(/ ha(?:s|ve) no current copy/)[0]!.split(/, | and /), f.title).not.toContain(name)
  })
  it('does not doubt a test that it praises', () => {
    const names = (rule: string) => found.filter((f) => f.ruleId === rule).flatMap((f) => f.evidence.map((e) => e.note.replace(/^No test date recorded for |, last tested .*$/g, '')))
    for (const name of names('tested-recovery')) expect(names('test-unknown')).not.toContain(name)
  })
  it('says so wherever a claim rests on cabling that we assumed', () => {
    for (const f of found.filter((x) => ['single-fabric', 'single-network', 'single-carrier', 'dual-fabric'].includes(x.ruleId))) {
      const links = env.links.filter((l) => f.evidence.some((e) => e.kind === 'link' ? e.id === l.id : e.kind === 'device' && [l.a, l.b].includes(e.id)) && l.purpose !== 'mgmt' && l.purpose !== 'backup')
      if (links.length && links.every((l) => l.assumed.length && !(f.ruleId === 'single-carrier' && l.origin))) { expect(f.consequence, f.title).toMatch(/We assumed/); expect(f.confidence).not.toBe('certain') }
    }
  })
})
