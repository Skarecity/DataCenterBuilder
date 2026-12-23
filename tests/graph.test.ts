import { describe, expect, it } from 'vitest'
import { categoryOf, crossing, graph } from '@/engine/graph'
import { northgate } from './fixtures'
import { edit, harbor } from './flows-fixtures'

const ids = (p: { id: string }[] | null) => p?.map((l) => l.id) ?? null

describe('graph', () => {
  it('finds a route through each fabric', () => {
    const g = graph(northgate())
    expect(ids(g.path('p9', 'fs', ['san'], 'A'))).toEqual(['l1', 'l3'])
    expect(ids(g.path('p9', 'fs', ['san'], 'B'))).toEqual(['l2', 'l4'])
    expect(g.routes('p9', 'fs', ['san']).map(ids)).toEqual([['l1', 'l3'], ['l2', 'l4']])
  })
  it('removes failed devices and links', () => {
    expect(ids(graph(northgate(), new Set(['swa'])).path('p9', 'fs', ['san']))).toEqual(['l2', 'l4'])
    expect(graph(northgate(), new Set(['swa', 'l4'])).path('p9', 'fs', ['san'])).toBeNull()
    expect(graph(northgate(), new Set(['fs'])).path('p9', 'fs', ['san'])).toBeNull()
  })
  it('never routes through a server or an array, because they do not forward frames', () => {
    // Without the rule, p9 would reach the array through SAN-B, ESX01 and SAN-A.
    expect(graph(northgate(), new Set(['l1', 'l4'])).path('p9', 'fs', ['san'])).toBeNull()
  })
  it('stays on links of the purposes asked for', () => {
    expect(graph(northgate()).path('p9', 'tape', ['san'])).toBeNull()
    expect(ids(graph(northgate()).path('p9', 'tape', ['san', 'backup']))).toEqual(['l1', 'l5'])
  })
  it('copes with cycles, devices with no links and unknown ids', () => {
    const e = edit((x) => { x.links!.push({ id: 'i1', a: 'swa', b: 'swb', kind: 'fc', purpose: 'isl' }, { id: 'i2', a: 'swb', b: 'swa', kind: 'fc', purpose: 'isl' }, { id: 'self', a: 'swa', b: 'swa', kind: 'fc', purpose: 'isl' }) })
    expect(ids(graph(e).path('p9', 'fs', ['san', 'isl']))).toEqual(['l1', 'l3'])
    expect(graph(e).path('p8', 'fs', ['san', 'lan', 'isl'])).toBeNull()
    expect(graph(e).path('nope', 'fs', ['san'])).toBeNull()
    expect(graph(e).path('p9', 'p9', ['san'])).toEqual([])
  })
  it('works out what a device is without the catalog', () => {
    const e = northgate(), cat = (id: string) => categoryOf(e.devices.find((d) => d.id === id)!)
    expect(['p9', 'fs', 'swa', 'hmc', 'tape', 'core', 'fw', 'esx1', 'unity'].map(cat)).toEqual(
      ['server', 'storage-array', 'san-switch', 'management-console', 'tape-library', 'lan-switch', 'firewall', 'server', 'storage-array'])
  })
  it('takes distance from the link, then from the sites, and says when neither is known', () => {
    const h = harbor(), wan = h.links.find((l) => l.id === 'wan')!
    expect(crossing(h, wan)).toEqual({ km: 40, from: 'link' })
    expect(crossing(h, { ...wan, distanceKm: undefined })).toEqual({ km: 40, from: 'site' })
    expect(crossing(h, { ...wan, rttMs: 1.1 })).toEqual({ km: 40, rttMs: 1.1, from: 'link' })
    const u = harbor((x) => { delete x.sites[1]!.distanceKm; delete x.links!.find((l) => l.id === 'wan')!.distanceKm })
    expect(crossing(u, u.links.find((l) => l.id === 'wan')!)).toEqual({ from: 'unknown' })
    expect(crossing(h, h.links[0]!)).toBeNull()
  })
})
