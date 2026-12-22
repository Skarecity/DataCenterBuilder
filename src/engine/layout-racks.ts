import type { Catalog } from '@/catalog/load'
import type { LimitId } from '@/catalog/registry'
import type { Device, Environment, Rack, Site } from '@/model/environment'
import type { ModelKey } from './model-keys'
import { buildingRole, loadOf, modelFor } from './models'
import { byId } from './by-id'

/** Limits used when research has not supplied one. */
export const HEAT_KW: [LimitId, number] = ['rack-air-cooled-kw', 15]
export const LOAD_KG: [LimitId, number] = ['rack-static-load-kg', 1000]

export const isCloud = (site: Site) => site.kind === 'cloud' || site.role === 'cloud'
/** Hangs on a rack instead of taking rack units. */
export const isAccessory = (key: string) => key === 'rack-pdu' || key === 'rear-door-cooler'

export function groupBy<T>(list: T[], key: (item: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>()
  for (const x of list) { const k = key(x), has = out.get(k); if (has) has.push(x); else out.set(k, [x]) }
  return out
}

/**
 * What each rack holds. A client may name a rack for a machine that is its own cabinet, such as a mainframe; that
 * machine stands on the floor, and a rack that exists only as its name is left out.
 */
export function rackContents(env: Environment, catalog: Catalog): Map<string, Device[]> {
  const out = new Map(env.racks.map((r) => [r.id, [] as Device[]])), cabinets = new Set<string>()
  for (const d of env.devices) {
    if (!d.rackId || !out.has(d.rackId)) continue
    const m = modelFor(d, catalog)
    if (m.rackUnits > 0 || isAccessory(m.key)) out.get(d.rackId)!.push(d)
    else cabinets.add(d.rackId)
  }
  for (const id of cabinets) if (!out.get(id)!.length) out.delete(id)
  return out
}

interface Item { id: string; units: number; zone: 'top' | 'eye' | 'stack'; server: boolean; order: number[]; kg: number; watts: number }
interface Bay { rack: Rack; fixed: { id: string; u: number; units: number }[]; floating: Item[]; spots: Map<string, number>; free: number; kg: number; watts: number }

/**
 * Gives every rackable device a rack and a unit. What the client stated is kept; what this fills in is marked
 * as assumed. Running it again changes nothing.
 */
export function completeRacks(env: Environment, catalog: Catalog): Environment {
  const maxKg = catalog.limit(...LOAD_KG), maxW = catalog.limit(...HEAT_KW) * 1000
  const added: Rack[] = [], changed = new Map<string, Device>()
  const bySite = groupBy(env.devices, (d) => d.siteId), ids = new Set(env.racks.map((r) => r.id))

  for (const site of env.sites) {
    if (isCloud(site)) continue
    const devices = bySite.get(site.id) ?? []
    const bays = env.racks.filter((r) => r.siteId === site.id).map((r) => newBay(r))
    const names = new Set(bays.map((b) => b.rack.name))
    const addBay = (units: number) => {
      let i = bays.length + 1
      while (names.has(`Rack ${i}`) || ids.has(`rack-${site.id}-${i}`)) i++
      const name = `Rack ${i}`, rack: Rack = { id: `rack-${site.id}-${i}`, siteId: site.id, name, units: Math.max(42, units), assumed: [{ field: 'rack', value: name, why: 'Added to hold equipment that the inventory did not place, or that did not fit where it was placed.' }] }
      names.add(name); ids.add(rack.id); added.push(rack)
      const bay = newBay(rack)
      bays.push(bay)
      return bay
    }
    const settle = (d: Device, field: 'rackId' | 'u', value: string, why: string) => {
      const now = changed.get(d.id) ?? d
      changed.set(d.id, { ...now, [field]: field === 'u' ? Number(value) : value, assumed: [...now.assumed.filter((a) => a.field !== field), { field, value: field === 'u' ? value : bays.find((b) => b.rack.id === value)!.rack.name, why }] })
    }

    const items = new Map<string, Item>(), accessories: Device[] = [], homeless: [Device, string][] = [], noUnit: [Device, Bay][] = [], unitOnly: Device[] = []
    const reason = new Map<string, string>() // why a stated unit was not used
    devices.forEach((d, i) => {
      const m = modelFor(d, catalog)
      if (isAccessory(m.key)) return void accessories.push(d)
      if (m.rackUnits === 0) return
      const item = itemFor(d, m.key, m.rackUnits, i, catalog)
      items.set(d.id, item)
      const bay = bays.find((b) => b.rack.id === d.rackId)
      if (!bay) return void (d.u ? unitOnly.push(d) : homeless.push([d, 'The inventory does not say which rack it is in.']))
      if (d.u && fix(bay, item, d.u)) return
      if (d.u) reason.set(d.id, d.u + item.units - 1 > bay.rack.units ? `U${d.u} does not leave room for ${item.units}U in this rack.` : `U${d.u} is already taken by another device.`)
      noUnit.push([d, bay])
    })
    for (const d of unitOnly) {
      const item = items.get(d.id)!
      const bay = bays.find((b) => fix(b, item, d.u!)) ?? addBay(d.u! + item.units - 1)
      if (!bay.fixed.some((f) => f.id === d.id)) fix(bay, item, d.u!)
      settle(d, 'rackId', bay.rack.id, 'The inventory gives a rack unit but not which rack.')
    }
    // the client says it is in this rack, so weight and heat are not a reason to move it
    for (const [d, bay] of noUnit) if (!float(bay, items.get(d.id)!)) homeless.push([d, `${bay.rack.name} is full, so it is shown in another rack.`])
    for (const [d, why] of homeless) {
      const item = items.get(d.id)!
      const fits = (b: Bay) => (b.kg + item.kg <= maxKg && b.watts + item.watts <= maxW) || (b.kg === 0 && b.watts === 0)
      const bay = bays.find((b) => fits(b) && float(b, item)) ?? addBay(item.units)
      if (!bay.floating.includes(item)) float(bay, item)
      settle(d, 'rackId', bay.rack.id, why)
    }
    for (const bay of bays) for (const item of bay.floating) {
      const d = byId(devices, item.id)!
      settle(d, 'u', String(bay.spots.get(item.id)), reason.get(d.id) ?? 'Position not given. Placed by the usual practice: heavy equipment low, network at the top.')
    }
    for (const d of accessories) if (!bays.some((b) => b.rack.id === d.rackId)) {
      const used = (b: Bay) => accessories.filter((x) => (changed.get(x.id) ?? x).rackId === b.rack.id).length
      settle(d, 'rackId', (bays.toSorted((a, b) => used(a) - used(b))[0] ?? addBay(0)).rack.id, 'The inventory does not say which rack it is on.')
    }
  }
  return { ...env, racks: [...env.racks, ...added], devices: env.devices.map((d) => changed.get(d.id) ?? d) }
}

const newBay = (rack: Rack): Bay => ({ rack, fixed: [], floating: [], spots: new Map(), free: rack.units, kg: 0, watts: 0 })

function count(bay: Bay, item: Item) { bay.free -= item.units; bay.kg += item.kg; bay.watts += item.watts }

/** Holds a device at a stated unit. False when the space is not there. */
function fix(bay: Bay, item: Item, u: number): boolean {
  if (u + item.units - 1 > bay.rack.units || bay.fixed.some((f) => u < f.u + f.units && f.u < u + item.units)) return false
  bay.fixed.push({ id: item.id, u, units: item.units })
  count(bay, item)
  return true
}

/** Adds a device wherever it fits, moving only devices that have no stated unit. False when it does not fit. */
function float(bay: Bay, item: Item): boolean {
  if (item.units > bay.free) return false
  const spots = pack(bay.rack.units, bay.fixed, [...bay.floating, item])
  if (!spots) return false
  bay.spots = spots
  bay.floating.push(item)
  count(bay, item)
  return true
}

const TOP: [RegExp, number][] = [[/^patch/, 0], [/^optical/, 1], [/^router/, 2], [/^firewall/, 3], [/^load/, 4], [/^lan-/, 5], [/^san-(switch|extension)/, 6]]
const STORAGE = /^(flash|array|svc|storage-node|tape|backup|virtual-tape|nvme|pcie|sas)/
const SERVER = /^(power|x86|blade|gpu)/

function itemFor(d: Device, key: ModelKey, units: number, index: number, catalog: Catalog): Item {
  const load = loadOf(d, catalog)
  const isUps = buildingRole(d, catalog) === 'power'
  const kg = load.kg ?? units * (isUps ? 30 : STORAGE.test(key) ? 16 : 11) // a guess for stacking order only, never reported
  const heft = kg >= 60 ? 0 : kg >= 20 ? 1 : 2
  const top = TOP.find(([re]) => re.test(key))?.[1]
  const group = isUps ? 0 : STORAGE.test(key) ? 1 : SERVER.test(key) ? 2 : 3
  return {
    id: d.id, units, kg: load.kg ?? 0, watts: load.watts ?? 0, server: group === 2 && heft > 0,
    zone: top !== undefined ? 'top' : key.startsWith('kvm') ? 'eye' : 'stack',
    order: top !== undefined ? [top, index] : [isUps ? 0 : 1, heft, group, -kg, index],
  }
}
const byOrder = (a: Item, b: Item) => { for (let i = 0; i < a.order.length; i++) { const d = a.order[i]! - (b.order[i] ?? 0); if (d) return d } return 0 }

/** Units for the devices that have none: network from the top down, everything else from the floor up, heaviest first. */
function pack(units: number, fixed: Bay['fixed'], items: Item[]): Map<string, number> | null {
  const sorted = items.toSorted(byOrder)
  const attempt = (serversFrom: number, ordered: boolean) => {
    const taken = new Uint8Array(units + 2), spots = new Map<string, number>()
    const fits = (u: number, n: number) => { if (u < 1 || u + n - 1 > units) return false; for (let i = u; i < u + n; i++) if (taken[i]) return false; return true }
    const take = (id: string, u: number, n: number) => { taken.fill(1, u, u + n); spots.set(id, u) }
    for (const f of fixed) taken.fill(1, f.u, f.u + f.units)
    let cursor = 1
    for (const i of ordered ? [...sorted.filter((x) => x.zone === 'top'), ...sorted.filter((x) => x.zone === 'eye'), ...sorted.filter((x) => x.zone === 'stack')] : sorted.toSorted((a, b) => b.units - a.units)) {
      let u = 0
      if (ordered && i.zone === 'top') { for (u = units - i.units + 1; u > 0 && !fits(u, i.units);) u-- }
      else if (ordered && i.zone === 'eye') {
        const eye = Math.round(units * 0.7)
        for (let k = 0; k <= units && !u; k++) u = fits(eye + k, i.units) ? eye + k : fits(eye - k, i.units) ? eye - k : 0
      } else {
        const from = !ordered ? 1 : i.server ? Math.max(cursor, serversFrom) : cursor
        for (let x = from; x + i.units - 1 <= units && !u; x++) if (fits(x, i.units)) u = x
        if (u) cursor = u + i.units
      }
      if (!u) return null
      take(i.id, u, i.units)
    }
    return spots
  }
  return attempt(Math.round(units / 3), true) ?? attempt(1, true) ?? attempt(1, false)
}
