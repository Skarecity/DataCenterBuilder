import type { Catalog } from '@/catalog/load'
import type { Device, Environment, Link, Partition, Protection } from '@/model/environment'
import { protectionsFor, targetOf } from './drills-protection'
import type { Fault } from './drills-types'
import { count, list } from './flows-text'
import { archOf, categoryOf, graph, LAN, SAN, type Graph, type Purpose } from './graph'

/** The environment after the faults: what is gone, and what each partition can still reach. */

export type Trouble = 'data' | 'host' | 'partition' | 'storage' | 'vios' | 'path'
export interface Reach { cut: 'remote' | 'all' | null; by: string; lost: string[] }
export interface Health { part: Partition; ok: boolean; why?: Trouble; cause: string; dependsOn: string; lost: string[] }

/** Work that is the same for every drill on one environment. */
export interface Baseline {
  graph: Graph; routes: Map<string, Link[][]>; edges: Map<string, string[]>; standby: Map<string, boolean>
  category: Map<string, string | undefined>; arch: Map<string, ReturnType<typeof archOf>>; on: Map<string, Partition[]>; covered: Map<string, Protection[]>
}
export function baseline(env: Environment, catalog: Catalog): Baseline {
  const on = new Map<string, Partition[]>()
  for (const p of env.partitions) { const at = on.get(p.deviceId); if (at) at.push(p); else on.set(p.deviceId, [p]) }
  return {
    graph: graph(env, undefined, catalog), routes: new Map(), edges: new Map(), standby: new Map(), on, covered: new Map(),
    category: new Map(env.devices.map((d) => [d.id, categoryOf(d, catalog)])), arch: new Map(env.devices.map((d) => [d.id, archOf(d, env, catalog)])),
  }
}

const SAN_BOX = new Set(['san-switch', 'san-director', 'san-extension'])
const LAN_BOX = new Set(['lan-switch', 'router', 'firewall', 'load-balancer'])

export class World {
  readonly dead = new Map<string, 'failed' | 'site' | 'power'>() // devices
  readonly lostSites = new Set<string>()
  readonly deadParts = new Set<string>()
  readonly wrecked = new Set<string>() // partitions whose data was damaged by mistake
  readonly names: string[] = [] // what failed, for the headline
  readonly unknown: string[] = []
  dwellDays: number | undefined
  readonly after: Graph
  private readonly gone: Set<string>
  private readonly halfPower = new Set<string>()
  private readonly devices: Map<string, Device>
  private readonly parts: Map<string, Partition>
  private readonly seen = new Map<string, Health>()
  private readonly reached = new Map<string, Reach>()

  constructor(readonly env: Environment, readonly catalog: Catalog, readonly faults: Fault[], readonly base: Baseline = baseline(env, catalog)) {
    this.devices = new Map(env.devices.map((d) => [d.id, d]))
    this.parts = new Map(env.partitions.map((p) => [p.id, p]))
    const links = new Set<string>(), feeds = new Map<string, Set<string>>()
    for (const f of faults) this.apply(f, links, feeds)
    for (const [siteId, lost] of feeds) this.cutPower(siteId, lost.size)
    this.gone = new Set([...this.dead.keys(), ...links])
    this.after = this.gone.size ? graph(env, this.gone, catalog) : this.base.graph
  }

  dev(id: string | undefined) { return id ? this.devices.get(id) : undefined }
  part(id: string) { return this.parts.get(id) }
  name(id: string | undefined) { return this.dev(id)?.name ?? id ?? 'an unnamed device' }
  site(id: string | undefined) { return this.env.sites.find((s) => s.id === id) }
  siteOf(deviceId: string | undefined) { return this.site(this.dev(deviceId)?.siteId) }
  alive(deviceId: string | undefined) { return !!deviceId && this.devices.has(deviceId) && !this.dead.has(deviceId) }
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
      const l = this.env.links.find((x) => x.id === f.id)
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
    // Which feed a single cord hangs on is not recorded, so the unlucky case is taken.
    for (const d of this.env.devices) if (d.siteId === siteId && !this.dead.has(d.id) && (dark || d.config.powerFeeds === 1)) this.dead.set(d.id, 'power')
  }

  /** Why a device is out, in words that fit after its name. */
  fate(id: string) {
    const why = this.dead.get(id)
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

  /** What was lost on the way, named for people. */
  missing(before: Link[][], ends: string[]) {
    const gone = [...new Set(before.flat().flatMap((l) => [l.a, l.b]))].filter((x) => !ends.includes(x) && this.dead.has(x)).map((x) => this.name(x))
    return gone.length ? list(gone) : 'a cable'
  }

  health(part: Partition): Health {
    const hit = this.seen.get(part.id)
    if (hit) return hit
    const h = this.check(part)
    this.seen.set(part.id, h)
    return h
  }

  private check(part: Partition): Health {
    const lost: string[] = [], host = this.dev(part.deviceId)
    const bad = (why: Trouble, dependsOn: string, cause: string): Health => ({ part, ok: false, why, cause, dependsOn, lost })
    if (host && this.dead.has(host.id)) return bad('host', this.dead.get(host.id) === 'power' ? this.cord(host) : `${part.name} runs on ${host.name}`, `${part.name} runs on ${host.name}, which ${this.fate(host.id)}`)
    if (this.dwellDays !== undefined) return bad('data', `${part.name} can be reached by an attacker`, `the data of ${part.name} is encrypted`)
    if (this.wrecked.has(part.id)) return bad('data', `administrators can change the data on ${part.name}`, `data on ${part.name} was deleted or damaged`)
    if (this.deadParts.has(part.id)) return bad('partition', `the work is done on ${part.name}`, `${part.name} has stopped`)
    for (const s of part.storage) {
      const store = this.dev(s.deviceId)
      if (!store || store.id === part.deviceId) continue
      if (this.dead.has(store.id)) {
        const own = this.protections(part).find((p) => p.kind === 'host-mirror' && this.alive(targetOf(this.env, p, part, this.catalog).device?.id) && targetOf(this.env, p, part, this.catalog).device!.id !== store.id)
        if (!own) return bad('storage', this.dead.get(store.id) === 'power' ? this.cord(store) : `the data of ${part.name} is on ${store.name}`, `the data of ${part.name} is on ${store.name}, which ${this.fate(store.id)}`)
        lost.push(`${part.name} now writes to one copy of its data instead of two, because ${store.name} ${this.fate(store.id)}`)
        continue
      }
      if (s.via === 'npiv' || s.via === 'vscsi') {
        const all = this.on(part.deviceId).filter((p) => p.kind === 'vios'), out = all.filter((p) => this.deadParts.has(p.id))
        if (out.length && out.length === all.length) return bad('vios', `${part.name} reaches its disks only through ${list(out.map((p) => p.name))}`, `${part.name} reaches its disks only through ${list(out.map((p) => p.name))}, which ${out.length === 1 ? 'has' : 'have'} stopped`)
        if (out.length) lost.push(`${list(out.map((p) => p.name))} has stopped, leaving ${part.name} with ${list(all.filter((p) => !out.includes(p)).map((p) => p.name))} alone`)
      }
      const { before, after } = this.routes(part.deviceId, store.id, ['iscsi', 'nfs', 'smb', 'nvme-of', 'cloud'].includes(s.via) ? [...SAN, ...LAN] : SAN)
      if (before.length && !after.length) return bad('path', `${part.name} reaches ${store.name} only through ${this.missing(before, [part.deviceId, store.id])}`, `${part.name} has no path left to ${store.name}: ${this.missing(before, [part.deviceId, store.id])} ${before.length > 1 ? 'are' : 'is'} out`)
      if (after.length < before.length) lost.push(`${host?.name ?? part.name} has ${count(after.length)} ${after.length === 1 ? 'path' : 'paths'} left to ${store.name} instead of ${count(before.length)}, without ${this.missing(before, [part.deviceId, store.id])}`)
    }
    if (host && this.halfPower.has(host.siteId)) lost.push(`${this.siteOf(host.id)!.name} runs on its last power feed`)
    return { part, ok: true, cause: '', dependsOn: '', lost }
  }

  /** Whether people can still reach a server over the network. */
  users(hostId: string): Reach {
    return this.reached.get(hostId) ?? this.reached.set(hostId, this.findUsers(hostId)).get(hostId)!
  }

  private findUsers(hostId: string): Reach {
    const boxes = (g: Graph) => [...g.reach(hostId, LAN)].filter((x) => { const c = this.category(x); return c ? LAN_BOX.has(c) : x !== hostId && !this.on(x).length }) // an unrecognised box with nothing on it is taken for a switch
    const before = this.base.edges.get(hostId) ?? this.base.edges.set(hostId, boxes(this.base.graph)).get(hostId)!
    const out = before.filter((x) => this.dead.has(x)), by = out.length ? list(out.map((x) => this.name(x))) : 'a cable'
    if (!before.length) return { cut: null, by, lost: [] }
    const after = this.after === this.base.graph ? before : boxes(this.after)
    if (!after.length) return { cut: 'all', by, lost: [] }
    const isEdge = (x: string) => ['firewall', 'router'].includes(this.category(x) ?? ''), edges = before.filter(isEdge), left = after.filter(isEdge)
    if (edges.length && !left.length) {
      const inside = this.env.links.some((l) => LAN.includes(l.purpose) && [[l.a, l.b], [l.b, l.a]].some(([e, n]) => edges.includes(e!) && this.dead.has(e!) && after.includes(n!)))
      return { cut: inside ? 'remote' : 'all', by, lost: [] }
    }
    const goal = left[0] ?? after[0]!, r = this.routes(hostId, goal, LAN)
    return { cut: null, by, lost: r.after.length < r.before.length ? [`${this.name(hostId)} has fewer network paths left, without ${by}`] : [] }
  }

  /** Protections that worked before the fault and cannot run now. */
  brokenProtections(part: Partition): string[] {
    return this.protections(part).flatMap((p) => {
      if (p.kind === 'cluster-ha' || p.kind === 'restart-ha') return []
      const t = targetOf(this.env, p, part, this.catalog), to = t.device?.id
      if (to && this.dead.has(to)) return [`${p.name} cannot run, because ${t.device!.name} ${this.fate(to)}`]
      if (!to && t.site && this.lostSites.has(t.site.id)) return [`${p.name} cannot run, because ${t.site.name} is lost`]
      const from = ['active-active', 'sync-mirror', 'async-mirror'].includes(p.kind) ? p.fromDeviceId ?? part.storage[0]?.deviceId : part.deviceId
      if (!to || !from || to === from) return []
      const all = ['replication', 'backup', ...SAN, ...LAN] as const
      return this.base.graph.path(from, to, all) && !this.after.path(from, to, all) ? [`${p.name} cannot run, because ${this.name(from)} no longer reaches ${t.device!.name}`] : []
    })
  }
}
