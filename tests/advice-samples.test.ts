import { describe, expect, it } from 'vitest'
import { loadCatalog } from '@/catalog/node'
import { findings, options, type Finding } from '@/engine/advice'
import { CONSEQUENCE, contextFor, SEVERITIES } from '@/engine/findings'
import { importText } from '@/import'
import type { Environment } from '@/model/environment'
import { SAMPLES } from '@/samples'
import { adviceCatalog, TODAY } from './advice-catalog'
import { keepsItsWord } from './advice-checks'
import { northgate } from './fixtures'
import { bank, brook, harbour, meridian, messy } from './fixtures-advice'

/** The sample clients as a visitor meets them: pasted, imported, and read from top to bottom with the real library. */

const real = loadCatalog(), small = adviceCatalog()
const clients: [string, Environment, typeof real][] = [
  ...SAMPLES.map((s): [string, Environment, typeof real] => [s.id, importText(s.text, real).env, real]),
  ...Object.entries({ northgate, harbour, meridian, bank, brook, messy }).map(([name, make]): [string, Environment, typeof real] => [`fixture ${name}`, make(), small]),
]
const sentences = (f: Finding) => [f.title, ...f.consequence.split(/(?<=[.!?])\s+/), ...f.evidence.map((e) => e.note)]
/** Words that say a copy goes. "If they stay beside the systems" is a condition, not a claim. */
const GONE = /can be deleted|could be deleted|takes? .*(?:copy|copies|backups?|together)|is lost|are lost|nothing would be left/i, SURVIVES = new Set(['offline-copy', 'locked-copies', 'tapes-collected'])

describe.each(clients)('%s', (_, env, catalog) => {
  const found = findings(env, catalog, TODAY), c = contextFor(env, catalog, TODAY), at = (s: string) => found.filter((f) => f.severity === s)

  it('never says that a copy can be deleted or is lost when a strength says it survives', () => {
    const safe = found.filter((f) => SURVIVES.has(f.ruleId)).flatMap((f) => f.evidence.filter((e) => e.kind === 'protection').map((e) => env.protections.find((p) => p.id === e.id)!.name))
    for (const f of found.filter((x) => x.severity !== 'strength')) for (const s of sentences(f)) for (const name of safe) if (s.includes(name)) expect(s, `${f.id} against a strength about ${name}`).not.toMatch(GONE)
  })
  it('does not praise and blame the same thing', () => {
    const ids = new Set(found.map((f) => f.ruleId))
    for (const [good, bad] of [['second-site', 'site-loss'], ['restart', 'single-server'], ['dual-fabric', 'single-fabric'], ['tapes-collected', 'backups-at-home'], ['in-support', 'hw-support']] as const) {
      const [a, b] = [found.filter((f) => f.ruleId === good), found.filter((f) => f.ruleId === bad)], named = (l: Finding[], kind: string) => new Set(l.flatMap((f) => f.evidence.filter((e) => e.kind === kind).map((e) => e.id)))
      if (ids.has(good) && ids.has(bad)) for (const id of named(a, 'device')) expect(named(b, 'device').has(id) && good !== 'dual-fabric', `${good} and ${bad} about ${id}`).toBe(false)
    }
    const titles = found.map((f) => f.title)
    expect(new Set(titles).size).toBe(titles.length)
  })
  it('leaves few enough at the top to act on', () => {
    expect(at('critical').length + at('high').length).toBeLessThanOrEqual(6)
    // Critical is for the end of the business: data that matters, with every known copy in the building.
    for (const f of at('critical')) { expect(f.ruleId).toBe('site-loss'); expect(f.consequence).toMatch(/takes (?:that copy|those copies) too/) }
  })
  it('ranks by what would happen to the work that matters', () => {
    const calm = ['single-server', 'single-vios', 'single-fabric', 'single-network', 'single-array', 'headroom', 'untested-recovery', 'stale-test', 'test-unknown', 'storage-full', 'no-generator', 'single-console', 'manual-failover']
    for (const f of at('high')) expect(calm, f.title).not.toContain(f.ruleId)
    for (const f of found.filter((x) => x.ruleId === 'single-console')) expect(f.severity).toBe('low')
    for (const w of env.workloads.filter((x) => c.isVital([x]))) {
      const missed = found.find((f) => f.ruleId === 'targets-missed' && f.evidence.some((e) => e.id === w.id))
      if (missed) expect(missed.severity).toBe('high')
    }
    for (const f of found.filter((x) => /-support$/.test(x.ruleId) && / loses? support | leaves normal support /.test(x.title))) {
      const [, m, d, y] = /(?:on|in) (\w+)(?: (\d+),)? (\d{4})/.exec(f.title)!, months = (Number(y) - 2026) * 12 + new Date(`${m} 1, 2000`).getMonth() - 11 + (Number(d ?? 1) - 22) / 31
      expect(f.severity, f.title).toMatch(months > 6 ? /low/ : /medium|low/)
    }
  })
  it('orders each level by consequence, and gives every rule a place in that order', () => {
    for (const f of found.filter((x) => x.severity !== 'strength')) expect(CONSEQUENCE, f.ruleId).toContain(f.ruleId)
    const place = found.filter((x) => x.severity !== 'strength').map((f) => SEVERITIES.indexOf(f.severity) * 1000 + CONSEQUENCE.indexOf(f.ruleId))
    expect(place).toEqual([...place].sort((a, b) => a - b))
  })
  it('keeps every title short enough to read in a list', () => {
    for (const { title } of [...found, ...options(env, catalog, TODAY)]) { expect(title).not.toMatch(/, \S[^,]* and \d+ more/); expect(title.length, title).toBeLessThan(190) }
  })
})

// Proposals have to hold for what comes out of the importer too, with its gaps and guesses.
for (const s of SAMPLES) keepsItsWord(`proposals for the ${s.id} sample`, importText(s.text, real).env, real)
