import type { Catalog } from '@/catalog/load'
import type { Device, Environment, Link, Partition, Protection } from '@/model/environment'
import { backEnd } from './back-end'
import { isSynchronous, labelOf, protectionsFor, targetOf } from './drills-protection'
import type { Fault } from './drills-types'
import { hasTwoSupplies } from './facilities'
import { capital, count, list } from './flows-text'
import { archOf, categoryOf, graph, isServer, isStorage, LAN, SAN, type Graph, type Purpose } from './graph'
import { byId } from './by-id'

/** The environment after the faults: what is gone, and what each partition can still reach. */

export type Trouble = 'data' | 'host' | 'partition' | 'storage' | 'vios' | 'path'
export interface Reach { cut: 'remote' | 'all' | null; by: string; lost: string[]; guessed: boolean }
/** tell: what it depends on and what happened, for one partition or for several that share the same fate. guessed: the trouble follows from cables that were assumed. unsure: it runs on, unless this is true. */
export interface Health { part: Partition; ok: boolean; why?: Trouble; cause: string; dependsOn: string; lost: string[]; guessed?: boolean; unsure?: string; tell?: Tell }
type Tell = (who: string, many: boolean) => [dependsOn: string, cause: string]

export interface Settled { parts: Partition[]; memoryGB: number; cores: number; sizedMemory: boolean; sizedCores: boolean; overCap: boolean }
/** Work that is the same for every drill on one environment. */
export interface Baseline {
  devices: Map<string, Device>; parts: Map<string, Partition>
  runners: Map<string, Device[]> // servers that can run work, by processor type
  settled: Map<string, Settled> // what production work already takes on each server
  through: Map<string, Set<string>> // for each server: everything that carries traffic and can be reached from it, over any kind of cable
  graph: Graph; routes: Map<string, Link[][]>; edges: Map<string, string[]>; standby: Map<string, boolean>
  category: Map<string, string | undefined>; arch: Map<string, ReturnType<typeof archOf>>; on: Map<string, Partition[]>; covered: Map<string, Protection[]>
  words: Set<string> // the first word of every name, which keeps its spelling at the start of a sentence
  servers: Device[]; stores: Map<string, Device[]> // what can run work, and what can hold data at each site
  zoned: Set<string> // machines with a storage network cable on record
  behind: Map<string, { array?: string; maybe: string[] }> // for each virtualizer: the array that holds its data, or the ones that might
}
export function baseline(env: Environment, catalog: Catalog): Baseline {
  const on = new Map<string, Partition[]>()
  for (const p of env.partitions) { const at = on.get(p.deviceId); if (at) at.push(p); else on.set(p.deviceId, [p]) }
  const stores = new Map<string, Device[]>()
  for (const d of env.devices) if (isStorage(d, catalog)) { const at = stores.get(d.siteId); if (at) at.push(d); else stores.set(d.siteId, [d]) }
  return {
    devices: new Map(env.devices.map((d) => [d.id, d])), parts: new Map(env.partitions.map((p) => [p.id, p])), through: new Map(), runners: new Map(), settled: new Map(),
    servers: env.devices.filter((d) => isServer(d, catalog)), stores,
    zoned: new Set(env.links.flatMap((l) => (l.purpose === 'san' || l.kind === 'fc' ? [l.a, l.b] : []))),
    graph: graph(env, undefined, catalog), routes: new Map(), edges: new Map(), standby: new Map(), on, covered: new Map(), behind: new Map(),
    words: new Set([...env.partitions, ...env.devices, ...env.sites].map((x) => x.name.split(' ')[0]!)),
    category: new Map(env.devices.map((d) => [d.id, categoryOf(d, catalog)])), arch: new Map(env.devices.map((d) => [d.id, archOf(d, env, catalog)])),
  }
}

/** Starts a sentence, and leaves the client's own names as they write them. */
export const opening = (base: Baseline, s: string) => (base.words.has(s.split(' ')[0]!) ? s : capital(s))

const EVERY: readonly Purpose[] = ['san', 'lan', 'mgmt', 'replication', 'backup', 'isl', 'wan', 'cloud']
const SAN_BOX = new Set(['san-switch', 'san-director', 'san-extension'])
const LAN_BOX = new Set(['lan-switch', 'router', 'firewall', 'load-balancer'])

export class World {
  readonly dead = new Map<string, 'failed' | 'site' | 'power'>() // devices
  readonly lostSites = new Set<string>()
  readonly deadParts = new Set<string>()
  readonly wrecked = new Set<string>() // partitions whose data was damaged by mistake
  readonly names: string[] = [] // what failed, for the headline
  readonly unknown: string[] = []
  readonly cords: Device[] = [] // machines that survive a lost power feed only if they have two supplies, which nobody recorded
  readonly recoverySite = new Map<string, string[]>() // servers that a recovery site waits for, by copy and processor type
  dwellDays: number | undefined
  private readonly gone: Set<string>
  private readonly cut: string[] // what failed that others are connected through
  private readonly wires: boolean // whether single cables failed
  private left?: Graph
  private readonly halfPower = new Set<string>()
  private readonly devices: Map<string, Device>
  private readonly parts: Map<string, Partition>
  private readonly seen = new Map<string, Health>()
  private readonly reached = new Map<string, Reach>()
  readonly opened = new Map<string, Map<string, boolean>>() // server, then array: whether one can use the other

  constructor(readonly env: Environment, readonly catalog: Catalog, readonly faults: Fault[], readonly base: Baseline = baseline(env, catalog)) {
    this.devices = this.base.devices
    this.parts = this.base.parts
    const links = new Set<string>(), feeds = new Map<string, Set<string>>()
    for (const f of faults) this.apply(f, links, feeds)
    for (const [siteId, lost] of feeds) this.cutPower(siteId, lost.size)
    this.gone = new Set([...this.dead.keys(), ...links])
    this.wires = links.size > 0
    this.cut = [...this.dead.keys()].filter((id) => this.base.graph.forwards(id))
  }

  /** Nothing that failed lies on any way from this server, so whatever it reached before, it still reaches. */
  private sameWays(hostId: string): boolean {
    if (this.wires || !this.alive(hostId)) return false
    if (!this.cut.length) return true
    let through = this.base.through.get(hostId)
    if (!through) this.base.through.set(hostId, (through = new Set([...this.base.graph.reach(hostId, EVERY)].filter((id) => this.base.graph.forwards(id)))))
    return !this.cut.some((id) => through.has(id))
  }
  /** Quick to say and true for most systems in most failures: the server, the arrays and everything between them are as they were. */
  untouched(part: Partition): boolean {
    if (this.dwellDays !== undefined || this.wrecked.size || !this.sameWays(part.deviceId)) return false
    if (this.deadParts.size && this.on(part.deviceId).some((p) => this.deadParts.has(p.id))) return false
    return part.storage.every((s) => s.deviceId === part.deviceId || !this.devices.has(s.deviceId) || (this.storeUp(s.deviceId) && !this.behind(s.deviceId)?.maybe.some((x) => this.dead.has(x))))
  }

  /** Who still reaches whom. Built when first asked for: most questions are settled by a route that met nothing broken. */
  get after(): Graph { return (this.left ??= this.gone.size ? this.base.graph.without(this.gone) : this.base.graph) }

  label(p: Protection) { return labelOf(this.env, p) }
  dev(id: string | undefined) { return id ? this.devices.get(id) : undefined }
  part(id: string) { return this.parts.get(id) }
  name(id: string | undefined) { return this.dev(id)?.name ?? id ?? 'an unnamed device' }
  site(id: string | undefined) { return byId(this.env.sites, id) }
  siteOf(deviceId: string | undefined) { return this.site(this.dev(deviceId)?.siteId) }
  alive(deviceId: string | undefined) { return !!deviceId && this.devices.has(deviceId) && !this.dead.has(deviceId) }
  /** What takes a store away: the box itself, or the array that holds the data for it. */
  broken(id: string | undefined): Device | undefined {
    if (!id || this.dead.has(id)) return this.dev(id)
    const back = this.behind(id)?.array
    return back && this.dead.has(back) ? this.dev(back) : undefined
  }
  storeUp(id: string | undefined) { return this.alive(id) && !this.broken(id) }
  private behind(id: string) {
    if (this.category(id) !== 'storage-virtualizer') return undefined
    const hit = this.base.behind.get(id)
    if (hit) return hit
    const array = backEnd(this.env, this.catalog, this.base.graph, id), cabled = (x: string) => this.env.links.some((l) => (l.a === x || l.b === x) && SAN.includes(l.purpose))
    const near = this.env.devices.filter((d) => d.id !== id && d.siteId === this.dev(id)!.siteId && this.category(d.id) === 'storage-array' && (this.base.graph.path(id, d.id, SAN) || !cabled(d.id) || !cabled(id)))
    const free = near.filter((d) => this.env.partitions.every((p) => p.storage.every((s) => s.deviceId !== d.id)))
    const found = { ...(array ? { array } : {}), maybe: array ? [] : (free.length ? free : near).map((d) => d.id) }
    this.base.behind.set(id, found)
    return found
  }
  category(id: string) { return this.base.category.get(id) }
  arch(id: string) { return this.base.arch.get(id) }
  /** Partitions on a device, dead or alive. */
  on(deviceId: string): Partition[] { return this.base.on.get(deviceId) ?? [] }
  protections(part: Partition): Protection[] {
    return this.base.covered.get(part.id) ?? this.base.covered.set(part.id, protectionsFor(this.env, part)).get(part.id)!
  }

  private apply(f: Fault, links: Set<string>, feeds: Map<string, Set<string>>) {
    const miss = (id: string) => { this.unknown.push(id) }
    if (f.kind === 'ransomware') { this.dwellDays = Math.max(this.dwellDays ?? 0, f.dwellDays, 0); return }
    if (f.kind === 'admin-error') {
      if (!this.parts.has(f.partitionId)) return miss(f.partitionId)
      this.wrecked.add(f.partitionId)
      return
    }
    if (f.kind === 'device') {
      if (!this.devices.has(f.id)) return miss(f.id)
      this.dead.set(f.id, 'failed'); this.names.push(this.name(f.id))
    } else if (f.kind === 'site') {
      const site = this.site(f.id)
      if (!site) return miss(f.id)
      this.lostSites.add(site.id); this.names.push(site.name)
      for (const d of this.env.devices) if (d.siteId === site.id) this.dead.set(d.id, 'site')
    } else if (f.kind === 'partition') {
      const p = this.parts.get(f.id)
      if (!p) return miss(f.id)
      this.deadParts.add(p.id); this.names.push(p.name)
    } else if (f.kind === 'link') {
      const l = byId(this.env.links, f.id)
      if (!l) return miss(f.id)
      links.add(l.id); this.names.push(`the link between ${this.name(l.a)} and ${this.name(l.b)}`)
    } else {
      const [first, second] = f.id.split(':'), letter = second ?? (/^[AB]$/.test(first!) && !this.site(first) ? first! : undefined)
      const only = second || !letter ? this.site(first) : undefined
      if ((second || !letter) && !only) return miss(f.id)
      if (f.kind === 'fabric') this.dropFabric(letter ?? 'A', only?.id, links)
      else {
        const sites = only ? [only] : this.env.sites.filter((s) => s.kind !== 'cloud')
        for (const s of sites) feeds.set(s.id, (feeds.get(s.id) ?? new Set()).add(letter ?? 'A'))
        this.names.push(only ? `a power feed at ${only.name}` : `power feed ${letter}`)
      }
    }
  }

  private dropFabric(fabric: string, siteId: string | undefined, links: Set<string>) {
    const here = this.env.links.filter((l) => l.fabric === fabric && (!siteId || [l.a, l.b].some((x) => this.dev(x)?.siteId === siteId)))
    if (!here.length) { this.unknown.push(`fabric ${fabric}`); return }
    const boxes = [...new Set(here.flatMap((l) => [l.a, l.b]))].filter((x) => SAN_BOX.has(this.category(x) ?? ''))
    for (const l of here) links.add(l.id)
    // A switch that also carries the other fabric keeps running for that one.
    for (const b of boxes) if (this.env.links.every((l) => (l.a !== b && l.b !== b) || !l.fabric || l.fabric === fabric)) this.dead.set(b, 'failed')
    this.names.push(`fabric ${fabric}${boxes.length ? ` (${list(boxes.map((b) => this.name(b)))})` : ''}`)
  }

  private cutPower(siteId: string, lost: number) {
    const site = this.site(siteId)!, dark = lost >= site.powerFeeds
    if (!dark) this.halfPower.add(siteId)
    if (!dark) this.cords.push(...this.env.devices.filter((d) => d.siteId === siteId && !this.dead.has(d.id) && !d.config.powerFeeds && !hasTwoSupplies(d, this.catalog)))
    // Which feed a single cord hangs on is not recorded, so the unlucky case is taken.
    for (const d of this.env.devices) if (d.siteId === siteId && !this.dead.has(d.id) && (dark || d.config.powerFeeds === 1)) this.dead.set(d.id, 'power')
  }

  /** Why a device is out, in words that fit after its name. */
  fate(id: string) {
    const why = this.dead.get(id), out = this.broken(id)
    if (!why && out) return `has lost ${out.name}, the only array on record that can stand behind it`
    return why === 'site' ? `was lost with ${this.siteOf(id)?.name}` : why === 'power' ? 'has no power' : 'has failed'
  }

  private cord(d: Device) { return this.siteOf(d.id)?.powerFeeds === 1 ? `everything at ${this.siteOf(d.id)!.name} runs on one power feed` : `${d.name} has a single power connection` }

  /** Surviving and original routes, both without shared switches or cables. */
  routes(a: string, b: string, purposes: readonly Purpose[]): { before: Link[][]; after: Link[][] } {
    const key = `${a}|${b}|${purposes.join()}`
    const before = this.base.routes.get(key) ?? this.base.routes.set(key, this.base.graph.routes(a, b, purposes)).get(key)!
    const hit = (l: Link) => [l.id, l.a, l.b].some((x) => this.gone.has(x))
    return { before, after: before.some((r) => r.some(hit)) ? this.after.routes(a, b, purposes) : before }
  }

  /** Can one still reach the other? A route that met nothing broken is still there, so most answers need no search. */
  stillReaches(a: string, b: string, purposes: readonly Purpose[]): boolean {
    const way = this.base.graph.path(a, b, purposes)
    return !!way && (!way.some((l) => this.gone.has(l.id) || this.gone.has(l.a) || this.gone.has(l.b)) || !!this.after.path(a, b, purposes))
  }

  /** What was lost on the way, named for people. */
  missing(before: Link[][], ends: string[]) {
    const gone = [...new Set(before.flat().flatMap((l) => [l.a, l.b]))].filter((x) => !ends.includes(x) && this.dead.has(x)).map((x) => this.name(x))
    return gone.length ? list(gone) : 'a cable'
  }

  /** Whether a lost connection could be a wrong guess: cables on the way were assumed, and neither end is known to have lost all of its own. */
  private guessed(links: Link[], ends: string[], purposes: readonly Purpose[]) {
    if (!links.some((l) => l.assumed.length)) return false
    return !ends.some((e) => { const own = this.env.links.filter((l) => (l.a === e || l.b === e) && purposes.includes(l.purpose)); return own.length && own.every((l) => !l.assumed.length && [l.id, l.a, l.b].some((x) => x !== e && this.gone.has(x))) })
  }
  /** The same, for the connection between two servers. */
  guessedLan(a: string, b: string) { return this.guessed(this.routes(a, b, LAN).before.flat(), [a, b], LAN) }

  health(part: Partition): Health {
    const hit = this.seen.get(part.id)
    if (hit) return hit
    const h = this.check(part)
    this.seen.set(part.id, h)
    return h
  }

  private check(part: Partition): Health {
    const lost: string[] = [], host = this.dev(part.deviceId)
    let unsure: string | undefined
    const bad = (why: Trouble, tell: Tell, guessed = false): Health => { const [dependsOn, cause] = tell(part.name, false); return { part, ok: false, why, cause, dependsOn, lost, guessed, tell } }
    if (host && this.dead.has(host.id)) return bad('host', (who, many) => { const runs = `${who} ${many ? 'run' : 'runs'} on ${host.name}`; return [this.dead.get(host.id) === 'power' ? this.cord(host) : runs, `${runs}, which ${this.fate(host.id)}`] })
    if (this.dwellDays !== undefined) return bad('data', (who) => [`${who} can be reached by an attacker`, `the data of ${who} is encrypted`])
    if (this.wrecked.has(part.id)) return bad('data', (who) => [`administrators can change the data on ${who}`, `data on ${who} was deleted or damaged`])
    if (this.deadParts.has(part.id)) return bad('partition', (who, many) => [`the work is done on ${who}`, `${who} ${many ? 'have' : 'has'} stopped`])
    for (const s of part.storage) {
      const store = this.dev(s.deviceId)
      if (!store || store.id === part.deviceId) continue
      const out = this.broken(store.id)
      if (out) {
        // A server that writes to both copies itself carries on with one. On IBM i the second copy belongs to the other system.
        const own = this.protections(part).find((p) => { const to = p.kind === 'host-mirror' && isSynchronous(p) ? targetOf(this.env, p, part, this.catalog).device : undefined; return to && to.id !== store.id && this.storeUp(to.id) && (part.osId !== 'ibm-i' || isStorage(to, this.catalog)) })
        if (!own) return bad('storage', (who) => { const is = `the data of ${who} is on ${store.name}`; return [this.dead.get(out.id) === 'power' ? this.cord(out) : `${is}${out === store ? '' : `, which keeps it on ${out.name}`}`, `${is}, which ${this.fate(store.id)}`] })
        lost.push(`${part.name} now writes to one copy of its data instead of two, because ${store.name} ${this.fate(store.id)}`)
        continue
      }
      const maybe = this.behind(store.id)?.maybe.filter((x) => this.dead.has(x)) ?? []
      if (maybe.length) unsure = `which array stands behind ${store.name} is not recorded, and it could be ${list(maybe.map((x) => this.name(x)))}`
      if (s.via === 'npiv' || s.via === 'vscsi') {
        const all = this.on(part.deviceId).filter((p) => p.kind === 'vios'), out = all.filter((p) => this.deadParts.has(p.id))
        if (out.length && out.length === all.length) return bad('vios', (who, many) => { const only = `${who} ${many ? 'reach their' : 'reaches its'} disks only through ${list(out.map((p) => p.name))}`; return [only, `${only}, which ${out.length === 1 ? 'has' : 'have'} stopped`] })
        if (out.length) lost.push(`${list(out.map((p) => p.name))} has stopped, leaving ${part.name} with ${list(all.filter((p) => !out.includes(p)).map((p) => p.name))} alone`)
      }
      const over = ['iscsi', 'nfs', 'smb', 'nvme-of', 'cloud'].includes(s.via) ? [...SAN, ...LAN] : SAN, { before, after } = this.routes(part.deviceId, store.id, over)
      const gone = () => this.missing(before, [part.deviceId, store.id])
      if (before.length && !after.length) return bad('path', (who, many) => [`${who} ${many ? 'reach' : 'reaches'} ${store.name} only through ${gone()}`, `${who} ${many ? 'have' : 'has'} no path left to ${store.name}: ${gone()} ${before.length > 1 ? 'are' : 'is'} out`], this.guessed(before.flat(), [part.deviceId, store.id], over))
      if (after.length < before.length) lost.push(`${host?.name ?? part.name} has ${count(after.length)} ${after.length === 1 ? 'path' : 'paths'} left to ${store.name} instead of ${count(before.length)}, without ${gone()}`)
    }
    if (host && this.halfPower.has(host.siteId)) lost.push(`${this.siteOf(host.id)!.name} runs on its last power feed${this.cords.length ? `. We assume that ${this.fed()}, but that is not recorded, so check it` : ''}`)
    return { part, ok: true, cause: '', dependsOn: '', lost, ...(unsure ? { unsure } : {}) }
  }

  /** "SW1 and SW2 have two power supplies each": what a lost power feed drill takes for granted. Vital: only what the work itself runs on. */
  fed(vital = false) {
    const some = this.cords.filter((d) => !vital || !['tape-library', 'virtual-tape', 'backup-appliance', 'management-console'].includes(this.category(d.id) ?? '')).map((d) => d.name)
    return some.length ? `${list(some, vital ? 3 : 5)} ${some.length === 1 ? 'has two power supplies' : 'have two power supplies each'}` : ''
  }

  /** Whether people can still reach a server over the network. */
  users(hostId: string): Reach {
    return this.reached.get(hostId) ?? this.reached.set(hostId, this.findUsers(hostId)).get(hostId)!
  }

  private findUsers(hostId: string): Reach {
    const boxes = (g: Graph) => [...g.reach(hostId, LAN)].filter((x) => { const c = this.category(x); return c ? LAN_BOX.has(c) : x !== hostId && !this.on(x).length }) // an unrecognised box with nothing on it is taken for a switch
    const before = this.base.edges.get(hostId) ?? this.base.edges.set(hostId, boxes(this.base.graph)).get(hostId)!
    const out = before.filter((x) => this.dead.has(x)), by = out.length ? list(out.map((x) => this.name(x))) : 'a cable'
    if (!before.length) return { cut: null, by, lost: [], guessed: false }
    const after = !this.gone.size || this.sameWays(hostId) ? before : boxes(this.after), web = () => this.env.links.filter((l) => LAN.includes(l.purpose) && [l.a, l.b].some((x) => x === hostId || before.includes(x)))
    if (!after.length) return { cut: 'all', by, lost: [], guessed: this.guessed(web(), [hostId], LAN) }
    const isEdge = (x: string) => ['firewall', 'router'].includes(this.category(x) ?? ''), edges = before.filter(isEdge), left = after.filter(isEdge)
    // A switch that still answers serves the people in the building. Only the way in from outside is gone.
    if (edges.length && !left.length) return { cut: 'remote', by, lost: [], guessed: edges.some((x) => !this.dead.has(x)) && this.guessed(web(), edges, LAN) }
    const goal = left[0] ?? after[0]!, r = this.routes(hostId, goal, LAN)
    return { cut: null, by, lost: r.after.length < r.before.length ? [`${this.name(hostId)} has fewer network paths left, without ${by}`] : [], guessed: false }
  }
}
