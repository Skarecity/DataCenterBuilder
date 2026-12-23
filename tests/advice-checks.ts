import { describe, expect, it } from 'vitest'
import type { Catalog } from '@/catalog/load'
import { compare, findings, options, type Option } from '@/engine/advice'
import { drill, type Fault } from '@/engine/drills'
import { pain } from '@/engine/options'
import { checkReferences, Environment, type EnvironmentInput } from '@/model/environment'
import { TODAY } from './advice-catalog'

/** Small edits to a client, so that a test can say what is different about it in one line. */
export type Change = (e: Environment) => void
type Listed = { id: string }[]
export const after = (make: () => Environment, ...changes: Change[]) => { const e = make(); for (const f of changes) f(e); return Environment.parse(e) }
export const drop = (list: 'links' | 'protections' | 'software' | 'devices' | 'partitions' | 'workloads', ...ids: string[]): Change => (e) => { (e as unknown as Record<string, Listed>)[list] = (e[list] as Listed).filter((x) => !ids.includes(x.id)) }
export const set = (list: 'devices' | 'partitions' | 'protections' | 'sites' | 'links' | 'workloads', id: string, x: object): Change => (e) => { Object.assign((e[list] as Listed).find((y) => y.id === id)!, x) }
export const config = (id: string, x: object): Change => (e) => { const d = e.devices.find((y) => y.id === id)!; d.config = { ...d.config, ...x } }
export const plus = <K extends 'devices' | 'partitions' | 'protections' | 'software' | 'links' | 'sites' | 'racks' | 'workloads'>(list: K, ...xs: NonNullable<EnvironmentInput[K]>[number][]): Change => (e) => {
  const next = Environment.parse({ schema: 1, name: 'x', sites: [{ id: 's', name: 's', role: 'production' }], [list]: xs });
  (e[list] as object[]).push(...(next[list] as object[]))
}

/** The day a finding is about. Whoever settles the finding has to make that day go better. */
const DAY: Record<string, (f: Fault) => boolean> = {
  'site-loss': (f) => f.kind === 'site', 'no-locked-copy': (f) => f.kind === 'ransomware', 'targets-missed': () => true, headroom: (f) => f.kind === 'device',
  'no-backup': () => true, 'single-server': (f) => f.kind === 'device', 'single-array': (f) => f.kind === 'device',
}
const total = (r: { workloads: Parameters<typeof pain>[0][] }) => r.workloads.reduce((n, w) => n + pain(w), 0)
const lists = ['sites', 'racks', 'devices', 'partitions', 'workloads', 'links', 'protections', 'software'] as const
const mess = (env: Environment) => [...checkReferences(env), ...lists.flatMap((k) => { const ids = env[k].map((x) => x.id); return ids.length === new Set(ids).size ? [] : [`${k} has an id twice`] })]

/**
 * What every proposal has to keep, whoever wrote it: it does what it says, it leaves a sound environment behind, and it
 * can be combined with any other.
 */
export function keepsItsWord(name: string, env: Environment, catalog: Catalog) {
  describe(name, () => {
    const before = findings(env, catalog, TODAY), offers = options(env, catalog, TODAY), each = offers.map((o) => [o.id, o] as const)
    const untouched = structuredClone(env)

    it('offers each option once, and names only options that are on offer', () => {
      expect(new Set(offers.map((o) => o.id)).size).toBe(offers.length)
      const ids = new Set(offers.map((o) => o.id))
      for (const o of offers) for (const a of o.alternatives) expect(ids.has(a) || a.includes(' '), `${o.id}: ${a}`).toBe(true)
    })

    it.each(each)('%s settles what it says it settles', (_, o) => {
      const after = o.apply(env), left = new Set(findings(after, catalog, TODAY).map((f) => f.id)), change = compare(env, after, catalog, TODAY)
      expect(o.closes.length).toBeGreaterThan(0)
      expect(o.closes.filter((id) => left.has(id))).toEqual([])
      expect(change.findings.closed.map((f) => f.id)).toEqual(expect.arrayContaining(o.closes))
      expect(o.closes.every((id) => before.find((f) => f.id === id)?.closes.includes(o.id))).toBe(true)
      expect(change.findings.added.filter((f) => f.severity === 'critical')).toEqual([])
      const gained = change.capabilities.filter((x) => x.after && !x.before).map((x) => x.id)
      expect([...o.adds].sort()).toEqual(gained.sort())
    })

    it.each(each)('%s makes the day it is meant for go better, and no other day worse', (_, o) => {
      const { drills } = compare(env, o.apply(env), catalog, TODAY)
      // Putting everything on one box makes losing that box worse. That is allowed only when the client is told so.
      const owned = o.tradeoffs.some((t) => /^Losing it would stop everything/.test(t))
      // A new method of copying has not been tested yet, so its time is less certain. The client is told that too.
      const slack = o.tradeoffs.some((t) => /Test the move again before you rely on it/.test(t)) ? 1.5 : 1.05
      for (const d of drills) if (!(owned && d.fault.kind === 'device')) expect(total(d.after), `${o.id}: ${d.label}`).toBeLessThanOrEqual(total(d.before) * slack + 1)
      for (const id of o.closes) {
        const day = DAY[before.find((f) => f.id === id)!.ruleId.split(':')[0]!]
        if (!day || drills.some((d) => day(d.fault) && total(d.after) < total(d.before))) continue
        // A second way back does not make a day go better when the first one is as good. The client has to be told that, and it has to be true.
        expect(o.tradeoffs.join(' '), `${o.id} closes ${id}, and no drill goes better`).toMatch(/would already survive an attack|already covers? what is found within/)
        const f = before.find((x) => x.id === id)!, parts = f.evidence.filter((e) => e.kind === 'partition').map((e) => e.id)
        const covered = f.ruleId === 'no-backup' ? parts.map((partitionId): Fault => ({ kind: 'admin-error', partitionId })) : drills.filter((d) => day(d.fault)).map((d) => d.fault)
        expect(covered.length).toBeGreaterThan(0)
        for (const fault of covered) for (const w of drill(env, catalog, [fault]).workloads.filter((x) => x.status === 'down')) expect(w.recovery?.protectionId, `${o.id}: ${w.workloadId} had no way back before`).toBeDefined()
      }
    })

    it.each(each)('%s leaves a sound environment, and the original alone', (_, o) => {
      const after = o.apply(env)
      expect(env).toEqual(untouched)
      expect(after).not.toBe(env)
      expect(mess(after)).toEqual([])
      expect(Environment.parse(after)).toEqual(after)
      expect(o.apply(after)).toEqual(after)
      for (const k of lists) for (const x of after[k]) if (!env[k].some((y) => y.id === x.id)) expect(x.assumed.length, `${k} ${x.id} says nothing about where it came from`).toBeGreaterThan(0)
    })

    it.each(each)('%s counts what it replaces', (_, o) => {
      const text = [o.title, o.pitch, ...o.gains, ...o.tradeoffs].join(' ')
      expect(text).not.toMatch(/switchs/)
      if (/^refresh:/.test(o.id) && env.devices.filter((d) => o.apply(env).devices.some((x) => x.id === d.id && x.productId !== d.productId)).length === 1) expect(o.pitch).not.toMatch(/^The new \w+( \w+)?s take over/)
    })

    it.each(each)('%s gives every value it picks, and why', (_, o) => {
      const after = o.apply(env), had = new Set(lists.flatMap((k) => env[k].flatMap((x) => x.assumed.map((a) => JSON.stringify([x.id, a])))))
      for (const k of lists) for (const x of after[k]) for (const a of x.assumed.filter((y) => !had.has(JSON.stringify([x.id, y])))) for (const part of ['field', 'value', 'why'] as const) {
        expect(a[part].trim(), `${k} ${x.id}: ${part} of ${JSON.stringify(a)}`).not.toBe('')
        expect(a[part]).not.toMatch(/\[object|undefined|null|NaN/)
      }
    })

    it('can be combined in any order', () => {
      const turns: Option[][] = [offers, [...offers].reverse(), [...offers].sort((a, b) => a.id.localeCompare(b.id)), [...offers].sort((a, b) => [...a.id].reverse().join('').localeCompare([...b.id].reverse().join('')))]
      for (const turn of turns) {
        let now = env
        for (const o of turn) { now = o.apply(now); expect(mess(now), o.id).toEqual([]) }
        expect(Environment.safeParse(now).success).toBe(true)
        expect(turn.reduce((e, o) => o.apply(e), now)).toEqual(now)
        expect(findings(now, catalog, TODAY).filter((f) => f.severity === 'critical').map((f) => f.title)).toEqual([])
      }
    })

    it('is written for a client to read', () => {
      const texts = [...offers.flatMap((o) => [o.title, o.pitch, o.disruption, ...o.gains, ...o.tradeoffs, ...o.alternatives, ...o.prerequisites.map((p) => p.text)]), ...before.flatMap((f) => [f.title, f.consequence, f.question ?? '', ...f.evidence.map((e) => e.note)])]
      for (const t of texts) {
        expect(t).not.toMatch(/undefined|NaN|\[object|null\b|\bInfinity/)
        expect(t).not.toMatch(/ {2}| [,.;]|\.\.|,,|\(\)/)
        expect(t).not.toMatch(/world-class|best-in-class|seamless|cutting-edge|leverage|robust|unlock|empower|game.chang|revolution|[$€£]\d|—/i)
      }
      for (const o of offers) { expect(o.tradeoffs.length, o.id).toBeGreaterThan(0); expect(o.gains.length, o.id).toBeGreaterThan(0); expect(o.title.length, o.title).toBeLessThan(140) }
    })
  })
}
