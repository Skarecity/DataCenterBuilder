import { describe, expect, it } from 'vitest'
import { loadCatalog } from '@/catalog/node'
import { connection } from '@/engine/connect'
import { findings } from '@/engine/advice'
import { Environment, type Link } from '@/model/environment'
import { importText } from '@/import'
import { SAMPLES } from '@/samples'

const c = loadCatalog()
const env = (a: string, b: string, link: Partial<Link> = {}): Environment => Environment.parse({
  schema: 1, name: 'Cables', software: [], racks: [], partitions: [], workloads: [], protections: [], sites: [{ id: 's', name: 'Main', role: 'production', kind: 'own' }],
  devices: [{ id: 'a', name: 'HOST', siteId: 's', productId: a, config: {} }, { id: 'b', name: 'SWITCH', siteId: 's', productId: b, config: {} }],
  links: [{ id: 'l', a: 'a', b: 'b', kind: 'fc', purpose: 'san', count: 1, ...link }],
})
const check = (a: string, b: string, link: Partial<Link> = {}, m?: number) => { const e = env(a, b, link); return connection(e, c, e.links[0]!, m) }

describe('a connection', () => {
  it('settles on the fastest speed both ends have', () => {
    expect(check('ibm-power-s1122', 'ibm-san24b-6')).toMatchObject({ shared: [4, 8, 16, 32], speed: 32, problems: [] })
    expect(check('ibm-flashsystem-7300', 'ibm-san48b-5')).toMatchObject({ shared: [8, 16], speed: 16 }) // a 32 Gb port also runs at 16 and 8
  })
  it('says when a stated speed is in neither list, and when nothing is shared', () => {
    expect(check('ibm-power-s1122', 'ibm-san48b-5', { speedGb: 32 }).problems).toEqual(['The library lists no 32 Gb port for SWITCH, only 2, 4, 8 or 16 Gb.'])
    expect(check('ibm-ts7650-protectier', 'ibm-san256b-8').problems).toEqual(['These two share no speed. HOST runs at 1, 2, 4 or 8 Gb, SWITCH at 16, 32, 64 or 128 Gb.'])
    expect(check('ibm-ts7650-protectier', 'ibm-san24b-6').problems).toEqual([])
  })
  it('knows how far the usual optics reach', () => {
    expect(check('ibm-power-s1122', 'ibm-san24b-6', {}, 12).cable).toMatch(/OM4 multimode fiber, which reach 100 m at 32 Gb.*about 12 m/)
    const long = check('ibm-power-s1122', 'ibm-san24b-6', {}, 140)
    expect(long.cable).toMatch(/^Longwave/); expect(long.problems[0]).toMatch(/reach 100 m over OM4 fiber, and this cable is about 140 m/)
    expect(check('ibm-power-s1122', 'ibm-san24b-6', { speedGb: 16 }, 110).problems).toEqual([])
  })
  it('counts the promises a long line needs', () => {
    expect(check('ibm-san64b-7', 'ibm-san64b-7', { purpose: 'isl', speedGb: 64, distanceKm: 10 }).cable).toMatch(/which reach 10 km.*about 326 buffer credits/)
    expect(check('ibm-san64b-7', 'ibm-san64b-7', { purpose: 'isl', speedGb: 32, distanceKm: 50 }).cable).toMatch(/Too far.*DWDM.*about 806 buffer credits/)
  })
  it('treats leased fiber between storage switches as Fibre Channel, and nothing else', () => {
    expect(check('ibm-san64b-7', 'ibm-san64b-7', { kind: 'dark-fibre', purpose: 'isl', distanceKm: 27 }).cable).toMatch(/Too far.*at 64 Gb, each end needs about 870/)
    expect(check('cisco-nexus-93180yc-fx3', 'cisco-nexus-93180yc-fx3', { kind: 'dark-fibre', purpose: 'isl', distanceKm: 27 }).cable).toBeUndefined()
  })
  it('does not promise that Ethernet ports agree on a speed', () => {
    expect(check('ibm-power-s1122', 'cisco-nexus-93180yc-fx3', { kind: 'eth', purpose: 'lan' })).not.toHaveProperty('speed')
    expect(check('ibm-power-s1122', 'cisco-nexus-93180yc-fx3', { kind: 'eth', purpose: 'lan', speedGb: 25 }).cable).toMatch(/same kind of plug/)
  })
  it('claims nothing about a machine it does not know', () => {
    expect(check('nothing', 'ibm-san24b-6')).toMatchObject({ a: [], shared: [], problems: [], sure: false })
    expect(findings(env('nothing', 'ibm-san24b-6'), c, '2026-12-22').some((f) => f.id === 'no-shared-speed')).toBe(false)
  })
})
describe('the finding', () => {
  it('asks when two ports can never talk to each other', () => {
    const old = findings(env('ibm-lto-9', 'ibm-san56b-8'), c, '2026-12-22').find((f) => f.id === 'no-shared-speed')
    expect(old).toMatchObject({ confidence: 'ask', severity: 'medium' })
    expect(findings(env('ibm-lto-9', 'ibm-san24b-6'), c, '2026-12-22').some((f) => f.id === 'no-shared-speed')).toBe(false)
  })
  it('is not raised by any sample client', () => {
    for (const s of SAMPLES) expect(findings(importText(s.text, c).env, c, '2026-12-22').filter((f) => f.id === 'no-shared-speed'), s.id).toEqual([])
  })
})
