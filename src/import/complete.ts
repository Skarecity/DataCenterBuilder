import type { Catalog } from '@/catalog/load'
import type { Environment, Link } from '@/model/environment'
import { Draft, siteWords } from './draft'
import { cableLan, cableSan, cableSites } from './finish/cabling'
import { attachStorage } from './finish/storage'
import type { DDevice, DPartition, DSite } from './types'

/** A circuit whose ends are buildings, or a machine and a building. */
export type Circuit = Partial<Omit<Link, 'a' | 'b'>> & { a: string; b: string }

const SWITCH = new Set(['san-switch', 'san-director', 'san-extension', 'lan-switch', 'router', 'firewall', 'load-balancer', 'wan-optical'])

/**
 * An assistant writes down what the text says. Which array a server uses and how machines are cabled follows the same rules
 * here as for notes read without one, so both ways lead to the same picture. A path the answer gives is never doubled.
 */
export function complete(env: Environment, catalog: Catalog, circuits: Circuit[] = []): { env: Environment; asks: string[] } {
  const d = new Draft(catalog), idOf = new Map<object, string>(), sites = new Map<string, DSite>(), devices = new Map<string, DDevice>(), parts = new Map<string, DPartition>()
  for (const s of env.sites) { const made: DSite = { ...s, powerFeeds: s.powerFeeds as 1 | 2, what: 'site', aka: new Set(siteWords(s.name)), named: true, roleSaid: true }; sites.set(s.id, made); d.sites.push(made); idOf.set(made, s.id) }
  for (const { rackId: _, siteId, ...x } of env.devices) { const made: DDevice = { ...x, what: 'device', named: true, site: sites.get(siteId) }; devices.set(x.id, made); d.devices.push(made); idOf.set(made, x.id) }
  for (const { deviceId, storage, ...p } of env.partitions) {
    const made: DPartition = { ...p, what: 'partition', named: true, device: devices.get(deviceId), storage: storage.map(({ deviceId: on, ...a }) => ({ ...a, device: devices.get(on)! })) }
    parts.set(p.id, made); d.partitions.push(made)
  }
  for (const { a, b, ...l } of env.links) d.links.push({ ...l, what: 'link', a: devices.get(a)!, b: devices.get(b)! })
  for (const { scope, fromDeviceId, toDeviceId, toSiteId, ...p } of env.protections) d.protections.push({ ...p, what: 'protection', from: devices.get(fromDeviceId ?? ''), to: devices.get(toDeviceId ?? ''), toSite: sites.get(toSiteId ?? ''),
    reach: d.reach({ partitions: scope.partitionIds.map((x) => parts.get(x)!), devices: scope.deviceIds.map((x) => devices.get(x)!), said: true }) })
  const home = (end: string) => sites.get(end) ?? devices.get(end)?.site
  for (const c of circuits) {
    const ends = [home(c.a), home(c.b)].filter((s) => !!s)
    if (ends.length === 2 && ends[0] !== ends[1]) d.circuits.push({ kind: c.kind ?? 'wan', speedGb: c.speedGb, distanceKm: c.distanceKm, rttMs: c.rttMs, count: c.count, encrypted: c.encrypted, sites: ends, cloud: ends.some((s) => s.kind === 'cloud'), origin: c.origin ?? '', line: 1 })
  }

  const given = d.links.map((l) => ({ ends: [l.a, l.b], purpose: l.purpose })), main = d.home ?? d.sites[0]!
  attachStorage(d); cableSan(d); cableLan(d); cableSites(d, main)

  /** The answer already says how this machine is connected, so nothing is added to it. */
  const settled = (x: DDevice, purpose: Link['purpose']) => !SWITCH.has(d.categoryOf(x) ?? '') && given.some((g) => g.purpose === purpose && g.ends.includes(x))
  const added = d.links.slice(given.length).filter((l) => !settled(l.a, l.purpose) && !settled(l.b, l.purpose))
  const taken = new Set([env.sites, env.racks, env.devices, env.partitions, env.workloads, env.links, env.protections, env.software].flatMap((list) => list.map((x) => x.id)))
  const name = (from: string) => { const base = from.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'item'; let id = base; for (let i = 2; taken.has(id); i++) id = `${base}-${i}`; taken.add(id); return id }
  const more = d.devices.filter((x) => !idOf.has(x) && added.some((l) => l.a === x || l.b === x))
  for (const x of more) idOf.set(x, name(x.name))
  return {
    env: {
      ...env,
      devices: [...env.devices, ...more.map((x) => ({ id: idOf.get(x)!, name: x.name, siteId: idOf.get(x.site!)!, ...(x.productId ? { productId: x.productId } : { label: x.label, category: x.category }), config: {}, assumed: x.assumed }))],
      partitions: env.partitions.map((p) => ({ ...p, storage: parts.get(p.id)!.storage.map(({ device, ...a }) => ({ ...a, deviceId: idOf.get(device)! })) })),
      links: [...env.links, ...added.map(({ what: _, a, b, line: _l, ...l }) => ({ ...(JSON.parse(JSON.stringify(l)) as typeof l), id: name(`${a.name} ${b.name}`), a: idOf.get(a)!, b: idOf.get(b)!, count: Math.max(1, Math.round(l.count ?? 1)) }))],
    },
    asks: [...d.doubts].sort((a, b) => a.rank - b.rank).map((x) => x.text),
  }
}
