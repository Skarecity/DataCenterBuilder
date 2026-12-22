import { describe, expect, it } from 'vitest'
import { facilities } from '@/engine/facilities'
import { bodyCatalog, emptyCatalog, envOf } from './layout-helpers'
import { northgate } from './fixtures'

const rack = { id: 'r', siteId: 's', name: 'Rack 1' }
const servers = (n: number, productId = 'srv') => Array.from({ length: n }, (_, i) => ({ id: `d${i}`, name: `SRV${i}`, siteId: 's', rackId: 'r', productId }))

describe('facilities', () => {
  it('adds up what it knows and names what it does not', () => {
    const c = bodyCatalog({ srv: { rackUnits: 2, typicalW: 500, maxW: 900, weightKg: 30 }, only: { rackUnits: 1, maxW: 300 } })
    const [f] = facilities(envOf({ racks: [rack], devices: [...servers(2), { id: 'm', name: 'MAXONLY', siteId: 's', rackId: 'r', productId: 'only' }, { id: 'x', name: 'MYSTERY', siteId: 's', rackId: 'r', label: 'grey box' }] }), c)
    expect(f).toMatchObject({ siteId: 's', rackUnitsUsed: 7, rackUnitsTotal: 42, watts: 1300, btuPerHour: 4436, kg: 60, unknownPower: ['MYSTERY'], unknownWeight: ['MAXONLY', 'MYSTERY'] })
    expect(f!.racks[0]).toMatchObject({ rackId: 'r', units: 7, watts: 1300, kg: 60, warnings: [] })
  })
  it('reports clean numbers', () => {
    const [f] = facilities(envOf({ racks: [rack], devices: servers(3) }), bodyCatalog({ srv: { rackUnits: 1, typicalW: 100.4, weightKg: 17.06 } }))
    expect(f).toMatchObject({ kg: 51.2, watts: 301 })
    expect(f!.racks[0]).toMatchObject({ kg: 51.2, watts: 301 })
  })
  it('lists every device as unknown when the catalog is empty, rather than reporting a clean zero', () => {
    const f = facilities(northgate(), emptyCatalog())
    expect(f.map((x) => x.siteId)).toEqual(['hq', 'dr'])
    expect(f[0]!.unknownPower).toHaveLength(11)
    expect(f[1]!.unknownPower).toEqual(['OLD-S814'])
    expect(f[1]!.rackUnitsTotal).toBe(42) // the rack it is assumed to stand in
  })
  it('counts floor-standing machines at the site but in no rack', () => {
    const [f] = facilities(envOf({ devices: [{ id: 'z', name: 'Z16', siteId: 's', productId: 'ibm-z16' }] }), bodyCatalog({ 'ibm-z16': { category: 'mainframe', floorStanding: true, typicalW: 8000, weightKg: 1500 } }))
    expect(f).toMatchObject({ watts: 8000, kg: 1500, rackUnitsUsed: 0, rackUnitsTotal: 0, racks: [] })
  })
  it('does not put a mainframe\'s weight and heat in the rack the client named for it', () => {
    const [f] = facilities(envOf({ racks: [rack], devices: [{ id: 'z', name: 'Z16', siteId: 's', productId: 'ibm-z16', rackId: 'r' }] }), bodyCatalog({ 'ibm-z16': { category: 'mainframe', floorStanding: true, typicalW: 20000, weightKg: 1500 } }))
    expect(f).toMatchObject({ watts: 20000, rackUnitsTotal: 0, racks: [] })
  })
  it('warns on heat and weight, using the catalog limits when present', () => {
    const c = { srv: { rackUnits: 2, typicalW: 1000, weightKg: 60 } }
    const env = envOf({ racks: [rack], devices: servers(17) })
    const w = facilities(env, bodyCatalog(c))[0]!.racks[0]!.warnings
    expect(w).toHaveLength(2)
    expect(w[0]).toMatch(/17 kW.*15 kW/)
    expect(w[1]).toMatch(/1,020 kg.*1,000 kg/)
    expect(facilities(env, bodyCatalog(c, { 'rack-air-cooled-kw': 20, 'rack-static-load-kg': 1200 }))[0]!.racks[0]!.warnings).toEqual([])
  })
  it('warns when two supplies share one feed', () => {
    const c = bodyCatalog({ srv: { rackUnits: 2, powerSupplies: '2 x 1600 W, 1+1' } })
    const at = (powerFeeds: number) => facilities(envOf({ sites: [{ id: 's', name: 'M', role: 'production', powerFeeds }], racks: [rack], devices: servers(2) }), c)[0]!.racks[0]!.warnings
    expect(at(2)).toEqual([])
    expect(at(1)).toHaveLength(1)
    expect(at(1)[0]).toMatch(/SRV0 and SRV1/)
  })
  it('warns when a Power server sits higher than IBM supports', () => {
    const at = (u: number, productId = 'ibm-power-s1024') => facilities(envOf({ racks: [rack], devices: [{ id: 'p', name: 'PROD', siteId: 's', rackId: 'r', u, productId }] }), bodyCatalog({ 'ibm-power-s1024': { rackUnits: 4 }, srv: { rackUnits: 2 } }))[0]!.racks[0]!.warnings
    expect(at(33)).toEqual(['PROD starts at U33. IBM does not support this server above U29, so it should move down.'])
    expect(at(29)).toEqual([])
    expect(at(33, 'srv')).toEqual([])
  })
  it('does not count UPS, cooling or patch panels as unknown load', () => {
    const [f] = facilities(envOf({ devices: [{ id: 'u', name: 'UPS1', siteId: 's', productId: 'generic-ups', category: 'power' }, { id: 'c', name: 'CRAC1', siteId: 's', productId: 'generic-crac', category: 'cooling' }, { id: 'p', name: 'PATCH', siteId: 's', productId: 'generic-patch-panel' }] }), emptyCatalog())
    expect(f!.unknownPower).toEqual([])
  })
  it('leaves cloud sites out: their building is not the client\'s', () => {
    expect(facilities(envOf({ sites: [{ id: 's', name: 'M', role: 'production' }, { id: 'c', name: 'Cloud', role: 'cloud', kind: 'cloud' }] }), emptyCatalog()).map((x) => x.siteId)).toEqual(['s'])
  })
})
