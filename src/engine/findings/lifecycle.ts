import type { Catalog } from '@/catalog/load'
import type { Product, Version } from '@/catalog/schema'
import type { Device, Partition } from '@/model/environment'
import { shortName } from './text'

/** Support dates and operating system levels, read from the catalog. In the browser a product may lack any list, so nothing here assumes one. */

export interface Support {
  state: 'ended' | 'within-12' | 'within-24' | 'later' | 'unknown'
  date?: string // end of standard support
  extended?: string // paid extension still open until this date
}

const lastDay = (iso: string) => (iso.length === 4 ? `${iso}-12-31` : iso.length === 7 ? `${iso}-31` : iso)
export function addMonths(iso: string, n: number): string {
  const [y, m, d] = lastDay(iso).split('-').map(Number) as [number, number, number]
  const at = y * 12 + m - 1 + n
  return `${Math.floor(at / 12)}-${String((at % 12) + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}
export const isPast = (date: string, today: string) => lastDay(date) < today

function judge(today: string, date: string | undefined, extended: string | undefined, ended: boolean): Support {
  const still = extended && !isPast(extended, today) ? { extended } : {}
  if (!date) return ended ? { state: 'ended', ...still } : { state: 'unknown', ...still }
  if (isPast(date, today)) return { state: 'ended', date, ...still }
  const end = lastDay(date)
  return { state: end <= addMonths(today, 12) ? 'within-12' : end <= addMonths(today, 24) ? 'within-24' : 'later', date, ...still }
}
export const hardwareSupport = (p: Product, today: string): Support => judge(today, p.lifecycle?.endOfSupport, undefined, p.status === 'end-of-support')
export const versionSupport = (v: Version, today: string): Support => judge(today, v.endOfSupport ?? (v.status === 'unsupported' ? v.endOfExtendedSupport : undefined), v.endOfExtendedSupport, v.status === 'unsupported' || v.status === 'extended')

/** "V7R3" and "7300-02-01" say the same as "7.3" and "7.3 TL2". */
export function normalVersion(v: string): string {
  const s = v.trim().replace(/^version\s+/i, '')
  const ibmi = /^v(\d)r(\d)(?:m\d)?$/i.exec(s)
  if (ibmi) return `${ibmi[1]}.${ibmi[2]}`
  const aix = /^(\d)(\d)00-0?(\d+)(?:-0?(\d+))?/.exec(s)
  if (aix) return `${aix[1]}.${aix[2]} TL${aix[3]}${aix[4] && +aix[4] ? ` SP${+aix[4]}` : ''}`
  return s.replace(/^v(?=\d)/i, '')
}
const starts = (long: string, short: string) => long === short || (long.startsWith(short) && !/^[\da-z]/i.test(long.slice(short.length)))
/** "7.3 TL3 (7300-03)" says one level twice, so the brackets add nothing. */
const same = (s: string) => normalVersion(s.replace(/\s*\([^)]*\)\s*$/, '')).toLowerCase().replace(/\s+/g, ' ')

/**
 * The catalog entry for a level. A client who says less than the catalog ("7.2" when support depends on the technology
 * level) gets the entry with the latest date, and `exact` is false so the finding can say so.
 */
export function versionOf(product: Product | undefined, version: string | undefined): { v: Version; exact: boolean } | undefined {
  if (!product || !version) return undefined
  let known = levels.get(product)
  if (!known) levels.set(product, (known = new Map()))
  if (!known.has(version)) known.set(version, findVersion(product, version))
  return known.get(version)
}
/** Catalog entries never change, and two thousand virtual machines share a handful of levels. */
const levels = new WeakMap<Product, Map<string, { v: Version; exact: boolean } | undefined>>()
function findVersion(product: Product, version: string): { v: Version; exact: boolean } | undefined {
  const all = product.versions ?? [], want = same(version)
  const found = all.filter((v) => starts(want, same(v.version))).sort((a, b) => b.version.length - a.version.length)[0]
  if (found) return { v: found, exact: true }
  const wider = all.filter((v) => starts(same(v.version), want)).sort((a, b) => (b.endOfSupport ?? '9999').localeCompare(a.endOfSupport ?? '9999'))[0]
  return wider && { v: wider, exact: false }
}

export function compareVersions(a: string, b: string): number {
  const x = same(a).match(/\d+/g)?.map(Number) ?? [], y = same(b).match(/\d+/g)?.map(Number) ?? []
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0)
  return 0
}

/** 9 for an S924, 11 for an S1122. */
export function powerGeneration(productId: string | undefined): number | undefined {
  const m = /^ibm-power-?[a-z]?(\d+)/.exec(productId ?? '')?.[1]
  return m ? Number(m.length >= 4 ? m.slice(0, 2) : m[0]) : undefined
}
const mainframeGeneration = (productId: string | undefined) => Number(/^ibm-z(\d+)/.exec(productId ?? '')?.[1] ?? 0) || undefined
const oldest = (text: string, word: RegExp) => { const all = [...text.matchAll(word)].map((m) => Number(m[1])); return all.length ? Math.min(...all) : undefined }

const byType = new WeakMap<Catalog, Map<string, Product>>()
/**
 * The catalog entry for a machine. The machine type decides when the client gave it: two servers can share a sales
 * name and leave support years apart.
 */
export function productOf(catalog: Catalog, d: Device | undefined): Product | undefined {
  const type = d?.config.machineType?.toUpperCase()
  if (type) {
    let types = byType.get(catalog)
    if (!types) { types = new Map(); for (const p of catalog.products.values()) for (const t of p.machineTypes ?? []) if (!types.has(t.toUpperCase())) types.set(t.toUpperCase(), p); byType.set(catalog, types) }
    const named = catalog.product(d!.productId), typed = types.get(type)
    if (typed && !named?.machineTypes?.some((t) => t.toUpperCase() === type)) return typed
  }
  return catalog.product(d?.productId)
}
/** Another machine sold under the same name, whose dates differ. Only its machine type tells them apart. */
export const lookalike = (catalog: Catalog, p: Product) => [...catalog.products.values()].find((x) => x.id !== p.id && x.id.startsWith(`${p.id}-`) && x.id.length === p.id.length + 2)

/**
 * Why a level cannot run on a machine, or undefined when nothing in the catalog rules it out.
 * The level says what it requires ("Power10 or later"), and the machine says where it starts and what it rules out.
 */
export function cannotRun(catalog: Catalog, osId: string | undefined, version: string | undefined, host: Device | string | undefined): string | undefined {
  const hostId = typeof host === 'string' ? host : productOf(catalog, host)?.id ?? host?.productId
  if (!osId || !version || !hostId) return undefined
  const os = catalog.product(osId), machine = catalog.product(hostId), name = `${os?.name ?? osId} ${version}`, on = machine?.name ?? hostId
  const gen = powerGeneration(hostId), z = mainframeGeneration(hostId), v = versionOf(os, version)?.v
  const requires = (v?.requires ?? []).join('; '), newer = (v?.requires ?? []).filter((x) => /\bor (?:newer|later)\b/i.test(x)).join('; ') // not "service X before one starts on z17"
  const needs = gen ? oldest(requires, /power\s?(\d+)/gi) : z ? oldest(newer, /\bz(\d+)\b/gi) : undefined
  if (needs && needs > (gen ?? z)!) return `${name} needs ${gen ? `Power${needs}` : `z${needs}`} or later`
  const last = gen && /power\s?\d+\s+to\s+power\s?(\d+)/i.exec(requires)?.[1]
  if (last && gen > Number(last)) return `${name} goes up to Power${last} and does not run on Power${gen}`
  const rule = (machine?.compat ?? []).find((c) => c.with === osId)
  if (rule?.support === 'unsupported') return `${name} is not supported on ${on}`
  const mine = normalVersion(version).split(' ')[0]!
  // The note lists what is ruled out: "Does not run 7.5 or 7.6." or "RHEL 9 and 10 are unsupported."
  const out = (rule?.note ?? '').split(/\.\s+/).filter((s) => /does not run|unsupported|not supported/i.test(s)).flatMap((s) => [...s.matchAll(/\b\d+(?:\.\d+)?\b/g)].map((m) => m[0]))
  if (out.some((x) => starts(mine, x))) return `${name} is not supported on ${on}`
  if (osId === 'ibm-i' || osId === 'ibm-aix') { // the only two whose machines state a lowest level in a form that can be compared
    const low = [...(rule?.minVersion ?? '').matchAll(/\b([67])(?:\.(\d)\b|([1-9])00-)/g)].map((m) => `${m[1]}.${m[2] ?? m[3]}`).sort(compareVersions)[0]
    if (low && /^\d/.test(mine) && compareVersions(mine, low) < 0) return `${name} does not run on ${on}, which starts at ${low}`
  }
  return undefined
}

/**
 * The level to move to: it runs on this machine, stays supported as long as any, and has been out long enough for
 * application vendors to have certified it. An operating system gets two years for that, other software six months.
 * With several machines, it runs on all of them. `late` also accepts a level that only paid support still covers.
 */
export function bestLevel(catalog: Catalog, osId: string, host: Device | string | undefined | (Device | string | undefined)[], today: string, above?: string, late = false): { v: Version; blocked: Version[] } | undefined {
  const product = catalog.product(osId), settled = addMonths(today, product?.category === 'os' ? -24 : -6)
  const all = (product?.versions ?? []).filter((v) => v.status !== 'announced' && v.status !== 'unsupported').sort((a, b) => compareVersions(b.version, a.version))
  const newer = above ? all.filter((v) => compareVersions(v.version, above) > 0) : all
  const hosts = Array.isArray(host) ? host : [host], fits = newer.filter((v) => !hosts.some((h) => cannotRun(catalog, osId, v.version, h)))
  const rank = (v: Version) => ({ later: 0, unknown: 2, 'within-24': 4, 'within-12': 6, ended: 8 })[versionSupport(v, today).state] + (v.ga && lastDay(v.ga) > settled ? 1 : 0)
  const best = [...fits].sort((a, b) => rank(a) - rank(b))[0] // stable, so the newest wins a tie
  return best && (late || versionSupport(best, today).state !== 'ended') ? { v: best, blocked: newer.filter((v) => !fits.includes(v)) } : undefined
}

/** Levels to pass through on the way from one level to another, both ends included, or null when the catalog does not say. */
export function upgradePath(catalog: Catalog, osId: string, from: string, to: Version): string[] | null {
  const all = catalog.product(osId)?.versions ?? [], short = (v: string) => normalVersion(v).split(' ')[0]!, start = short(from)
  const sources = (v: Version) => (v.requires ?? []).flatMap((r) => (/upgrade (only )?from/i.test(r) ? [...r.matchAll(/\b\d+\.\d+(?!\.)\b/g)].map((m) => m[0]) : []))
  const walk = (v: Version, trail: string[]): string[] | null => {
    const next = [short(v.version), ...trail], src = sources(v)
    if (!src.length || trail.length > 4) return null
    if (src.includes(start)) return [start, ...next]
    for (const s of src.sort(compareVersions)) { const via = all.find((x) => short(x.version) === s), found = via && compareVersions(s, start) > 0 ? walk(via, next) : null; if (found) return found }
    return null
  }
  return walk(to, [])
}

export const osName = (catalog: Catalog, p: Pick<Partition, 'osId' | 'osVersion'>) => `${shortName(catalog.nameOf(p.osId))}${p.osVersion ? ` ${p.osVersion}` : ''}`
