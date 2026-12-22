import type { Environment, Link } from '@/model/environment'
import { TRAY, turn, type Routes } from './layout-room'
import type { CableKind, ModelInfo, ModelPort, SceneCable, SceneDevice, SceneRack, Vec3 } from './scene'

/** Strands drawn for one link. A larger count is still true in the environment; the picture stops here. */
export const MAX_STRANDS = 32
const GROUND = 0.03

/** Everything the router needs, in world coordinates. */
export interface CableInput {
  env: Environment
  devices: SceneDevice[]; racks: SceneRack[]
  routes: Map<string, Routes> // by site
  fronts: Map<string, number> // for each site, the line in front of its row where links between sites run
  sideX: number // beside the rows, where a link from one row to another passes
  model: (key: string) => ModelInfo
  powerCables: boolean
}

type Side = -1 | 1 // left or right of the machine as seen from its front; A runs left, B right
interface End { device: SceneDevice; rack?: SceneRack; routes: Routes; row: number; port: ModelPort; side: Side }

/** Colour family of a cable: what it is for first, then how it is made. */
export function cableKind(l: Link): CableKind {
  if (l.purpose === 'mgmt' || l.purpose === 'replication' || l.purpose === 'backup' || l.purpose === 'cloud') return l.purpose
  if (l.kind === 'ficon' || l.kind === 'coupling') return 'ficon'
  if (l.kind === 'sas') return 'sas'
  if (l.kind === 'fc' || (l.kind === 'dark-fibre' && l.purpose !== 'wan' && l.purpose !== 'lan')) return l.fabric === 'B' ? 'fc-b' : 'fc-a'
  return l.kind === 'eth' && l.purpose !== 'wan' ? 'lan' : 'wan'
}

/** Port kinds a link may plug into, best first. */
function portKinds(l: Link, model: string): ModelPort['kind'][] {
  if (l.kind === 'ficon') return ['ficon', 'fc']
  if (l.kind === 'coupling') return ['pcie', 'ficon', 'eth']
  if (l.kind === 'sas') return ['sas', 'fc']
  if (l.kind === 'fc' || (l.kind === 'dark-fibre' && l.purpose !== 'wan' && l.purpose !== 'lan')) return ['fc', 'ficon', 'eth']
  // a LAN switch carries management traffic on its ordinary ports; its own management port is for managing it
  if (l.purpose === 'mgmt' && !/^lan-/.test(model)) return ['mgmt', 'eth']
  return ['eth', 'mgmt']
}

/** Hands out ports: every port of a kind once before any is used twice. */
class Ports {
  private readonly used = new Map<string, number>()
  private readonly order = new Map<string, ModelPort[]>()
  constructor(private readonly model: (key: string) => ModelInfo) {}

  take(d: SceneDevice, kinds: ModelPort['kind'][]): ModelPort {
    const info = this.model(d.model)
    const kind = kinds.find((k) => info.ports.some((p) => p.kind === k)) ?? info.ports.find((p) => p.kind !== 'power')?.kind
    if (!kind) return { id: 'rear', kind: 'eth', pos: [0, info.size[1] / 2, -info.size[2]] }
    const list = this.sorted(info, kind), key = `${d.deviceId}|${kind}`, n = this.used.get(key) ?? 0
    this.used.set(key, n + 1)
    return list[n % list.length]!
  }
  /** Switches fill in order. Everything else alternates halves, so a pair lands on both controllers or adapters. */
  private sorted(info: ModelInfo, kind: ModelPort['kind']): ModelPort[] {
    const key = `${info.key}|${kind}`, known = this.order.get(key)
    if (known) return known
    const all = info.ports.filter((p) => p.kind === kind), half = Math.ceil(all.length / 2)
    const list = /switch|director|patch/.test(info.key) ? all : all.flatMap((_, i) => (i < half ? [all[i]!, all[i + half]] : [])).filter((p) => !!p)
    this.order.set(key, list)
    return list
  }
}

export function routeCables({ env, devices, racks, routes, fronts, sideX, model, powerCables }: CableInput): SceneCable[] {
  const byId = new Map(devices.map((d) => [d.deviceId, d])), rackById = new Map(racks.map((r) => [r.rackId, r]))
  const ports = new Ports(model), lanes = new Map<string, number>(), out: SceneCable[] = []
  const lane = (key: string) => { const n = lanes.get(key) ?? 0; lanes.set(key, n + 1); return n }

  const endAt = (device: SceneDevice, port: ModelPort, fabric?: 'A' | 'B'): End => {
    const site = routes.get(device.siteId)!, rack = device.rackId ? rackById.get(device.rackId) : undefined
    const x = rack ? toFrame(rack, turn(device.position, device.rotationY, port.pos))[0] : port.pos[0]
    return { device, rack, routes: site, row: site.rowOf.get(device.deviceId) ?? 0, port, side: fabric === 'A' ? -1 : fabric === 'B' ? 1 : x <= 0 ? -1 : 1 }
  }
  const add = (cable: Omit<SceneCable, 'lengthM'>) => {
    const points = tidy(cable.points)
    out.push({ ...cable, points, lengthM: +points.slice(1).reduce((n, p, i) => n + Math.abs(p[0] - points[i]![0]) + Math.abs(p[1] - points[i]![1]) + Math.abs(p[2] - points[i]![2]), 0).toFixed(2) })
  }

  for (const link of env.links) {
    const a = byId.get(link.a), b = byId.get(link.b)
    if (!a || !b || a === b) continue
    const kind = cableKind(link)
    for (let i = 0; i < Math.min(link.count, MAX_STRANDS); i++) {
      const from = endAt(a, ports.take(a, portKinds(link, a.model)), link.fabric), to = endAt(b, ports.take(b, portKinds(link, b.model)), link.fabric)
      let points: Vec3[]
      if (from.rack && from.rack === to.rack) {
        const n = lane(`${from.rack.rackId}|${from.side}`)
        points = [...toChannel(from, n), ...toChannel({ ...to, side: from.side }, n).reverse()]
      } else {
        const start = toRun(from, lane), finish = toRun(to, lane), n = lane('run')
        points = from.device.siteId === to.device.siteId ? [...start, ...acrossSite(from, start.at(-1)!, to, finish.at(-1)!, n), ...finish.reverse()]
          : [...start, ...between(toOutside(from, start.at(-1)!, n, fronts.get(from.device.siteId)!), toOutside(to, finish.at(-1)!, n, fronts.get(to.device.siteId)!), n), ...finish.reverse()]
      }
      add({ id: `${link.id}:${i + 1}`, linkId: link.id, kind, fromDeviceId: a.deviceId, toDeviceId: b.deviceId, points })
    }
  }
  if (powerCables) for (const d of devices) powerCords(d)
  return out

  /** Joins two ends that have reached the ground in front of their rows. Between two rows it goes round the nearer side. */
  function between(a: Vec3[], b: Vec3[], n: number): Vec3[] {
    const p = a.at(-1)!, q = b.at(-1)!, x = Math.sign(p[0] + q[0] || 1) * (sideX + (n % 24) * 0.03)
    return [...a, ...(p[2] === q[2] ? [] : [[x, GROUND, p[2]], [x, GROUND, q[2]]] as Vec3[]), ...b.reverse()]
  }

  /** Cords to the strips in the rack's channels, or down through the floor for machines that stand on it. */
  function powerCords(d: SceneDevice) {
    const feeds = env.sites.find((s) => s.id === d.siteId)?.powerFeeds ?? 2
    const inlets = model(d.model).ports.filter((p) => p.kind === 'power').map((p) => endAt(d, p)).sort((x, y) => x.side - y.side)
    if (!d.rackId && !env.sites.some((s) => s.id === d.siteId && s.kind !== 'cloud' && s.role !== 'cloud')) return
    inlets.forEach((end, i) => {
      const feed = feeds === 2 && (inlets.length > 1 ? i >= inlets.length / 2 : end.side > 0) ? 'B' : 'A'
      const e: End = { ...end, side: feed === 'A' ? -1 : 1 }, n = lane(`${d.rackId ?? d.deviceId}|${e.side}`)
      const points = e.rack ? toChannel(e, n) : behind(e, n)
      const last = points.at(-1)!
      points.push(e.rack ? [last[0], last[1] + (last[1] > 1 ? -0.15 : 0.15), last[2]] : [last[0], 0, last[2]])
      add({ id: `power:${d.deviceId}:${i + 1}`, kind: feed === 'A' ? 'power-a' : 'power-b', fromDeviceId: d.deviceId, toDeviceId: `${d.rackId ? `rack-pdu:${d.rackId}` : `floor:${d.siteId}`}:${feed}`, points })
    })
  }
}

/** World point to a rack's own frame. */
function toFrame(at: { position: Vec3; rotationY: number }, p: Vec3): Vec3 {
  return turn([0, 0, 0], -at.rotationY, [p[0] - at.position[0], p[1] - at.position[1], p[2] - at.position[2]])
}

/** From a port, out behind (or in front of) the equipment, sideways, into the vertical channel at the back corner of the rack. */
function toChannel(e: End, n: number): Vec3[] {
  const rack = e.rack!, p = toFrame(rack, turn(e.device.position, e.device.rotationY, e.port.pos))
  const back = -(rack.size[2] - 0.095) - (Math.floor(n / 5) % 10) * 0.008, x = e.side * (0.252 + (n % 5) * 0.009)
  const middle = toFrame(rack, turn(e.device.position, e.device.rotationY, [0, 0, -e.device.size[2] / 2]))[2]
  const out = p[2] < middle ? back : -(0.02 + (n % 5) * 0.008)
  return ([p, [p[0], p[1], out], [x, p[1], out], [x, p[1], back]] as Vec3[]).map((q) => turn(rack.position, rack.rotationY, q))
}

/** From a port of a machine standing on its own, to a point clear of its back or front. */
function behind(e: End, n: number): Vec3[] {
  const { device: d, port } = e, gap = 0.03 + (n % 8) * 0.008
  const out = port.pos[2] < -d.size[2] / 2 ? -d.size[2] - gap : gap
  return ([port.pos, [port.pos[0], port.pos[1], out]] as Vec3[]).map((q) => turn(d.position, d.rotationY, q))
}

/** From a port to the height of the tray, or of the pad for a cloud site. */
function toRun(e: End, lane: (key: string) => number): Vec3[] {
  const points = e.rack ? toChannel(e, lane(`${e.rack.rackId}|${e.side}`)) : behind(e, lane(e.device.deviceId)), last = points.at(-1)!
  return [...points, [last[0], e.routes.y, last[2]]]
}

/** Position of one cable in a run: side A in one half, side B in the other, stacked in layers when it fills up. */
const spread = (n: number, side: Side) => ({ off: side * (0.015 + (n % TRAY.lanes) * 0.008), rise: (Math.floor(n / TRAY.lanes) % 4) * 0.012 })
const lift = (p: Vec3, rise: number): Vec3 => [p[0], p[1] + rise, p[2]]

/** Along the trays from one riser to another. Side A changes row at one end of the room, side B at the other. */
function acrossSite(from: End, a: Vec3, to: End, b: Vec3, n: number): Vec3[] {
  const { off, rise } = spread(n, from.side), r = from.routes, za = r.rows[from.row]! + off, zb = r.rows[to.row]! + off, y = r.y + rise
  const x = (from.side < 0 ? r.westX : r.eastX) + off
  const turnRow: Vec3[] = from.row === to.row ? [] : [[x, y, za], [x, y, zb]]
  return [lift(a, rise), [a[0], y, za], ...turnRow, [b[0], y, zb], lift(b, rise)]
}

/** Along the trays to the carrier panel, out through it, and to the line in front of the sites. */
function toOutside(e: End, a: Vec3, n: number, frontZ: number): Vec3[] {
  const { off, rise } = spread(n, e.side), r = e.routes, z = r.rows[e.row]! + off, y = r.y + rise
  const p = r.panel ?? [r.eastX, r.y, frontZ - 0.6], x = p[0] + off, drop = p[1] + ((n % 8) - 4) * 0.02, step = p[2] + 0.35 + (n % 8) * 0.01
  return [lift(a, rise), [a[0], y, z], [x, y, z], [x, y, p[2]], [x, drop, p[2]], [x, drop, step], [x, GROUND, step], [x, GROUND, frontZ + (n % 24) * 0.03]]
}

/** Rounds to a tenth of a millimetre, then drops repeated points and points in the middle of a straight run. */
function tidy(points: Vec3[]): Vec3[] {
  const out: Vec3[] = []
  for (const raw of points) {
    const last = out.at(-1), before = out.at(-2)
    const p = raw.map((n, i) => { const r = Math.round(n * 1e4) / 1e4 + 0; return last && Math.abs(r - last[i]!) < 1.5e-4 ? last[i]! : r }) as Vec3
    if (last && p.every((n, i) => n === last[i])) continue
    if (last && before && direction(before, last) === direction(last, p)) out.pop()
    out.push(p)
  }
  return out
}
const direction = (a: Vec3, b: Vec3) => a.map((n, i) => Math.sign(b[i]! - n)).join()
