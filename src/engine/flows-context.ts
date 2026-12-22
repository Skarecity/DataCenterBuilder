import type { Catalog } from '@/catalog/load'
import type { LimitId } from '@/catalog/registry'
import type { Device, Environment, Link, Partition, Protection, StorageAttach, Workload } from '@/model/environment'
import type { Basis, Hop, Range } from './flows-types'
import { holdsDatabase } from './flows-technique'
import { categoryOf, crossing, graph, LAN, SAN, type Graph, type Purpose } from './graph'
import { byId } from './by-id'

const IP_KINDS = new Set(['eth', 'wan', 'internet']), FC_KINDS = new Set(['fc', 'ficon', 'sas', 'coupling'])
const SAN_BOXES = ['san-switch', 'san-director', 'san-extension']

/** What every flow builder needs: names, times, and a way to move data along the recorded links. */
export class Ctx {
  readonly caveats = new Set<string>()
  readonly g: Graph
  private ipGraph: Graph | undefined
  private readonly devices: Map<string, Device>
  private readonly parts: Map<string, Partition>

  constructor(readonly env: Environment, readonly catalog: Catalog, readonly workload: Workload) {
    this.g = graph(env, undefined, catalog)
    this.devices = new Map(env.devices.map((d) => [d.id, d]))
    this.parts = new Map(env.partitions.map((p) => [p.id, p]))
  }

  dev(id: string | undefined) { return id ? this.devices.get(id) : undefined }
  part(id: string | undefined) { return id ? this.parts.get(id) : undefined }
  name(id: string) { return this.dev(id)?.name ?? id }
  siteName(deviceId: string) { return byId(this.env.sites, this.dev(deviceId)?.siteId)?.name ?? 'the site' }
  is(id: string, ...categories: string[]) { const d = this.dev(id); return !!d && categories.includes(categoryOf(d, this.catalog) ?? '') }

  /** Ethernet only. Servers copy to each other over the network, never over the Fibre Channel SAN. */
  get ip(): Graph {
    const san = this.env.devices.filter((d) => this.is(d.id, ...SAN_BOXES)).map((d) => d.id)
    return this.ipGraph ??= graph(this.env, new Set([...san, ...this.env.links.filter((l) => FC_KINDS.has(l.kind)).map((l) => l.id)]), this.catalog)
  }

  /** A sourced figure when the catalog has one for this very product, otherwise the textbook range. `whose`: a product id, or the kind of box the figure names. */
  time(id: LimitId, typical: Range, whose: string | undefined, perUnit = 1): { us: Range; basis: Basis } {
    const limit = this.catalog.limits.get(id), known = limit && (!limit.appliesTo.length || limit.appliesTo.includes(whose ?? '')) ? limit : undefined
    if (known) this.caveats.add('Published figures are for a system that is not busy. Queues on a loaded system add to them.')
    return known ? { us: { min: known.value * perUnit, max: known.value * perUnit }, basis: 'catalog' } : { us: typical, basis: 'typical' }
  }

  /** Virtual I/O Servers on the machine a partition runs on. */
  vios(part: Partition) { return this.env.partitions.filter((p) => p.kind === 'vios' && p.deviceId === part.deviceId) }

  /** The partition whose storage carries the data: the database tier, or whatever has storage. */
  dataPartition(): Partition | undefined {
    const of = (tiers: string[]) => this.workload.members.filter((m) => tiers.includes(m.tier)).map((m) => this.part(m.partitionId)).filter((p): p is Partition => !!p)
    const all = [...of(['db']), ...of(['all']), ...of(['app']), ...of(['web'])]
    return all.find((p) => this.attach(p)) ?? all[0]
  }
  hasDatabase(part: Partition) { return holdsDatabase(this.env, this.workload, part) }
  attach(part: Partition): StorageAttach | undefined { return part.storage.find((s) => this.devices.has(s.deviceId)) }

  /** The first matching protection, looking at the data tier before the others. */
  protection(match: (p: Protection) => boolean, covers: (env: Environment, p: Protection, part: Partition) => boolean): { p: Protection; part: Partition } | undefined {
    const data = this.dataPartition()
    const parts = [data, ...this.workload.members.map((m) => this.part(m.partitionId))].filter((p): p is Partition => !!p)
    for (const part of parts) {
      const found = this.env.protections.filter((p) => match(p) && covers(this.env, p, part))
      const p = found.find((x) => x.immutable || x.kind === 'immutable-snapshot') ?? found[0]
      if (!p) continue
      if (found.length > 1) this.caveats.add(`${part.name} is also covered by ${found.filter((x) => x !== p).map((x) => x.name).join(', ')}, which is not shown here.`)
      return { p, part }
    }
    return undefined
  }
}

/** Purposes to search for storage traffic, narrow first. */
export function storagePath(ctx: Ctx, a: string, b: string, attach: StorageAttach): Link[] | null {
  const tries: (readonly Purpose[])[] = ['iscsi', 'nfs', 'smb', 'nvme-of'].includes(attach.via) ? [SAN, [...SAN, 'lan']] : attach.via === 'cloud' ? [[...SAN, ...LAN]] : [SAN]
  for (const t of [...tries, [...SAN, 'replication']] as (readonly Purpose[])[]) {
    const hit = ctx.g.path(a, b, t, 'A') ?? ctx.g.path(a, b, t, 'B') ?? ctx.g.path(a, b, t)
    if (hit) return hit
  }
  return null
}


export interface Travel {
  waiting: boolean
  back?: boolean // an answer returning, rather than a request going out
  cargo: string // "the request", "the data"
  first: Pick<Hop, 'title' | 'what' | 'why'> & Partial<Hop> // how the sending device puts it on the wire
  rate?: (l: Link) => number | undefined // copies: carry rates instead of times
}

/** One hop per cable, in order. Distance, where there is any, gets its own hop so its cost is visible. */
export function travel(ctx: Ctx, from: string, to: string, path: Link[] | null, t: Travel): Hop[] {
  if (from === to) return []
  if (!path) {
    const [a, b] = t.back ? [to, from] : [from, to]
    ctx.caveats.add(`No link between ${ctx.name(a)} and ${ctx.name(b)} is recorded, so the route between them is assumed and its switches are not shown.`)
    const sender: Hop = { basis: 'typical', ...t.first, deviceId: from, waiting: t.waiting }
    if (ctx.dev(from)?.siteId === ctx.dev(to)?.siteId || t.rate) return [{ ...sender, toDeviceId: to }]
    const assumed: Link = { id: '', a: from, b: to, kind: 'dark-fibre', purpose: 'wan', count: 1, assumed: [] }
    return [sender, light(ctx, from, to, assumed, crossing(ctx.env, assumed) ?? { from: 'unknown' }, t)]
  }
  const hops: Hop[] = []
  let at = from
  path.forEach((l, i) => {
    const next = l.a === at ? l.b : l.a
    const far = crossing(ctx.env, l)
    const sender: Hop = i === 0
      ? { basis: 'typical', ...t.first, deviceId: from, waiting: t.waiting }
      : { ...forwarder(ctx, at, next, [path[i - 1]!, l], t), deviceId: at, waiting: t.waiting }
    const rate = t.rate?.(l)
    if (t.rate) delete sender.us
    if (far && !t.rate) hops.push(sender, light(ctx, at, next, l, far, t))
    else hops.push({ ...sender, toDeviceId: next, linkId: l.id, ...(rate ? { rateMBs: rate } : {}) })
    at = next
  })
  return hops
}

function light(ctx: Ctx, from: string, to: string, l: Link, far: NonNullable<ReturnType<typeof crossing>>, t: Travel): Hop {
  const [a, b] = [ctx.name(from), ctx.name(to)]
  const [near, distant] = t.back ? [b, a] : [a, b] // same wording in both directions, so caveats do not repeat
  const base = { deviceId: from, toDeviceId: to, ...(l.id ? { linkId: l.id } : {}), component: 'optics' as const, waiting: t.waiting, basis: 'physics' as const }
  const perKm = ctx.catalog.limit('fibre-latency-us-per-km-oneway', 5)
  const why = `Light in glass takes about ${perKm} microseconds per kilometer, each way. A faster link carries more at once but does not shorten this.`
  if (far.rttMs !== undefined) {
    const us = (far.rttMs * 1000) / 2
    return { ...base, title: 'The link is crossed', what: `${a} to ${b} takes half of the ${far.rttMs} ms round trip recorded for this link.`, why, us: { min: us, max: us }, stated: true }
  }
  if (far.km === undefined) {
    ctx.caveats.add(`The distance between ${near} and ${distant} is not recorded, so the time to cross it is left out. Every kilometer adds ${perKm * 2} microseconds to a round trip.`)
    return { ...base, title: 'The distance is crossed', what: `The signal travels from ${a} to ${b}. The distance is not recorded, so no time is given.`, why }
  }
  if (far.from === 'site') ctx.caveats.add(`Uses the ${far.km} km between the sites. Cable routes are usually longer than the map distance.`)
  if (l.kind === 'wan' || l.kind === 'internet') ctx.caveats.add(`The link between ${near} and ${distant} crosses a carrier network, whose equipment adds to the light time shown. A measured round trip would replace it.`)
  const us = far.km * perKm
  return { ...base, title: 'Light covers the distance', what: `The signal crosses ${far.km} km of fiber from ${a} to ${b}.`, why, us: { min: us, max: us } }
}

/** What a switch, router or firewall does with traffic passing through it. The box decides the words, not the cable: a network switch can feed dark fibre. */
function forwarder(ctx: Ctx, at: string, next: string, links: [Link, Link], t: Travel): Omit<Hop, 'deviceId' | 'waiting'> {
  const [me, to] = [ctx.name(at), ctx.name(next)]
  if (ctx.is(at, 'firewall')) return { component: 'processor', title: 'Firewall checks the traffic', what: `${me} checks the connection against its rules and passes ${t.cargo} to ${to}.`, why: 'Only traffic the rules allow gets through, so a machine outside cannot simply open a connection to a server.', us: { min: 10, max: 100 }, basis: 'typical' }
  if (ctx.is(at, 'load-balancer')) return { component: 'processor', title: 'Load balancer picks a server', what: `${me} sends ${t.cargo} to ${to}, one of the servers that can handle it.`, why: 'Spreading work lets a server fail or be patched without users noticing.', us: { min: 20, max: 200 }, basis: 'typical' }
  if (ctx.is(at, 'router')) return { component: 'processor', title: 'Router picks the way', what: `${me} reads the destination network and passes ${t.cargo} on towards ${to}.`, why: 'Networks at different sites are separate. A router is what joins them.', us: { min: 10, max: 100 }, basis: 'typical' }
  if (ctx.is(at, 'san-extension')) return { component: 'asic', title: 'Extension carries the SAN', what: `${me} wraps Fibre Channel frames for the long link and sends ${t.cargo} to ${to}.`, why: 'Fibre Channel expects a short, lossless cable. Extension equipment keeps it lossless over distance.', us: { min: 10, max: 100 }, basis: 'typical' }
  if (ctx.is(at, 'wan-optical')) return { component: 'optics', title: 'Optical equipment passes it', what: `${me} puts ${t.cargo} on its own color of light and sends it to ${to}.`, why: 'Several connections share one pair of fibers this way, each on a color of its own.', us: { min: 1, max: 20 }, basis: 'typical' }
  if (t.rate) return { component: 'asic', title: 'Switch passes it on', what: `${me} passes ${t.cargo} on to ${to}.`, why: 'Every link and device on the route has to carry all of the data, so the slowest one sets the pace for the whole copy.', basis: 'typical' }
  const known = categoryOf(ctx.dev(at)!, ctx.catalog), san = SAN_BOXES.includes(known ?? '') || (known !== 'lan-switch' && known !== 'cloud-network' && links.some((l) => FC_KINDS.has(l.kind)))
  if (!san && (known === 'lan-switch' || known === 'cloud-network' || links.some((l) => IP_KINDS.has(l.kind)))) return { component: 'asic', title: t.back ? 'Switch passes it back' : 'Network switch forwards it', what: `${me} looks up which port leads to ${to} and sends ${t.cargo} there.`, why: 'Each switch knows which port leads to which address, so traffic goes only towards the device it is meant for.', ...ctx.time('latency-lan-hop-us', { min: 1, max: 10 }, ctx.dev(at)?.productId) }
  const time = ctx.time('latency-san-hop-us', { min: 0.5, max: 3 }, known === 'san-switch' ? 'Fixed switches' : undefined)
  if (links.some((l) => l.kind === 'ficon')) return { component: 'asic', title: t.back ? 'Director carries it back' : 'Director forwards the frames', what: `${me} connects the channel to ${to} and passes ${t.cargo} across.`, why: 'A FICON director lets many channels share the ports on the storage, and gives each device several ways in.', ...time }
  return t.back
    ? { component: 'asic', title: 'Switch carries it back', what: `${me} passes ${t.cargo} to ${to}, along the same path the request took.`, why: 'A reply keeps to the path of its request. If the path breaks, the missing reply is what tells the sender to try another.', ...time }
    : { component: 'asic', title: 'Switch forwards the frames', what: `${me} reads the destination address in each frame and sends ${t.cargo} to ${to}.`, why: 'Zones set on the switch decide which devices may reach each other. Anything outside its zone is refused here.', ...time }
}

/** How long the application waits. Of two copies written at the same time, only the slower counts. */
export function waitOf(hops: Hop[]): Range {
  const sum = (k: 'min' | 'max', branch?: Hop['branch']) => hops.reduce((n, h) => n + (h.waiting && h.us && h.branch === branch ? h.us[k] : 0), 0)
  const total = (k: 'min' | 'max') => sum(k) + Math.max(sum(k, 'near'), sum(k, 'far'))
  return { min: total('min'), max: total('max') }
}
