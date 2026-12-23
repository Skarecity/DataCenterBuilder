import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { loadCatalog } from '@/catalog/node'
import { findings, issues, options, optionsInSteps, type Progress } from '@/engine/advice'
import { byId } from '@/engine/by-id'
import { drill, type Fault } from '@/engine/drills'
import { contextFor, raise } from '@/engine/findings'
import { graph } from '@/engine/graph'
import { importText } from '@/import'
import { buildScene } from '@/engine/layout'
import { nominalManifest } from '@/engine/models'
import type { Environment } from '@/model/environment'
import { SAMPLES } from '@/samples'
import { envOf } from './layout-helpers'

const c = loadCatalog(), today = '2026-12-22'
const sample = (id: string): Environment => importText(SAMPLES.find((s) => s.id === id)!.text, c).env

describe('finding things by id', () => {
  it('gives the same as walking the list, also when the list was edited in place', () => {
    const list = [{ id: 'a', n: 1 }, { id: 'b', n: 2 }, { id: 'a', n: 3 }]
    expect(byId(list, 'a')?.n).toBe(1)
    expect(byId(list, 'x')).toBeUndefined()
    expect(byId(list, undefined)).toBeUndefined()
    list[1] = { id: 'c', n: 4 }; list.push({ id: 'd', n: 5 })
    expect([byId(list, 'b'), byId(list, 'c')?.n, byId(list, 'd')?.n]).toEqual([undefined, 4, 5])
  })
})

describe('proposals one step at a time', () => {
  it('ends with the same proposals, and counts up to the number of ideas', () => {
    const e = { ...sample('freight'), name: 'Not asked before' }, seen: Progress[] = [], steps = optionsInSteps(e, c, today)
    let s = steps.next(); while (!s.done) { seen.push(s.value); s = steps.next() }
    const looking = seen.filter((x) => !x.of), tried = seen.filter((x) => x.of) // first the findings, whose number of ideas is not known yet
    expect(seen).toEqual([...looking, ...tried])
    // several steps for each idea, so that no single one holds up the page
    expect([...new Set(tried.map((x) => x.done))]).toEqual(Array.from({ length: Math.max(...tried.map((x) => x.done)) + 1 }, (_, i) => i))
    expect(tried.length).toBeGreaterThan(tried[0]!.of)
    expect(tried.at(-1)!.done).toBeLessThan(tried[0]!.of)
    const plain = (l: unknown) => JSON.parse(JSON.stringify(l))
    expect(plain(s.value)).toEqual(plain(options({ ...e, name: 'Asked in one go' }, c, today)))
  })
  it('lists the issues without waiting for the proposals', () => {
    const e = sample('bank')
    expect(issues(e, c, today)).toEqual(findings(e, c, today).map(({ closes: _, ...f }) => f))
  })
})

describe('short cuts that large clients need', () => {
  it.each(SAMPLES.map((s) => s.id))('%s: the quick drill agrees with the full one on what stops and how it comes back', (id) => {
    const e = sample(id), told = (w: ReturnType<typeof drill>['workloads'][number]) => ({ ...w, lostRedundancy: [], cause: w.status === 'degraded' || w.status === 'unaffected' ? '' : w.cause, status: w.status === 'degraded' ? 'unaffected' : w.status, usersCutOff: w.usersCutOff === 'remote' ? undefined : w.usersCutOff, mayStop: undefined, cablingAssumed: w.status === 'degraded' ? undefined : w.cablingAssumed })
    const faults: Fault[] = [...e.devices.map((d) => ({ kind: 'device' as const, id: d.id })), ...e.sites.flatMap((s) => [{ kind: 'site' as const, id: s.id }, { kind: 'power-feed' as const, id: s.id }]), ...e.partitions.map((p) => ({ kind: 'partition' as const, id: p.id })), ...e.links.map((l) => ({ kind: 'link' as const, id: l.id })), { kind: 'fabric', id: 'A' }, { kind: 'ransomware', dwellDays: 21 }]
    for (const f of faults) expect(drill(e, c, [f], undefined, true).workloads.map(told), JSON.stringify(f)).toEqual(drill(e, c, [f]).workloads.map(told))
  })
  it('each kind of finding comes from one rule, so only the rules with something open have to be asked again', () => {
    const by = new Map<string, Set<string>>()
    for (const s of SAMPLES) for (const f of raise(contextFor(sample(s.id), c, today))) by.set(f.ruleId, (by.get(f.ruleId) ?? new Set()).add(f.by))
    expect([...by].filter(([, rules]) => rules.size > 1)).toEqual([])
    const ids = ['availability', 'cyber', 'recovery', 'support', 'surroundings'].flatMap((n) => [...new Set([...readFileSync(`src/engine/findings/${n}.ts`, 'utf8').matchAll(/\bid: [`']([a-z]+(?:-[a-z]+)+)[`':]/g)].map((m) => m[1]!))])
    expect(ids.length).toBeGreaterThan(30)
    expect(ids.filter((x, i) => ids.indexOf(x) !== i)).toEqual([])
  })
  it('losing a machine nobody is connected through leaves the network as it was', () => {
    const e = sample('bank'), g = graph(e, undefined, c), server = e.devices.find((d) => !g.forwards(d.id) && e.links.some((l) => l.a === d.id || l.b === d.id))!, box = e.devices.find((d) => g.forwards(d.id))!
    const near = (x: string) => e.links.find((l) => l.a === x || l.b === x)!, other = near(box.id).a === box.id ? near(box.id).b : near(box.id).a
    expect(g.without(new Set([server.id])).path(near(server.id).a, near(server.id).b, [near(server.id).purpose])).toBeNull()
    expect(g.without(new Set([box.id])).reach(other, [near(box.id).purpose]).has(box.id)).toBe(false)
    for (const d of e.devices) for (const failed of [server.id, box.id]) expect([...g.without(new Set([failed])).reach(d.id, ['lan', 'san'])]).toEqual([...graph(e, new Set([failed]), c).reach(d.id, ['lan', 'san'])])
  })
})

describe('a client with many sites', () => {
  const many = (n: number) => buildScene(envOf({
    name: 'Many',
    sites: Array.from({ length: n }, (_, i) => ({ id: `s${i}`, name: `Site ${i}`, role: i ? 'dr' : 'production', generator: i % 3 === 0 })),
    devices: Array.from({ length: n }, (_, i) => ({ id: `r${i}`, name: `R${i}`, siteId: `s${i}`, productId: 'cisco-catalyst-9300' })),
    links: Array.from({ length: n - 1 }, (_, i) => ({ id: `l${i}`, a: 'r0', b: `r${i + 1}`, kind: 'wan', purpose: 'wan', count: 1 })),
  }), c, nominalManifest())
  const boxes = (s: ReturnType<typeof many>) => s.sites.map((x) => ({ id: x.siteId, x0: x.origin[0] - x.size[0] / 2, x1: x.origin[0] + x.size[0] / 2, z0: x.origin[2] - x.size[2] / 2, z1: x.origin[2] + x.size[2] / 2 }))
  it('keeps a handful in one line', () => { expect(new Set(boxes(many(5)).map((b) => (b.z0 + b.z1) / 2)).size).toBe(1) })
  it.each([6, 17, 60])('stands %i sites in rows that fit a screen, production in front, none on top of another', (n) => {
    const s = many(n), b = boxes(s), wide = Math.max(...b.map((x) => x.x1)) - Math.min(...b.map((x) => x.x0)), deep = Math.max(...b.map((x) => x.z1)) - Math.min(...b.map((x) => x.z0))
    expect(s.sites).toHaveLength(n)
    expect(wide / deep).toBeLessThan(4)
    expect(b[0]!.z1).toBeCloseTo(Math.max(...b.map((x) => x.z1)), 1)
    for (const p of b) for (const q of b) if (p.id < q.id) expect(p.x1 < q.x0 || q.x1 < p.x0 || p.z1 < q.z0 || q.z1 < p.z0, `${p.id} and ${q.id}`).toBe(true)
  })
  it('leads the lines between sites around the rooms, not through them', () => {
    const s = many(17), b = boxes(s), site = new Map(s.devices.map((d) => [d.deviceId, d.siteId]))
    expect(s.cables.length).toBe(16)
    for (const cable of s.cables) for (let i = 1; i < cable.points.length; i++) for (const t of [0.1, 0.3, 0.5, 0.7, 0.9]) {
      const [p, q] = [cable.points[i - 1]!, cable.points[i]!], x = p[0] + (q[0] - p[0]) * t, z = p[2] + (q[2] - p[2]) * t
      const hit = b.find((r) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1)
      if (hit) expect([site.get(cable.fromDeviceId), site.get(cable.toDeviceId)], cable.id).toContain(hit.id)
    }
  })
})
