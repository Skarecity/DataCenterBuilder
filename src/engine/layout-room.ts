import type { Catalog } from '@/catalog/load'
import type { Device, Rack, Site } from '@/model/environment'
import { isCloud } from './layout-racks'
import { buildingRole, loadOf, type DeviceModel } from './models'
import { MODELS, type ModelKey } from './model-keys'
import type { FurnitureKind, ModelInfo, ModelManifest, SceneDevice, SceneFurniture, SceneRack, SceneSite, Vec3 } from './scene'

const U = 0.04445, TILE = 0.6
const COLD_AISLE = 1.2, HOT_AISLE = 1.0, END_CLEAR = 0.9
export const TRAY = { width: 0.45, height: 0.08, lanes: 24 }

/** Where cables run at a site. Heights and positions share the frame of the plan they belong to. */
export interface Routes {
  y: number // height of the horizontal runs
  rows: number[] // z of the run for each row
  rowOf: Map<string, number> // device id to row
  westX: number; eastX: number // where runs change row
  panel?: Vec3 // point inside the carrier panel; cables leave the site towards +Z from here
}
/** One site, laid out with its back-left floor corner at the origin. */
export interface Plan {
  site: SceneSite; racks: SceneRack[]; devices: SceneDevice[]; furniture: SceneFurniture[]; routes: Routes
  west: number; east: number // extent along x, including anything outside the room
}
export interface SiteInput { site: Site; racks: Rack[]; devices: Device[]; hasOutsideLinks: boolean }
export interface Context { catalog: Catalog; manifest: ModelManifest; models: Map<string, DeviceModel>; contents: Map<string, Device[]> }

const up = (n: number, step: number) => +(Math.ceil(+(n / step).toFixed(4)) * step).toFixed(4)
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0)
export const sizeOf = (key: ModelKey, manifest: ModelManifest): Vec3 => [...(manifest[key]?.size ?? MODELS[key].size)] as Vec3

/** Rail position inside the rack model. The builder may record it; otherwise the usual figures. */
export function rackShape(manifest: ModelManifest): { size: Vec3; railY: number; railZ: number } {
  const info = manifest['rack-42u'] as (ModelInfo & { railY?: number; railZ?: number }) | undefined
  return { size: sizeOf('rack-42u', manifest), railY: info?.railY ?? 0.09, railZ: info?.railZ ?? 0.075 }
}

/** True when a model carries its data ports on the front, so it must be mounted facing the hot aisle. */
const portsInFront = (key: ModelKey, manifest: ModelManifest) => {
  const data = (manifest[key]?.ports ?? []).filter((p) => ['fc', 'eth', 'ficon'].includes(p.kind))
  return MODELS[key].units > 0 && data.length > 0 && data.filter((p) => p.pos[2] > -0.05).length > data.length / 2
}

export function planSite(input: SiteInput, ctx: Context): Plan {
  return isCloud(input.site) ? planCloud(input, ctx) : planRoom(input, ctx)
}

const describe = (site: Site, origin: Vec3, size: Vec3): SceneSite => ({ siteId: site.id, name: site.name, role: site.role, kind: site.kind, origin, size })
const sceneDevice = (d: Device, m: DeviceModel, size: Vec3, position: Vec3, rotationY: number): SceneDevice =>
  ({ deviceId: d.id, siteId: d.siteId, ...(d.productId ? { productId: d.productId } : {}), model: m.key, name: d.name, units: m.rackUnits, position, rotationY, size })

type Put = (x: number, z: number, rotationY: number) => void // x, z of the bottom front centre
interface Standing { width: number; depth: number; height: number; put: Put; ids: string[] }

function planRoom({ site, racks, devices, hasOutsideLinks }: SiteInput, { catalog, manifest, models, contents }: Context): Plan {
  const out: Pick<Plan, 'racks' | 'devices' | 'furniture'> = { racks: [], devices: [], furniture: [] }
  const shape = rackShape(manifest), racked = new Set(racks.flatMap((r) => contents.get(r.id)!))

  const rackItem = (rack: Rack): Standing => {
    const size: Vec3 = [shape.size[0], +(shape.size[1] + (rack.units - 42) * U).toFixed(4), shape.size[2]], inside = contents.get(rack.id)!
    return {
      width: size[0], depth: size[2] + (inside.some((d) => models.get(d.id)!.key === 'rear-door-cooler') ? sizeOf('rear-door-cooler', manifest)[2] : 0), height: size[1], ids: inside.map((d) => d.id),
      put: (x, z, rotationY) => {
        const position: Vec3 = [x, 0, z], loads = inside.map((d) => loadOf(d, catalog))
        out.racks.push({
          rackId: rack.id, siteId: site.id, name: rack.name, units: rack.units, position, rotationY, size,
          usedUnits: sum(inside.map((d) => (d.u ? models.get(d.id)!.rackUnits : 0))), watts: Math.round(sum(loads.map((l) => l.watts ?? 0))), kg: Math.round(sum(loads.map((l) => l.kg ?? 0)) * 10) / 10,
        })
        const strips = inside.filter((d) => models.get(d.id)!.key === 'rack-pdu')
        for (const d of inside) {
          const m = models.get(d.id)!, dims = sizeOf(m.key, manifest)
          const reverse = portsInFront(m.key, manifest)
          const local: Vec3 = m.key === 'rack-pdu' ? [strips.indexOf(d) % 2 ? 0.27 : -0.27, shape.railY, -(size[2] - 0.17)]
            : m.key === 'rear-door-cooler' ? [0, 0, -size[2]]
              : [0, shape.railY + ((d.u ?? 1) - 1) * U, reverse ? -(shape.railZ + 0.74) : -shape.railZ]
          out.devices.push({ ...sceneDevice(d, m, dims, turn(position, rotationY, local), reverse ? rotationY + Math.PI : rotationY), rackId: rack.id, ...(d.u ? { u: d.u } : {}) })
        }
      },
    }
  }
  const deviceItem = (d: Device): Standing => {
    const m = models.get(d.id)!, size = sizeOf(m.key, manifest)
    return { width: size[0], depth: size[2], height: size[1], ids: [d.id], put: (x, z, rotationY) => out.devices.push(sceneDevice(d, m, size, [x, 0, z], rotationY)) }
  }
  let serial = 0
  const furnish = (kind: FurnitureKind, size: Vec3, position: Vec3, rotationY: number, label?: string) =>
    out.furniture.push({ id: `${site.id}:${kind}-${++serial}`, siteId: site.id, kind, position, rotationY, size, ...(label ? { label } : {}) })
  const furnitureItem = (kind: FurnitureKind, size: Vec3, label: string): Standing => ({ width: size[0], depth: size[2], height: size[1], ids: [], put: (x, z, r) => furnish(kind, size, [x, 0, z], r, label) })

  // what stands in the rows, and what stands around them
  const loose = devices.filter((d) => !racked.has(d)), is = (d: Device, key: ModelKey) => models.get(d.id)!.key === key
  const outdoor = (d: Device) => is(d, 'generator') || /chiller/.test(d.productId ?? '')
  const around = (role: 'power' | 'cooling') => loose.filter((d) => buildingRole(d, catalog) === role && !is(d, 'in-row-cooler') && !outdoor(d)).map(deviceItem)
  const coolers = loose.filter((d) => is(d, 'in-row-cooler')).map(deviceItem)
  const machines = loose.filter((d) => !buildingRole(d, catalog) && !outdoor(d)).map(deviceItem)
  const line = racks.map(rackItem)
  coolers.forEach((c, i) => line.splice(Math.round(((i + 1) * racks.length) / (coolers.length + 1)) + i, 0, c))
  line.push(...machines)
  const rows = splitRows(line)

  // room equipment is sized to the load; unknown loads are guessed here only to choose how many cabinets to draw
  const kw = sum(devices.map((d) => { const l = loadOf(d, catalog), m = models.get(d.id)!; return l.watts ?? (l.drawsPower ? (m.rackUnits || 20) * 200 : 0) })) / 1000
  const small = sum(line.map(slot)) <= 1.8 && kw < 15
  const whose = site.kind === 'colo' ? ' (provided by the colo)' : ' (assumed)', busy = devices.length > 0
  const cooled = devices.some((d) => buildingRole(d, catalog) === 'cooling' && !/fire/.test(d.productId ?? ''))
  const hasUps = devices.some((d) => is(d, 'ups') || /\bups\b/i.test(`${d.productId ?? ''} ${d.label ?? ''} ${d.name}`))
  const drawUps = !hasUps && (site.ups ?? (busy && !small))
  const crac = () => [furnitureItem('crac', sizeOf('crac', manifest), `Room cooling${whose}`)]
  const ups = () => [furnitureItem('ups', sizeOf('ups', manifest), site.ups ? 'UPS' : `UPS${whose}`)]
  const feeds = () => (site.powerFeeds === 1 ? ['single feed'] : ['feed A', 'feed B']).map((f) => furnitureItem('pdu-floor', sizeOf('floor-pdu', manifest), `Power distribution, ${f}`))
  // sets of cabinets in the order they matter: the first of each kind, then more as the load grows
  const cooling: Standing[][] = [], power: Standing[][] = []
  for (let i = 0; i < Math.max(1, Math.ceil(kw / 50)); i++) {
    if (busy && !cooled) cooling.push(crac())
    if (drawUps && i < Math.max(1, Math.ceil(kw / 80))) power.push(ups())
    if (busy && !small && i < Math.max(1, Math.ceil(kw / 75))) power.push(feeds())
  }

  // rows: alternate facing, front planes on tile lines, cold aisle shared in front, hot aisle shared behind
  const fronts: number[] = [], depthOf = (row: Standing[]) => Math.max(shape.size[2], ...row.map((i) => i.depth))
  let edge = 0 // back of the space already used
  rows.forEach((row, r) => {
    if (r % 2 === 0) fronts.push(up(edge + HOT_AISLE + depthOf(row), TILE))
    else { fronts.push(fronts[r - 1]! + COLD_AISLE); edge = fronts[r]! + depthOf(row) }
  })
  let depth = rows.length === 0 ? 3.6 : rows.length % 2 ? up(fronts.at(-1)! + COLD_AISLE + 0.4, TILE) : up(edge + HOT_AISLE, TILE)

  const GAP = 0.15, wall = (list: Standing[]) => (list.some((i) => i.ids.length) ? 0.1 : 0.01) // room for cables behind a client's own machine
  const wallLength = (list: Standing[]) => sum(list.map((i) => i.width + GAP)) + GAP
  const fit = (own: Standing[], drawn: Standing[][], keep: number) => { // drops whole sets that the wall has no room for
    while (drawn.length > keep && wallLength([...own, ...drawn.flat()]) > depth) drawn.pop()
    return [...own, ...drawn.flat()]
  }
  const west = fit(around('cooling'), cooling, 1), east = fit(around('power'), power, 2)
  depth = Math.max(depth, up(wallLength(west), TILE), up(wallLength(east), TILE))

  const reach = (list: Standing[]) => (list.length ? wall(list) + Math.max(...list.map((i) => i.depth)) : 0)
  const rowLeft = up(reach(west) + END_CLEAR, TILE), rowLength = Math.max(TILE, ...rows.map((row) => sum(row.map(slot)))), rowRight = rowLeft + rowLength
  const width = up(rowRight + END_CLEAR + reach(east), TILE)

  const rowOf = new Map<string, number>(), runs = fronts.map((f, r) => f + (r % 2 ? 0.85 : -0.85))
  rows.forEach((row, r) => {
    let x = rowLeft
    for (const item of row) {
      item.put(x + slot(item) / 2, fronts[r]!, r % 2 ? Math.PI : 0)
      for (const id of item.ids) rowOf.set(id, r)
      x += slot(item)
    }
  })
  const along = (list: Standing[], x: (i: Standing) => number, rotationY: number) => {
    const space = (depth - sum(list.map((i) => i.width))) / (list.length + 1)
    let z = space
    for (const i of list) {
      const middle = z + i.width / 2
      i.put(x(i), middle, rotationY)
      for (const id of i.ids) rowOf.set(id, runs.reduce((best, run, r) => (Math.abs(run - middle) < Math.abs((runs[best] ?? 0) - middle) ? r : best), 0))
      z += i.width + space
    }
  }
  along(west, (i) => wall(west) + i.depth, Math.PI / 2)
  along(east, (i) => width - wall(east) - i.depth, -Math.PI / 2)

  // overhead trays, walls, door, carrier panel
  const tallest = Math.max(shape.size[1], ...line.map((i) => i.height), ...west.map((i) => i.height), ...east.map((i) => i.height))
  const y = +(tallest + 0.2).toFixed(3), height = Math.max(2.8, +(y + 0.6).toFixed(2))
  const westX = rowLeft - END_CLEAR / 2, eastX = rowRight + END_CLEAR / 2
  const routes: Routes = { y: y + 0.03, rows: runs.length ? runs : [depth / 2], rowOf, westX, eastX }
  const cross = rows.length > 1, half = TRAY.width / 2
  // plain boxes: position is the centre of the bottom face, size runs along world x, y, z
  const plain = (kind: FurnitureKind, size: Vec3, position: Vec3, label?: string) => furnish(kind, size.map((n) => +n.toFixed(3)) as Vec3, position, 0, label)
  const from = cross ? westX - half : rowLeft, to = cross || hasOutsideLinks ? eastX + half : rowRight
  for (const z of runs) plain('tray', [to - from, TRAY.height, TRAY.width], [(from + to) / 2, y, z], 'Cable tray')
  for (const [x, stops] of [[westX, runs], [eastX, hasOutsideLinks ? [...runs, depth + half] : runs]] as const) for (let i = 0; rows.length && i + 1 < stops.length; i++) {
    const length = stops[i + 1]! - stops[i]! - TRAY.width
    if (length > 0.05) plain('tray', [TRAY.width, TRAY.height, length], [x, y, (stops[i]! + stops[i + 1]!) / 2], 'Cable tray')
  }
  const T = 0.1
  for (const z of [-T / 2, depth + T / 2]) plain('wall', [width + 2 * T, height, T], [width / 2, 0, z])
  for (const x of [-T / 2, width + T / 2]) plain('wall', [T, height, depth], [x, 0, depth / 2])
  plain('door', [1, 2.1, T + 0.04], [westX, 0, depth + T / 2])
  if (hasOutsideLinks) {
    // a low box on the floor: the wall is cut away in every view, so a wall-mounted one would hang in the air, and a tall one would hide racks
    plain('carrier-panel', [0.6, 0.26, 0.3], [eastX, 0, depth - 0.15], 'Carrier links')
    routes.panel = [eastX, 0.13, depth - 0.15]
  }

  // generators and chillers stand outside, behind the back wall
  const outside = loose.filter(outdoor).map(deviceItem)
  if (site.generator && !loose.some((d) => is(d, 'generator'))) outside.push(furnitureItem('generator', sizeOf('generator', manifest), 'Generator'))
  outside.forEach((g, i) => {
    g.put(width / 2 + g.depth / 2, -1.5 - g.width / 2 - i * (g.width + 1), Math.PI / 2)
    for (const id of g.ids) rowOf.set(id, 0)
  })
  const wide = Math.max(0, ...outside.map((g) => (g.depth - width) / 2))
  return { site: describe(site, [width / 2, 0, depth / 2], [width, height, depth]), ...out, routes, west: -T - wide, east: width + T + wide }
}

/** Floor space along the row, in half tiles so that racks stay on tile lines. */
const slot = (i: Standing) => up(i.width, TILE / 2)

/** One row for a small room, then pairs of rows facing each other, longer as the room grows. */
function splitRows(line: Standing[]): Standing[][] {
  const total = sum(line.map(slot))
  if (!line.length) return []
  let n = 1
  if (total > 3.6) for (n = 2; total / n > 3.6 + 1.8 * n;) n += 2
  const target = Math.max(total / n, ...line.map(slot)), rows: Standing[][] = [[]]
  let used = 0
  for (const i of line) {
    if (used > 0 && used + slot(i) > target + 1e-6 && rows.length < n) { rows.push([]); used = 0 }
    rows.at(-1)!.push(i)
    used += slot(i)
  }
  return rows
}

/** A cloud site is a pad, its top level with the floor, with instances and services on it. Cables run along it, behind each row. */
function planCloud({ site, devices, hasOutsideLinks }: SiteInput, { manifest, models }: Context): Plan {
  const PAD = 0.1, MARGIN = 0.6
  const sizes = devices.map((d) => sizeOf(models.get(d.id)!.key, manifest))
  const columns = Math.max(1, Math.ceil(Math.sqrt(devices.length * 1.5))), rowCount = Math.max(1, Math.ceil(devices.length / columns))
  const cellW = Math.max(0.6, ...sizes.map((s) => s[0])) + 0.4, cellD = Math.max(0.6, ...sizes.map((s) => s[2])) + 0.7
  const width = up(Math.max(2.4, 2 * MARGIN + columns * cellW), TILE), depth = up(Math.max(2.4, 2 * MARGIN + rowCount * cellD), TILE)
  const rowOf = new Map<string, number>(), rows = Array.from({ length: rowCount }, (_, r) => MARGIN + r * cellD + 0.35)
  const placed = devices.map((d, i) => {
    const r = Math.floor(i / columns), size = sizes[i]!, inRow = Math.min(columns, devices.length - r * columns)
    const m = models.get(d.id)!, reverse = portsInFront(m.key, manifest), front = MARGIN + (r + 1) * cellD
    rowOf.set(d.id, r)
    return sceneDevice(d, m, size, [width / 2 + ((i % columns) - (inRow - 1) / 2) * cellW, 0, reverse ? front - size[2] : front], reverse ? Math.PI : 0)
  })
  const furniture: SceneFurniture[] = [{ id: `${site.id}:cloud-pad`, siteId: site.id, kind: 'cloud-pad', position: [width / 2, -PAD, depth / 2], rotationY: 0, size: [width, PAD, depth], label: site.region ? `${site.name}, ${site.region}` : site.name }]
  const routes: Routes = { y: 0.03, rows, rowOf, westX: 0.3, eastX: width - 0.3 }
  if (hasOutsideLinks) {
    furniture.push({ id: `${site.id}:carrier-panel`, siteId: site.id, kind: 'carrier-panel', position: [routes.eastX, 0, depth - 0.06], rotationY: 0, size: [0.5, 0.26, 0.12], label: 'Cloud connection' })
    routes.panel = [routes.eastX, 0.13, depth - 0.06]
  }
  const top = Math.max(0.6, ...sizes.map((s) => s[1]))
  return { site: describe(site, [width / 2, 0, depth / 2], [width, top, depth]), racks: [], devices: placed, furniture, routes, west: 0, east: width }
}

/** A local point in the frame of something at `at`, turned by `rotationY`. */
export function turn(at: Vec3, rotationY: number, p: Vec3): Vec3 {
  const c = Math.cos(rotationY), s = Math.sin(rotationY)
  return [at[0] + p[0] * c + p[2] * s, at[1] + p[1], at[2] - p[0] * s + p[2] * c]
}
