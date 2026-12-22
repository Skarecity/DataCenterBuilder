import type { Catalog } from '@/catalog/load'
import type { CapabilityId } from '@/catalog/registry'
import type { Product } from '@/catalog/schema'
import type { Device, Partition } from '@/model/environment'
import type { Ctx } from '../findings/context'
import { cannotRun } from '../findings/lifecycle'
import { ibmiCap } from '../ibmi'

/**
 * Which current machine takes over from an old one, and how large. The catalog decides wherever it can: the successor
 * it names, the memory it holds, the core counts it is sold with, and what it says about IBM i on small servers.
 * The result is a starting point for a sizing, and every value is marked as such.
 */

const numbers = (s: string) => [...s.matchAll(/\d+(?:\.\d+)?/g)].map((m) => Number(m[0]))
const fact = (p: Product | undefined, label: RegExp) => (p?.specs ?? []).find((s) => label.test(s.label))

/** What the catalog itself says is a limit of a product, for use in a trade-off. */
export const limitOf = (catalog: Catalog, id: string | undefined, about: RegExp): string[] => { const hit = (catalog.product(id)?.limits ?? []).find((l) => about.test(l.text)); return hit ? [hit.text] : [] }

/** Follows "succeeded by" until something that is still sold. Undefined when the catalog does not lead anywhere. */
export function current(catalog: Catalog, id: string | undefined, good: (id: string) => boolean = () => true): string | undefined {
  const seen = new Set<string>()
  for (let p = catalog.product(id); p && !seen.has(p.id); p = catalog.product(p.successor)) { if (p.status === 'current' && good(p.id)) return p.id; seen.add(p.id) }
  return undefined
}

const ARRAYS: [RegExp, string][] = [ // used when an old entry names no successor
  [/^ibm-ds8/, 'ibm-ds8a50'], [/^ibm-(flashsystem-(9|a9)|xiv)/, 'ibm-flashsystem-9600'], [/^ibm-(flashsystem-7|storwize-v7|svc)/, 'ibm-flashsystem-7600'], [/^ibm-(flashsystem|storwize)/, 'ibm-flashsystem-5600'],
  [/^dell-(unity|emc-unity|vnx|sc)/, 'dell-powerstore'], [/^dell-(vmax|symmetrix)/, 'dell-powermax'], [/^hpe-(3par|primera|nimble)/, 'hpe-alletra-mp'], [/^hitachi/, 'hitachi-vsp-one'], [/^netapp-fas/, 'netapp-aff-a'], [/^pure/, 'pure-flasharray-x'],
]
/** Yes as sold, yes with something added, no, or nobody knows. */
export const able = (c: Ctx, id: string | undefined, what: CapabilityId) => { const x = c.can(id, what); return x === 'built-in' || x === 'add-on' }
/** The array to buy in place of this one, able to do what is asked. Stays with the same maker, because that is the smallest change. */
export function arrayModel(c: Ctx, d: Device | undefined, what?: CapabilityId): string {
  const id = d?.productId, good = (x: string) => !what || able(c, x, what)
  return current(c.catalog, id, good) ?? current(c.catalog, ARRAYS.find(([re]) => re.test(id ?? ''))?.[1], good) ?? 'ibm-flashsystem-5600'
}
/** Good enough to build on: still sold or supported, and able to do what is needed. */
export const keepable = (c: Ctx, d: Device, what: CapabilityId) => { const p = c.product(d); return !!p && p.status !== 'end-of-support' && !(p.lifecycle?.endOfSupport && p.lifecycle.endOfSupport < c.today) && able(c, p.id, what) }

const STEPS_GB = [64, 128, 256, 384, 512, 768, 1024, 1536, 2048, 3072, 4096, 6144, 8192, 12288, 16384, 24576, 32768, 65536]
export const roundMemory = (gb: number) => STEPS_GB.find((x) => x >= gb) ?? Math.ceil(gb / 8192) * 8192
/** Capacity to buy: leaves a good third free, so that a year of growth and locked copies fit. */
export const roundTB = (tb: number) => { const step = tb < 50 ? 5 : tb < 200 ? 10 : 50; return Math.max(10, Math.ceil(tb / step) * step) }

/** `open` lists systems whose size is on record neither for them nor for their server. No size can be worked out with those among them. */
export interface Need { cores: number; memoryGB: number; guessed: boolean; open: Partition[] }
/** What a set of partitions uses, with room for two Virtual I/O Servers and the hypervisor on Power. */
export function needOf(c: Ctx, parts: Partition[], power: boolean): Need {
  const sum = (k: 'cores' | 'memoryGB') => parts.reduce((n, p) => n + (p[k] ?? 0), 0)
  const guessed = parts.some((p) => p.memoryGB === undefined) || (power && parts.some((p) => p.cores === undefined)), hosts = [...new Set(parts.map((p) => c.hostOf(p)))].filter((d): d is Device => !!d)
  const from = (k: 'coresActive' | 'coresInstalled' | 'memoryGB') => hosts.reduce((n, d) => n + (d.config[k] ?? 0), 0)
  const open = parts.filter((p) => { const d = c.hostOf(p)?.config ?? {}; return (p.memoryGB === undefined && !d.memoryGB) || (power && p.cores === undefined && !(d.coresActive ?? d.coresInstalled)) })
  const virtual = parts.every((p) => p.kind === 'vm') // virtual machines share cores, so their number says little
  const cores = Math.max(sum('cores') * (virtual ? 0.25 : 1), guessed || virtual ? (from('coresActive') || from('coresInstalled')) * (virtual ? 0.5 : 1) : 0, power ? 1 : 16)
  const memoryGB = Math.max(sum('memoryGB'), parts.some((p) => p.memoryGB === undefined) ? from('memoryGB') : 0, power ? 32 : 64)
  return { cores: Math.ceil(cores + (power ? 1 : 0)), memoryGB: roundMemory(memoryGB * 1.05 + (power ? 24 : 0)), guessed, open }
}

function maxMemory(p: Product | undefined): number {
  const f = fact(p, /^maximum memory/i)
  if (!f) return Infinity
  if (typeof f.value === 'number') return f.value * (f.unit === 'TB' ? 1024 : 1)
  return Math.max(...[...String(f.value).matchAll(/(\d+(?:\.\d+)?)\s*(TB|GB)/gi)].map((m) => Number(m[1]) * (/tb/i.test(m[2]!) ? 1024 : 1)), 0) || Infinity
}
/** Core counts a server is sold with, smallest first. */
function coreSizes(p: Product | undefined): number[] {
  const all = fact(p, /^cores per system|^cores$/i), socket = fact(p, /^cores? (options )?per socket/i)
  const total = numbers(String(all?.value ?? '')), each = numbers(String(socket?.value ?? ''))
  if (!total.length) return []
  const [low, high] = [Math.min(...total), Math.max(...total)]
  return [...new Set([...total, ...each.flatMap((n) => [n, n * 2, n * 4])])].filter((n) => n >= low && n <= high).sort((a, b) => a - b)
}
const POWER = ['ibm-power-s1112', 'ibm-power-s1122', 'ibm-power-s1124', 'ibm-power-e1180'] // smallest first
/** What IBM i uses here. A partition nobody gave a size for may use whatever is left of its server, and without a size for that either it may use any amount. */
function ibmiUse(c: Ctx, ibmi: Partition[], k: 'cores' | 'memoryGB'): { all: number; each: number } {
  const hosts = [...new Set(ibmi.map((p) => p.deviceId))].map((id) => {
    const mine = ibmi.filter((p) => p.deviceId === id), open = mine.filter((p) => p[k] === undefined).length, d = c.devices.get(id)?.config, size = k === 'cores' ? d?.coresActive ?? d?.coresInstalled : d?.memoryGB
    const known = mine.reduce((n, p) => n + (p[k] ?? 0), 0), left = !open ? 0 : size === undefined ? Infinity : Math.max(0, size - c.on(id).reduce((n, p) => n + (p[k] ?? 0), 0))
    return { all: known + left, each: Math.max(0, ...mine.map((p) => p[k] ?? 0), Number.isFinite(left) && open ? left / open : 0) }
  })
  return { all: hosts.reduce((n, h) => n + h.all, 0), each: Math.max(0, ...hosts.map((h) => h.each)) }
}
/** The current Power server for this much work. IBM i goes to the smallest that carries it, because its price tier follows the model. */
export function powerModel(c: Ctx, old: string | undefined, parts: Partition[], need: Need): { id: string; coresInstalled: number } {
  const next = current(c.catalog, old), ibmi = parts.filter((p) => p.osId === 'ibm-i'), oses = new Set(parts.map((p) => p.osId)), cores = ibmiUse(c, ibmi, 'cores'), memory = ibmiUse(c, ibmi, 'memoryGB')
  const from = ibmi.length ? 0 : Math.max(0, POWER.indexOf(next ?? ''))
  const fits = (id: string) => {
    const p = c.catalog.product(id), cap = ibmiCap(p)
    if (!p || need.memoryGB > maxMemory(p) || need.cores > (coreSizes(p).at(-1) ?? Infinity)) return false
    if ([...oses].some((o) => (p.compat ?? []).some((x) => x.with === o && x.support === 'unsupported'))) return false
    return cores.each <= (cap.each ?? Infinity) && cores.all <= (cap.all ?? Infinity) && memory.all <= (cap.gb ?? Infinity)
  }
  const large = next && /-e\d/.test(next) && fits(next) ? next : undefined
  const id = large ?? POWER.slice(from).find(fits) ?? POWER.find((x) => c.catalog.product(x)) ?? 'ibm-power-s1124'
  return { id, coresInstalled: coreSizes(c.catalog.product(id)).find((n) => n >= need.cores) ?? need.cores }
}
/** The x86 server or mainframe to put beside or in place of the one they run. */
export function otherModel(c: Ctx, arch: 'x86' | 'z', like: string | undefined): string {
  return current(c.catalog, like) ?? (arch === 'z' ? current(c.catalog, 'ibm-z17') ?? 'ibm-z17' : current(c.catalog, 'dell-poweredge-r760') ?? 'dell-poweredge-r760')
}

/** Partitions that would have to move to a newer operating system before this machine can run them. */
export const mustLift = (c: Ctx, parts: Partition[], productId: string) => parts.filter((p) => cannotRun(c.catalog, p.osId, p.osVersion, productId))

/** "PROD-S924" becomes "PROD-S1122" when it is replaced. A name that says nothing about the model stays. */
export function renamed(catalog: Catalog, name: string, from: string | undefined, to: string): string {
  // "Storwize V5030" says the maker's name for the old machine, so it takes the maker's name for the new one
  const spoken = (id: string | undefined) => { const p = catalog.product(id), plain = (p?.name ?? '').replace(/\s*\(.*$/, ''), maker = p?.vendor.split(' ')[0] ?? ''; return { plain, bare: plain.startsWith(`${maker} `) ? plain.slice(maker.length + 1) : plain } }
  const was = spoken(from), will = spoken(to), full = [was.plain, was.bare, ...(catalog.product(from)?.aliases ?? [])].filter((x) => /\s/.test(x) && /\d/.test(x)).sort((x, y) => y.length - x.length).find((x) => new RegExp(`(^|\\s)${x.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}($|\\s)`, 'i').test(name)) ?? (/storwize|flashsystem/.test(from ?? '') ? name.match(/\b(?:Storwize|FlashSystem)\s+V?\d{3,4}[A-Z]?\b/i)?.[0] : undefined)
  if (full && will.bare && !/\bchassis|series\b/i.test(will.bare)) { const at = name.toLowerCase().indexOf(full.toLowerCase()); return `${name.slice(0, at)}${full === was.plain ? will.plain : will.bare}${name.slice(at + full.length)}` }
  const code = (id: string | undefined) => /-((?:[a-z]*\d+[a-z0-9]*)(?:-[a-z0-9]+)?)$/i.exec((id ?? '').replace(/^ibm-(power|flashsystem|storwize)/, '-$1'))?.[1], short = (id: string) => (code(id) ?? '').toUpperCase()
  const own = [code(from), ...(catalog.product(from)?.aliases ?? []), ...(/storwize|flashsystem/.test(from ?? '') ? name.match(/\bV[57]\d{3}[EF]?\b/i) ?? [] : [])].filter((x): x is string => !!x && /\d/.test(x) && x.length > 2 && !/\s/.test(x))
  const words = own.flatMap((x) => [`FS${x}`, x]).sort((a, b) => b.length - a.length)
  const hit = words.find((w) => name.toLowerCase().includes(w.toLowerCase())), next = /flashsystem/.test(to) ? `FS${short(to)}` : short(to)
  if (!hit || !next) return name
  const at = name.toLowerCase().indexOf(hit.toLowerCase())
  return `${name.slice(0, at)}${next}${name.slice(at + hit.length)}`
}
