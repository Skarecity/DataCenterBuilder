import type { Catalog } from '@/catalog/load'
import type { Device, Environment, Link, Site } from '@/model/environment'
import { modelKey } from './model-keys'

/** Who is connected to whom, over what, once the failed parts are taken away. */

export type Purpose = Link['purpose']
export type Fabric = 'A' | 'B'

export interface Graph {
  /** Shortest surviving route, as the links in travel order. Empty when both ends are the same device. */
  path(a: string, b: string, purposes: readonly Purpose[], fabric?: Fabric): Link[] | null
  /** Routes that share no switch and no cable: the real measure of redundancy. */
  routes(a: string, b: string, purposes: readonly Purpose[]): Link[][]
  /** Every device that can be reached. */
  reach(a: string, purposes: readonly Purpose[]): Set<string>
}

export const LAN: readonly Purpose[] = ['lan', 'wan', 'cloud']
export const SAN: readonly Purpose[] = ['san', 'isl']

const byModel: [RegExp, string][] = [
  [/^(power|x86|blade|gpu|converged)/, 'server'], [/^z-frame/, 'mainframe'], [/^(flash|ds8|array|storage-node)/, 'storage-array'],
  [/^svc/, 'storage-virtualizer'], [/^tape/, 'tape-library'], [/^virtual-tape/, 'virtual-tape'], [/^backup-appliance/, 'backup-appliance'],
  [/^san-switch/, 'san-switch'], [/^san-director/, 'san-director'], [/^san-extension/, 'san-extension'], [/^lan-switch/, 'lan-switch'],
  [/^router/, 'router'], [/^firewall/, 'firewall'], [/^load-balancer/, 'load-balancer'], [/^optical/, 'wan-optical'],
  [/^hmc/, 'management-console'], [/drawer/, 'expansion'],
]
const byWord: [RegExp, string][] = [
  [/firewall|fortinet|fortigate|palo.?alto|\bfw\d*\b/i, 'firewall'], [/load.?balancer|big.?ip/i, 'load-balancer'],
  [/router|cisco-asr/i, 'router'], [/ciena|dwdm/i, 'wan-optical'], [/data.?domain|\bvtl\b/i, 'backup-appliance'],
  [/poweredge|proliant|cisco-ucs|lenovo-sr|nutanix|vxrail|superdome/i, 'server'],
  [/dell-unity|powerstore|alletra|primera|hitachi-vsp|netapp|flasharray/i, 'storage-array'],
]

/** Product category: from the catalog, then what the importer guessed, then the product id, then the name. */
export function categoryOf(d: Device, catalog?: Catalog): string | undefined {
  const known = catalog?.product(d.productId)?.category ?? d.category
  if (known) return known
  const key = modelKey(d.productId)
  return byModel.find(([re]) => re.test(key))?.[1] ?? byWord.find(([re]) => re.test(`${d.productId ?? ''} ${d.label ?? ''} ${d.name}`))?.[1]
}

/** Processor family, which decides where a partition can restart. */
export function archOf(d: Device, env?: Environment, catalog?: Catalog): 'power' | 'z' | 'x86' | undefined {
  const key = modelKey(d.productId)
  if (key.startsWith('power-')) return 'power'
  if (key.startsWith('z-frame')) return 'z'
  if (/^(x86|blade|gpu|converged)/.test(key)) return 'x86'
  const os = env?.partitions.filter((p) => p.deviceId === d.id).map((p) => p.osId) ?? []
  if (os.some((x) => x === 'ibm-i' || x === 'ibm-aix' || x === 'ibm-vios')) return 'power'
  if (os.includes('ibm-zos')) return 'z'
  return d.productId && categoryOf(d, catalog) === 'server' ? 'x86' : undefined
}

export const isStorage = (d: Device, catalog?: Catalog) => ['storage-array', 'storage-virtualizer', 'file-object-storage'].includes(categoryOf(d, catalog) ?? '')
export const isServer = (d: Device, catalog?: Catalog) => ['server', 'mainframe', 'cloud-compute'].includes(categoryOf(d, catalog) ?? '')

const FORWARDS = new Set(['san-switch', 'san-director', 'san-extension', 'lan-switch', 'router', 'firewall', 'load-balancer', 'wan-optical', 'cloud-network'])

/**
 * `failed` holds device ids and link ids. Pass the catalog when you have it: it decides which devices forward
 * traffic. Servers, arrays and tape libraries are always the end of a route, never a stop along it.
 */
export function graph(env: Environment, failed: Set<string> = new Set(), catalog?: Catalog): Graph {
  const alive = new Set(env.devices.filter((d) => !failed.has(d.id)).map((d) => d.id))
  const inUse = new Set([...env.partitions.flatMap((p) => [p.deviceId, ...p.storage.map((s) => s.deviceId)]), ...env.protections.flatMap((p) => [p.fromDeviceId, p.toDeviceId])])
  const forwards = new Set(env.devices.filter((d) => {
    const c = categoryOf(d, catalog)
    return c ? FORWARDS.has(c) : !inUse.has(d.id) // unknown box: treat as a switch unless something runs or is stored on it
  }).map((d) => d.id))
  const next = new Map<string, { link: Link; to: string }[]>()
  for (const link of env.links) {
    if (failed.has(link.id) || link.a === link.b || !alive.has(link.a) || !alive.has(link.b)) continue
    for (const [from, to] of [[link.a, link.b], [link.b, link.a]] as const) { const at = next.get(from); if (at) at.push({ link, to }); else next.set(from, [{ link, to }]) }
  }

  const search = (a: string, purposes: readonly Purpose[], fabric?: Fabric, avoid?: Set<string>) => {
    const came = new Map<string, { from: string; link: Link } | null>()
    if (!alive.has(a)) return came
    came.set(a, null)
    const queue = [a]
    for (let i = 0; i < queue.length; i++) {
      const at = queue[i]!
      if (at !== a && !forwards.has(at)) continue
      for (const { link, to } of next.get(at) ?? []) {
        if (came.has(to) || !purposes.includes(link.purpose) || avoid?.has(link.id) || avoid?.has(to)) continue
        if (fabric && link.fabric && link.fabric !== fabric) continue
        came.set(to, { from: at, link })
        queue.push(to)
      }
    }
    return came
  }
  const cache = new Map<string, ReturnType<typeof search>>()
  const tree = (a: string, purposes: readonly Purpose[], fabric?: Fabric) => {
    const key = `${a}|${purposes.join()}|${fabric ?? ''}`
    return cache.get(key) ?? cache.set(key, search(a, purposes, fabric)).get(key)!
  }
  const walk = (came: ReturnType<typeof search>, b: string): Link[] | null => {
    if (!came.has(b)) return null
    const out: Link[] = []
    for (let step = came.get(b); step; step = came.get(step.from)) out.unshift(step.link)
    return out
  }

  return {
    path: (a, b, purposes, fabric) => walk(tree(a, purposes, fabric), b),
    reach: (a, purposes) => new Set(tree(a, purposes).keys()),
    routes(a, b, purposes) {
      const found: Link[][] = [], used = new Set<string>()
      for (let route = walk(tree(a, purposes), b); route?.length && found.length < 8; route = walk(search(a, purposes, undefined, used), b)) {
        found.push(route)
        for (const l of route) for (const x of [l.id, l.a, l.b]) if (x !== a && x !== b) used.add(x)
      }
      return found
    },
  }
}

/** Distance between two sites. The model records distance from the production site only. */
export function siteDistanceKm(a: Site | undefined, b: Site | undefined): number | undefined {
  if (!a || !b) return undefined
  if (a.id === b.id) return 0
  if (a.role === 'production' && !a.distanceKm) return b.distanceKm
  if (b.role === 'production' && !b.distanceKm) return a.distanceKm
  return undefined
}

export interface Crossing { km?: number; rttMs?: number; from: 'link' | 'site' | 'unknown' }

/** How far a link reaches, or null for a cable inside one building. */
export function crossing(env: Environment, l: Link): Crossing | null {
  const site = (id: string) => env.sites.find((s) => s.id === env.devices.find((d) => d.id === id)?.siteId)
  const a = site(l.a), b = site(l.b)
  const rtt = l.rttMs === undefined ? {} : { rttMs: l.rttMs }
  if (l.distanceKm) return { km: l.distanceKm, ...rtt, from: 'link' }
  if (a?.id === b?.id && !l.rttMs) return null
  const km = a?.id === b?.id ? undefined : siteDistanceKm(a, b)
  return km ? { km, ...rtt, from: 'site' } : l.rttMs ? { ...rtt, from: 'link' } : { from: 'unknown' }
}
