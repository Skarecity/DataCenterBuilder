import type { Catalog } from '@/catalog/load'
import type { Device, Environment } from '@/model/environment'
import { completeRacks, HEAT_KW, isCloud, LOAD_KG, rackContents } from './layout-racks'
import { loadOf, modelFor } from './models'

export interface RackFacility { rackId: string; units: number; watts: number; kg: number; warnings: string[] }
export interface SiteFacility {
  siteId: string
  rackUnitsUsed: number; rackUnitsTotal: number
  /** Known load only. Partial whenever `unknownPower` is not empty; say so next to the number. */
  watts: number; btuPerHour: number; kg: number
  unknownPower: string[] // device names left out of watts
  unknownWeight: string[] // device names left out of kg
  warnings: string[] // about equipment that stands on the floor rather than in a rack
  racks: RackFacility[]
}

const BTU_PER_WATT_HOUR = 3.412
/** IBM does not support these server nodes above rack position 29, in any rack. Sourced in catalog/facility.json, generic-rack-42u. */
const LOW_ONLY = /^ibm-power-(s1014|s1022s?|s1024|e1080|e1180)$/, TOP_UNIT = 29
const n = (x: number) => Math.round(x).toLocaleString('en-US')
const kW = (watts: number) => `${+(watts / 1000).toFixed(1)} kW`
const list = (names: string[]) => (names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

/** Space, power, heat and weight for each site the client houses equipment in. Cloud sites are left out. */
export function facilities(input: Environment, catalog: Catalog): SiteFacility[] {
  const env = completeRacks(input, catalog)
  const contents = rackContents(env, catalog), racked = new Set([...contents.values()].flat())
  const maxKg = catalog.limit(...LOAD_KG), maxKw = catalog.limit(...HEAT_KW)
  return env.sites.filter((s) => !isCloud(s)).map((site) => {
    const devices = env.devices.filter((d) => d.siteId === site.id)
    const all = total(devices, catalog)
    const here = env.racks.filter((r) => r.siteId === site.id && contents.has(r.id))
    const racks = here.map((rack): RackFacility => {
      const inside = contents.get(rack.id)!, t = total(inside, catalog), warnings: string[] = []
      if (t.watts > maxKw * 1000) warnings.push(`Known heat load of ${kW(t.watts)} is above the ${n(maxKw)} kW that room air usually cools in one rack${missing(t.unknownPower, 'power')}.`)
      if (t.kg > maxKg) warnings.push(`Known equipment weight of ${n(t.kg)} kg is above the ${n(maxKg)} kg a standard rack carries${missing(t.unknownWeight, 'weight')}.`)
      for (const d of inside) if (LOW_ONLY.test(d.productId ?? '') && (d.u ?? 0) > TOP_UNIT) warnings.push(`${d.name} starts at U${d.u}. IBM does not support this server above U${TOP_UNIT}, so it should move down.`)
      if (site.powerFeeds === 1) warnings.push(...sharedFeed(inside, catalog))
      return { rackId: rack.id, units: inside.reduce((u, d) => u + (d.u ? modelFor(d, catalog).rackUnits : 0), 0), watts: t.watts, kg: t.kg, warnings }
    })
    return {
      siteId: site.id,
      rackUnitsUsed: racks.reduce((u, r) => u + r.units, 0),
      rackUnitsTotal: here.reduce((u, r) => u + r.units, 0),
      ...all, btuPerHour: Math.round(all.watts * BTU_PER_WATT_HOUR),
      warnings: site.powerFeeds === 1 ? sharedFeed(devices.filter((d) => !racked.has(d)), catalog) : [],
      racks,
    }
  })
}

function total(devices: Device[], catalog: Catalog) {
  const t = { watts: 0, kg: 0, unknownPower: [] as string[], unknownWeight: [] as string[] }
  for (const d of devices) {
    const load = loadOf(d, catalog)
    if (load.watts !== undefined) t.watts += load.watts
    else if (load.drawsPower) t.unknownPower.push(d.name)
    if (load.kg !== undefined) t.kg += load.kg
    else t.unknownWeight.push(d.name)
  }
  t.watts = Math.round(t.watts)
  t.kg = Math.round(t.kg * 10) / 10
  return t
}

const missing = (names: string[], what: string) => (names.length ? `, before counting ${names.length} device${names.length > 1 ? 's' : ''} with no ${what} figure` : '')

function sharedFeed(devices: Device[], catalog: Catalog): string[] {
  const dual = devices.filter((d) => hasTwoSupplies(d, catalog)).map((d) => d.name)
  if (!dual.length) return []
  return [`${list(dual)} ${dual.length > 1 ? 'have' : 'has'} redundant power supplies, but the site has a single power feed, so losing that feed still stops ${dual.length > 1 ? 'them' : 'it'}.`]
}

/** True only when the client or the catalog says so. "1 or 2" does not count. */
export function hasTwoSupplies(device: Device, catalog: Catalog): boolean {
  if (device.config.powerFeeds) return device.config.powerFeeds === 2
  const product = catalog.product(device.productId)
  const text = product?.physical?.powerSupplies ?? product?.components.find((c) => c.kind === 'psu')?.qty ?? ''
  const count = /^\s*(\d+)(?!\d)(?!\s*k?[wv]\b)/i.exec(text)?.[1]
  return count ? Number(count) >= 2 : /\b(redundant|dual|two|four|n\+1|2n|\d\+\d)\b/i.test(text)
}
