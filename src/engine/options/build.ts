import type { Catalog } from '@/catalog/load'
import { Device, Link, Partition, Protection, Site, SoftwareInstall, type Assumption, type Environment } from '@/model/environment'
import type { z } from 'zod'
import { CHANGED, Ctx, PROPOSED } from '../findings/context'
import { bestLevel, cannotRun, normalVersion } from '../findings/lifecycle'
import { LAN } from '../graph'
import { current } from './landing'

/** Why a field has its value. Where the value could not be worked out, what to show in its place, with the reason. */
export type Reasons = Record<string, string | { value: string; why: string }>
type Input<T extends z.ZodType> = Omit<z.input<T>, 'id' | 'assumed'> & { why?: Reasons }
type Kind = 'sites' | 'devices' | 'partitions' | 'links' | 'protections' | 'software'
type Changes = { [K in Kind]: Partial<Environment[K][number]> }

export const isApplied = (env: Environment, optionId: string) => ([env.sites, env.devices, env.partitions, env.links, env.protections, env.software] as { assumed: Assumption[] }[][]).some((l) => l.some((x) => x.assumed.some((a) => (a.field === PROPOSED || a.field === CHANGED) && a.value === optionId)))

/**
 * Edits a copy of an environment. The original is never touched. Everything added has a fresh id, carries the name of
 * the proposal, and lists each value that was picked rather than read, so the client can correct it.
 */
export class Build {
  private ctx?: Ctx
  private used?: Set<string>
  private readonly last = new Map<string, number>()
  constructor(public env: Environment, readonly catalog: Catalog, readonly today: string, readonly by: { id: string; title: string }) {}

  /** The environment as it stands now, with everything built so far. */
  get c(): Ctx { return (this.ctx ??= new Ctx(this.env, this.catalog, this.today)) }
  device(id: string | undefined) { return this.c.devices.get(id ?? '') }
  part(id: string) { return this.c.partitions.get(id) }
  parts(ids: string[]) { return ids.map((x) => this.part(x)).filter((p): p is Partition => !!p) }
  site(id: string | undefined) { return this.c.sites.get(id ?? '') }

  /** Why each value was picked. Where a size could not be picked, the note says what is missing in place of the value. A reason alone is never written: it would show as an empty line. */
  private notes(why: Reasons = {}, values: object = {}, field = PROPOSED): Assumption[] {
    const picked = (key: string) => (values as Record<string, unknown>)[key] ?? ((values as { config?: Record<string, unknown> }).config ?? {})[key]
    return [{ field, value: this.by.id, why: `Part of the proposal "${this.by.title}".` }, ...Object.entries(why).flatMap(([key, w]) => (typeof w !== 'string' ? [{ field: key, ...w }] : picked(key) === undefined ? [] : [{ field: key, value: String(picked(key)), why: w }]))]
  }
  /** The same ids as newId in model/edit.ts, without reading the whole environment again for each of a thousand items. */
  private newId(name: string): string {
    const e = this.env, used = (this.used ??= new Set([e.sites, e.racks, e.devices, e.partitions, e.workloads, e.links, e.protections, e.software].flat().map((x) => x.id)))
    const base = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'item'
    for (let n = this.last.get(base) ?? 1; ; n++) { const id = n === 1 ? base : `${base}-${n}`; if (!used.has(id)) { this.last.set(base, n); return id } }
  }
  private push<K extends Kind>(kind: K, item: Environment[K][number]): string {
    this.env = { ...this.env, [kind]: [...this.env[kind], item] }
    this.ctx = undefined
    this.used?.add(item.id)
    return item.id
  }
  addSite({ why, ...x }: Input<typeof Site>) { return this.push('sites', Site.parse({ ...x, id: this.newId(x.name), assumed: this.notes(why, x) })) }
  addDevice({ why, ...x }: Input<typeof Device>) { return this.push('devices', Device.parse({ ...x, id: this.newId(x.name), assumed: this.notes(why, x) })) }
  addPartition({ why, ...x }: Input<typeof Partition>) { return this.push('partitions', Partition.parse({ ...x, id: this.newId(x.name), assumed: this.notes(why, x) })) }
  addProtection({ why, ...x }: Input<typeof Protection>) { return this.push('protections', Protection.parse({ ...x, id: this.newId(x.name), assumed: this.notes(why, x) })) }
  addSoftware({ why, ...x }: Input<typeof SoftwareInstall>) {
    const had = this.env.software.find((s) => s.productId === x.productId && s.label === x.label && s.on.kind === x.on.kind && s.on.id === x.on.id)
    return had?.id ?? this.push('software', SoftwareInstall.parse({ ...x, id: this.newId(x.productId ?? x.label ?? 'software'), assumed: this.notes(why, x) }))
  }
  /** One cable bundle. A second one between the same two ends for the same purpose and fabric is not added. */
  addLink({ why, ...x }: Input<typeof Link>) {
    const had = this.env.links.find((l) => l.purpose === x.purpose && l.fabric === x.fabric && ((l.a === x.a && l.b === x.b) || (l.a === x.b && l.b === x.a)))
    return had?.id ?? this.push('links', Link.parse({ ...x, id: this.newId(`link-${x.a}-${x.b}`), assumed: this.notes(why, x) }))
  }

  /** Changes one item in place, so that everything pointing at it still does. */
  change<K extends Kind>(kind: K, id: string, change: Changes[K], why?: Reasons) {
    const list = this.env[kind] as (Environment[K][number])[]
    if (!list.some((x) => x.id === id)) return
    const fields = new Set([...Object.keys(change), ...Object.keys(why ?? {})])
    this.env = { ...this.env, [kind]: list.map((x) => (x.id === id ? { ...x, ...change, assumed: [...x.assumed.filter((a) => !fields.has(a.field) && !(a.field === CHANGED && a.value === this.by.id)), ...this.notes(why, change, CHANGED)] } : x)) }
    this.ctx = undefined
  }
  replaceWith(env: Environment) { this.env = env; this.ctx = undefined; this.used = undefined; this.last.clear() }

  /** A name nobody else uses, for people to recognise: "PRODI-DR", then "PRODI-DR2". */
  freeName(name: string): string {
    const used = new Set([...this.env.devices, ...this.env.partitions, ...this.env.sites].map((x) => x.name.toLowerCase()))
    for (let n = 1; ; n++) { const s = n === 1 ? name : `${name}${/\d$/.test(name) ? '-' : ''}${n}`; if (!used.has(s.toLowerCase())) return s }
  }

  /**
   * Raises partitions to a level the machine runs, together with their neighbours at the same level, since test systems go first.
   * They stay where they are as well, so the level has to suit both machines.
   */
  liftFor(partitionIds: string[], productId: string) {
    for (const p of this.parts(partitionIds)) if (cannotRun(this.catalog, p.osId, p.osVersion, productId)) {
      const to = bestLevel(this.catalog, p.osId!, [this.c.hostOf(p), productId], this.today, p.osVersion, true)?.v.version
      if (to) this.liftTo(this.c.on(p.deviceId).filter((q) => q.osId === p.osId && normalVersion(q.osVersion ?? '') === normalVersion(p.osVersion!)).map((q) => q.id), to, `${this.catalog.nameOf(productId)} does not run ${p.osVersion}.`)
    }
  }
  liftTo(partitionIds: string[], version: string, why: string) { for (const id of partitionIds) this.change('partitions', id, { osVersion: version }, { osVersion: why }) }

  /** Switches at a site that carry storage traffic, one for each fabric. Adds what is missing when asked to. */
  fabrics(siteId: string, create: boolean): { A?: string; B?: string } {
    const boxes = this.env.devices.filter((d) => d.siteId === siteId && this.c.is(d, 'san-switch', 'san-director'))
    const of = (f: 'A' | 'B') => boxes.find((d) => this.env.links.some((l) => l.fabric === f && (l.a === d.id || l.b === d.id)))?.id
    let A = of('A'), B = of('B')
    if (B && B === A) B = undefined
    A ??= boxes.find((d) => d.id !== B)?.id
    B ??= boxes.find((d) => d.id !== A)?.id
    if (!create) return { A, B }
    const like = boxes[0]?.productId ?? this.env.devices.find((d) => this.c.is(d, 'san-switch'))?.productId, product = current(this.catalog, like) ?? 'ibm-san24b-6', near = this.site(siteId)!.name
    const make = (f: string) => this.addDevice({ name: this.freeName(`SAN-${f}${boxes.length || this.env.devices.some((d) => d.name === `SAN-${f}`) ? `-${near.split(' ')[0]!.toUpperCase()}` : ''}`), siteId, productId: product, category: 'san-switch', why: { productId: like === product ? 'The same model as the switches they have.' : 'A small current switch, enough for these connections.' } })
    A ??= make('A'); B ??= make('B')
    return { A, B }
  }
  /** Connects a machine to both storage fabrics at its site. */
  attachSan(deviceId: string, create = true) {
    const d = this.device(deviceId)
    if (!d) return
    const f = this.fabrics(d.siteId, create)
    for (const x of ['A', 'B'] as const) if (f[x]) {
      // A cable that was listed without a fabric name is still a cable.
      if (this.env.links.some((l) => l.purpose === 'san' && [l.a, l.b].includes(deviceId) && [l.a, l.b].includes(f[x]!))) continue
      const like = this.env.links.find((l) => l.purpose === 'san' && [l.a, l.b].includes(f[x]!) && l.speedGb)?.speedGb
      this.addLink({ a: deviceId, b: f[x]!, kind: 'fc', purpose: 'san', fabric: x, count: 2, speedGb: like ?? 32, why: { speedGb: like ? 'The speed of the other connections on this switch.' : 'The usual speed for new equipment.' } })
    }
  }
  /** Connects a server to every network switch at its site. */
  attachLan(deviceId: string) {
    const d = this.device(deviceId)
    if (!d) return
    for (const s of this.env.devices.filter((x) => x.siteId === d.siteId && x.id !== deviceId && this.c.is(x, 'lan-switch'))) this.addLink({ a: deviceId, b: s.id, kind: 'eth', purpose: 'lan', speedGb: 10, count: 2, why: { speedGb: 'A common speed for server connections.' } })
  }
  /** Something at the site that already faces the network, or a switch added for the purpose. */
  networkEdge(siteId: string, create = true): string | undefined {
    const here = this.env.devices.filter((x) => x.siteId === siteId)
    const found = (['lan-switch', 'router', 'firewall'] as const).map((k) => here.find((d) => this.c.is(d, k))).find(Boolean)
    if (found || !create) return found?.id
    const like = this.env.devices.find((d) => this.c.is(d, 'lan-switch') && this.catalog.product(d.productId)?.status !== 'end-of-support')
    return this.addDevice({ name: this.freeName(`LAN-${this.site(siteId)!.name.split(' ')[0]!.toUpperCase()}`), siteId, productId: like?.productId ?? 'cisco-nexus-93180yc-fx3', category: 'lan-switch', why: { productId: like ? 'The same model as the main site.' : 'A common current model. Any make will do.' } })
  }
  /** A line between two sites for users and, unless one is given, for copies as well. Two paths, encrypted. */
  joinSites(a: string, b: string) {
    const site = (id: string) => this.device(id)?.siteId
    const network = (id: string) => { const d = this.device(id); return !!d && (['lan-switch', 'router', 'firewall'] as const).some((k) => this.c.is(d, k)) }
    // A line between two network boxes carries whatever is sent over it, even when the notes mention it only for copies.
    if (this.env.links.some((l) => [site(l.a), site(l.b)].includes(a) && [site(l.a), site(l.b)].includes(b) && (LAN.includes(l.purpose) || (l.purpose === 'replication' && l.kind !== 'fc' && network(l.a) && network(l.b))))) return
    const x = this.networkEdge(a), y = this.networkEdge(b), cloud = this.site(b)?.kind === 'cloud'
    if (x && y) this.addLink({ a: x, b: y, kind: 'wan', purpose: cloud ? 'cloud' : 'wan', count: 2, speedGb: 1, encrypted: true, ...(this.site(b)?.distanceKm ? { distanceKm: this.site(b)!.distanceKm } : {}), why: { speedGb: 'A starting point. The real figure comes from how much data changes in the busiest hour.', count: 'Two lines from different carriers, so that one cut does not stop the copying.' } })
  }
}
