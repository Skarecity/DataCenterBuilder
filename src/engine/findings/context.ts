import type { Catalog } from '@/catalog/load'
import type { CapabilityId } from '@/catalog/registry'
import type { Product } from '@/catalog/schema'
import type { Device, Environment, Link, Partition, Protection, Site, Workload } from '@/model/environment'
import { baseline, drill, type Baseline, type DrillResult, type Fault } from '../drills'
import { covers, isBackup, isContinuous, isProtectedFromAdmin, targetOf } from '../drills-protection'
import { productOf } from './lifecycle'
import { brief } from './text'
import { archOf, categoryOf, graph, isServer, isStorage, LAN, SAN, type Graph } from '../graph'
import { overCap } from '../ibmi'
import type { Evidence, EvidenceKind, Finding } from './types'

export const WEIGHT = { mission: 3, business: 2, support: 1 } as const
/** What a stop means to the business. Someone who states recovery targets has said that it matters, whatever the label. */
export const weightOf = (w: Workload) => WEIGHT[w.criticality] + (w.criticality === 'business' && (w.rpoTargetMin !== undefined || w.rtoTargetMin !== undefined) ? 0.5 : 0)
/** Cartridges that are taken out of the building as a routine. */
export const isCollected = (x: Protection) => x.kind === 'backup-tape' && !!x.offsiteEveryMin
/** The dwell time the ransomware drill uses: how long an intruder may have been inside before anyone notices. */
export const DWELL_DAYS = 21
export const EXTENDED_SUPPORT = 'Extended support contract'
export const CLEAN_ROOM = 'Isolated recovery area'
export const DETECTION = 'Ransomware detection'
/** Mark what a proposal added and what it changed, so that the plan can be read back and never applied twice. */
export const PROPOSED = 'proposed', CHANGED = 'proposed change'
/** Not something the client has: a proposal put it there. */
export const isProposed = (x: { assumed: { field: string }[] }) => x.assumed.some((a) => a.field === PROPOSED)

const isData = (m: Workload['members'][number]) => m.tier === 'db' || m.tier === 'all'
/** Does this member keep data for the application? With no database on the list, any of them may. */
const holds = (w: Workload, id: string) => w.members.some((m) => m.partitionId === id && isData(m)) || !w.members.some(isData)
/** The members of an application that keep its data. */
export const dataOf = (w: Workload) => w.members.filter((m) => holds(w, m.partitionId)).map((m) => m.partitionId)

const DETAIL = new Set(['speedGb', 'rttMs', 'distanceKm', 'encrypted', PROPOSED, CHANGED])
/** A cable nobody described. A stated cable whose speed was filled in is still a stated cable, and one we proposed is no guess. */
export const isGuess = (l: Link) => !isProposed(l) && l.assumed.some((a) => !DETAIL.has(a.field))

/** One reading of an environment, shared by every rule so that nothing is worked out twice. */
export class Ctx {
  readonly devices: Map<string, Device>
  readonly partitions: Map<string, Partition>
  readonly sites: Map<string, Site>
  readonly guests: Partition[] // everything except Virtual I/O Servers
  /** What the business depends on: members of the listed applications, or production partitions when none are listed. */
  readonly important: Partition[]
  readonly homeSites: Site[] // sites where important work runs today
  private readonly byPartition = new Map<string, Workload[]>()
  private readonly byHost = new Map<string, Partition[]>()
  private readonly prot = new Map<string, Protection[]>()
  private readonly cats = new Map<string, string | undefined>()
  private readonly arches = new Map<string, ReturnType<typeof archOf>>()
  private readonly scopes = new Map<string, Partition[]>()
  private readonly drills = new Map<string, DrillResult>()
  private base?: Baseline // the same for every drill on this environment
  private readonly ways = new Map<string, Link[][]>()
  private net?: Graph
  private readonly bar: number

  constructor(readonly env: Environment, readonly catalog: Catalog, readonly today: string) {
    this.devices = new Map(env.devices.map((d) => [d.id, d]))
    this.partitions = new Map(env.partitions.map((p) => [p.id, p]))
    this.sites = new Map(env.sites.map((s) => [s.id, s]))
    this.bar = env.workloads.some((w) => weightOf(w) > WEIGHT.business) ? WEIGHT.business + 0.5 : WEIGHT.business
    this.guests = env.partitions.filter((p) => p.kind !== 'vios')
    for (const w of env.workloads) for (const m of w.members) this.byPartition.set(m.partitionId, [...(this.byPartition.get(m.partitionId) ?? []), w])
    for (const p of env.partitions) { const l = this.byHost.get(p.deviceId); if (l) l.push(p); else this.byHost.set(p.deviceId, [p]) }
    const members = this.guests.filter((p) => this.byPartition.has(p.id) && (p.purpose === 'production' || !this.byPartition.get(p.id)!.some((w) => w.members.some((m) => this.partitions.get(m.partitionId)?.purpose === 'production'))))
    this.important = members.length ? members : this.guests.filter((p) => p.purpose === 'production')
    const home = new Set(this.important.map((p) => this.devices.get(p.deviceId)?.siteId))
    this.homeSites = env.sites.filter((s) => home.has(s.id))
  }

  get graph() { return (this.net ??= graph(this.env, undefined, this.catalog)) }
  /** Separate ways from a server to its storage, over Ethernet as well when the storage is reached that way. */
  storageRoutes(host: string, array: string, ethernet = false): Link[][] {
    const key = `${host}|${array}|${ethernet}`, hit = this.ways.get(key) ?? this.graph.routes(host, array, ethernet ? [...SAN, ...LAN] : SAN)
    this.ways.set(key, hit)
    return hit
  }
  category(d: Device | undefined) {
    if (!d) return undefined
    if (!this.cats.has(d.id)) this.cats.set(d.id, categoryOf(d, this.catalog))
    return this.cats.get(d.id)
  }
  is(d: Device | undefined, ...categories: string[]) { return categories.includes(this.category(d) ?? '') }
  isServer(d: Device | undefined) { return !!d && isServer(d, this.catalog) }
  isStorage(d: Device | undefined) { return !!d && isStorage(d, this.catalog) }
  arch(d: Device | undefined) {
    if (!d) return undefined
    if (!this.arches.has(d.id)) this.arches.set(d.id, archOf(d, this.env, this.catalog))
    return this.arches.get(d.id)
  }
  product(d: Device | undefined): Product | undefined { return productOf(this.catalog, d) }
  /** "a Power S924", or what the client calls it when we do not know the machine. */
  model(d: Device) { return this.product(d)?.name ?? d.label ?? d.productId ?? d.name }

  on(deviceId: string) { return this.byHost.get(deviceId) ?? [] }
  hostOf(p: Partition) { return this.devices.get(p.deviceId) }
  siteOf(p: Partition | Device | undefined): Site | undefined {
    if (!p) return undefined
    return this.sites.get('siteId' in p ? p.siteId : this.devices.get(p.deviceId)?.siteId ?? '')
  }
  storageOf(p: Partition): Device[] { return p.storage.map((s) => this.devices.get(s.deviceId)).filter((d): d is Device => !!d && d.id !== p.deviceId) }
  /** Partitions that keep data on this array. */
  usersOf(deviceId: string) { return this.guests.filter((p) => p.storage.some((s) => s.deviceId === deviceId)) }

  workloadsOf(parts: Partition[]): Workload[] {
    const out = new Map<string, Workload>()
    for (const p of parts) for (const w of this.byPartition.get(p.id) ?? []) out.set(w.id, w)
    return [...out.values()].sort((a, b) => weightOf(b) - weightOf(a))
  }
  /** Applications that stop, or lose their data, with this device. */
  workloadsOn(d: Device): Workload[] { return this.workloadsOf([...this.on(d.id), ...this.usersOf(d.id)]) }
  /** What a title calls these systems: the applications on them, or their own names when no application is known. */
  called(parts: Partition[]) { const ws = this.workloadsOf(parts); return ws.length ? brief(ws.map((w) => w.name), 'applications') : brief(parts.map((p) => p.name), 'systems') }
  /**
   * What a client would call the systems that matter: mission-critical work, and business work with stated recovery
   * targets. Where nobody gave us either, all business work counts, because something has to come first.
   */
  isVital(ws: Workload[]) { return ws.some((w) => weightOf(w) >= this.bar) }
  /** A web or application server beside a database holds no data of its own, and can be built again. */
  holdsData(p: Partition) { const ws = this.workloadsOf([p]); return !ws.length || ws.some((w) => holds(w, p.id)) }
  /** Of these, the ones that hold the data of vital work. */
  vitalData(parts: Partition[]) { return parts.filter((p) => this.workloadsOf([p]).some((w) => this.isVital([w]) && holds(w, p.id))) }
  /** Two copies can carry one name. Then the place it goes to tells them apart. */
  copyName(x: Protection) {
    if (!this.env.protections.some((y) => y !== x && y.name === x.name)) return x.name
    const to = this.sites.get(x.toSiteId ?? '')?.name ?? this.devices.get(x.toDeviceId ?? '')?.name
    return to ? `${x.name} to ${to}` : x.name
  }
  ids(ws: Workload[]) { return ws.map((w) => w.id) }

  protections(p: Partition): Protection[] {
    const hit = this.prot.get(p.id)
    if (hit) return hit
    const found = this.env.protections.filter((x) => covers(this.env, x, p))
    this.prot.set(p.id, found)
    return found
  }
  /** Every system a protection covers. */
  coveredBy(x: Protection): Partition[] {
    if (!this.scopes.has(x.id)) this.scopes.set(x.id, this.env.partitions.filter((p) => covers(this.env, x, p)))
    return this.scopes.get(x.id)!
  }
  targetSite(x: Protection, p: Partition) { return targetOf(this.env, x, p, this.catalog).site }
  /** Copies kept somewhere other than where the partition runs. */
  away(p: Partition) { const home = this.siteOf(p)?.id; return this.protections(p).filter((x) => { const t = this.targetSite(x, p); return !!t && t.id !== home }) }
  liveAway(p: Partition) { return this.away(p).filter((x) => isContinuous(x)) }
  backups(p: Partition) { return this.protections(p).filter((x) => isBackup(x)) }
  /** Backups that outlive the building: kept elsewhere, or on cartridges that are collected. */
  outside(p: Partition) { const away = this.away(p); return this.backups(p).filter((x) => away.includes(x) || isCollected(x)) }
  locked(p: Partition) { return this.protections(p).filter((x) => isProtectedFromAdmin(x)) }

  /** Can this product do it, as sold or with an add-on. Undefined when the catalog does not know the product. */
  can(productId: string | undefined, id: CapabilityId): 'built-in' | 'add-on' | 'no' | undefined {
    const p = this.catalog.product(productId)
    if (!p) return undefined
    if ((p.capabilities ?? []).includes(id)) return 'built-in'
    return (p.addOns ?? []).some((a) => (a.unlocks ?? []).includes(id)) ? 'add-on' : 'no'
  }

  installed(...productIds: string[]) { return this.env.software.filter((s) => s.productId && productIds.includes(s.productId)) }
  hasSoftware(test: (p: Product | undefined, text: string) => boolean) {
    const used = [...this.env.software.map((s) => [s.productId, s.label] as const), ...this.env.protections.map((s) => [s.productId, undefined] as const), ...this.env.devices.map((s) => [s.productId, s.label] as const)]
    return used.some(([id, label]) => test(this.catalog.product(id), `${id ?? ''} ${label ?? ''}`))
  }
  /** On a paid contract that keeps it supported past the normal date. */
  onExtension(id: string) { return this.env.software.some((s) => s.on.id === id && s.label === EXTENDED_SUPPORT) }

  /** What stops and how it comes back. What only got weaker is not worked out, because no finding looks at it. */
  drill(...faults: Fault[]): DrillResult {
    const key = JSON.stringify(faults), hit = this.drills.get(key) ?? drill(this.env, this.catalog, faults, (this.base ??= baseline(this.env, this.catalog)), true)
    this.drills.set(key, hit)
    return hit
  }

  ev(kind: EvidenceKind, id: string, note: string): Evidence { return { kind, id, note } }
  /** Points the reader at the source of a product fact. */
  lifecycleSource(productId: string | undefined): Finding['src'] { const p = this.catalog.product(productId); return p?.lifecycle?.src?.length ? [{ owner: p.id, ids: p.lifecycle.src }] : [] }
}

/** Could this machine carry these partitions beside the production work it already has? Unknown sizes count as yes. */
export function carries(c: Ctx, d: Device, parts: Partition[]): boolean {
  const staying = c.on(d.id).filter((p) => !parts.includes(p) && (p.purpose === 'production' || p.kind === 'vios')), sum = (l: Partition[], k: 'cores' | 'memoryGB') => l.filter((p) => k === 'memoryGB' || p.kind !== 'vm').reduce((n, p) => n + (p[k] ?? 0), 0)
  const cores = d.config.coresActive ?? d.config.coresInstalled
  return !(d.config.memoryGB && sum(parts, 'memoryGB') + sum(staying, 'memoryGB') > d.config.memoryGB) && !(cores && sum(parts, 'cores') + sum(staying, 'cores') > cores) && !overCap(c.product(d), [...staying, ...parts], d.config.coresInstalled)
}
