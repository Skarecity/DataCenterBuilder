import { describe, expect, it } from 'vitest'
import { loadCatalog } from '@/catalog/node'
import { findings, issues, options, optionsInSteps, type Progress } from '@/engine/advice'
import { byId } from '@/engine/by-id'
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
    expect(tried.map((x) => x.done)).toEqual(tried.map((_, i) => i))
    expect(tried.length).toBe(tried[0]!.of)
    const plain = (l: unknown) => JSON.parse(JSON.stringify(l))
    expect(plain(s.value)).toEqual(plain(options({ ...e, name: 'Asked in one go' }, c, today)))
  })
  it('lists the issues without waiting for the proposals', () => {
    const e = sample('bank')
    expect(issues(e, c, today)).toEqual(findings(e, c, today).map(({ closes: _, ...f }) => f))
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
