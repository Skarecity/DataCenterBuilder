import { beforeAll, describe, expect, it } from 'vitest'
import type { Catalog } from '@/catalog/load'
import { loadCatalog } from '@/catalog/node'
import { findings, options } from '@/engine/advice'
import { drill } from '@/engine/drills'
import { tapeDrives } from '@/engine/flows-tape'
import { minutes } from '@/engine/flows-text'
import { renamed } from '@/engine/options/landing'
import { importText } from '@/import'
import type { Environment } from '@/model/environment'
import { SAMPLES } from '@/samples'

let c: Catalog
beforeAll(() => { c = loadCatalog() })
const sample = (id: string) => importText(SAMPLES.find((s) => s.id === id)!.text, c).env
const today = '2026-12-22'
const across = (e: Environment) => { const at = (id: string) => e.devices.find((d) => d.id === id)?.siteId; return e.links.filter((l) => at(l.a) !== at(l.b)) }

describe('what lies between two buildings', () => {
  it('adding a server at the second site does not let the first site use storage there', () => {
    const e = sample('freight'), after = options(e, c, today).find((o) => o.id === 'logical-replication')!.apply(e), id = e.devices.find((d) => /FlashArray/.test(d.name))!.id
    const far = after.devices.filter((d) => d.siteId !== after.devices.find((x) => x.id === id)!.siteId).map((d) => d.id)
    for (const w of drill(after, c, [{ kind: 'device', id }]).workloads.filter((w) => w.recovery)) expect(far).toContain(w.recovery!.targetDeviceId)
  })
  it('a line that is there already carries the new copy too', () => {
    const e = sample('freight'), o = options(e, c, today).find((x) => x.id === 'logical-replication')!
    expect(across(o.apply(e))).toHaveLength(across(e).length)
    expect(o.closes.some((x) => x.startsWith('single-carrier'))).toBe(false)
  })
  it('a proposal that needs a new line says so', () => {
    for (const s of SAMPLES) { const e = sample(s.id); for (const o of options(e, c, today)) {
      const had = new Set(e.links.map((l) => l.id)), added = across(o.apply(e)).filter((l) => !had.has(l.id) && l.kind !== 'internet')
      if (added.length) expect([o.title, ...o.tradeoffs, ...o.prerequisites.map((p) => p.text)].join(' '), `${s.id}: ${o.title}`).toMatch(/\bline\b/)
    } }
  })
})

describe('what a replaced machine is called', () => {
  it.each([
    ['Storwize V5030', 'ibm-storwize-v5000', 'ibm-flashsystem-5600', 'FlashSystem 5600'],
    ['SAN24B-5 A', 'ibm-san24b-5', 'ibm-san24b-6', 'SAN24B-6 A'],
    ['Power S924 2', 'ibm-power-s924', 'ibm-power-s1124', 'Power S1124 2'],
    ['PROD-S924', 'ibm-power-s924', 'ibm-power-s1122', 'PROD-S1122'],
    ['HILL-FS7200', 'ibm-flashsystem-7200', 'ibm-flashsystem-7600', 'HILL-FS7600'],
    ['HMC 7063-CR1', 'ibm-hmc-7063-cr1', 'ibm-hmc-7063-cr2', 'HMC 7063-CR2'],
    ['PRODBOX', 'ibm-power-s914', 'ibm-power-s1122', 'PRODBOX'],
  ])('%s', (name, from, to, want) => { expect(renamed(c, name, from, to)).toBe(want) })
})

describe('what a proposal asks a client to buy', () => {
  it('is never out of support, and says so when it is no longer sold', () => {
    for (const s of SAMPLES) { const e = sample(s.id), had = new Map(e.devices.map((d) => [d.id, d.productId])); for (const o of options(e, c, today)) for (const d of o.apply(e).devices) {
      if (had.has(d.id) && had.get(d.id) === d.productId) continue
      const p = c.product(d.productId)
      expect(p?.status, `${s.id}: ${o.title}: ${d.name}`).not.toBe('end-of-support')
      if (p?.status === 'withdrawn') expect(o.tradeoffs.join(' ')).toContain(`${p.name} is no longer sold new`)
    } }
  })
})

describe('a new way of copying', () => {
  it('does not inherit the test of the old one', () => {
    const e = sample('hospital'), after = options(e, c, today).find((o) => o.id === 'replace-storage:ibm-flashsystem-7200')!.apply(e), was = e.protections.find((p) => p.kind === 'sync-mirror')!, is = after.protections.find((p) => p.id === was.id)!
    expect(was.testTookMin).toBe(540)
    expect([is.kind, is.testTookMin, is.lastTested]).toEqual(['active-active', undefined, undefined])
  })
  it('counts long losses in days', () => { expect(minutes({ min: 510 * 60, max: 510 * 60 })).toBe('21 days') })
})

describe('tapes read by a drive that nobody has bought yet', () => {
  it.each([[10, 'Only an LTO-10 drive'], [9, 'Only an LTO-9 drive'], [8, 'An LTO-9 drive can read them as well'], [7, 'An LTO-8 drive can read them as well. LTO-9 cannot'], [6, 'up to LTO-7'], [5, 'up to LTO-7'], [4, 'up to LTO-6']])('LTO-%i', (gen, want) => {
    const e = sample('distributor'), library = e.devices.find((d) => /TS4300/.test(d.name))!
    const t = tapeDrives(e, c, undefined, { ...library, config: { ...library.config, notes: `LTO-${gen}` } })
    expect(t.notes.join(' ')).toContain(want)
    expect(t.notes.join(' ')).not.toMatch(/generation of the tape drives is not recorded/)
  })
})

describe('a tape nobody has asked about', () => {
  const said = (offline?: boolean) => { const e = sample('freight'); const env = { ...e, protections: e.protections.map((p) => (p.kind === 'backup-tape' ? { ...p, offline } : p)) }; return findings(env, c, today).find((f) => f.title.startsWith('We do not know of any copy of Rating'))?.consequence }
  it('is not called deletable, and not called safe', () => {
    expect(sample('freight').protections.find((p) => p.kind === 'backup-tape')!.offline).toBeUndefined()
    expect(said()).toMatch(/one on a shelf cannot, and nobody has told us which they are/)
    expect(said()).not.toMatch(/nothing would be left/)
    expect(said(false)).toMatch(/can be deleted with the same rights, so nothing would be left/)
    expect(said(true) ?? '').not.toMatch(/can be deleted/)
  })
})
