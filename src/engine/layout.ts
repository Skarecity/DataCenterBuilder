import type { Catalog } from '@/catalog/load'
import type { Environment, Site } from '@/model/environment'
import { routeCables } from './cabling'
import { completeRacks, groupBy, isCloud, rackContents } from './layout-racks'
import { planSite, type Plan, type Routes } from './layout-room'
import { modelFor, nominalManifest } from './models'
import type { ModelInfo, ModelManifest, Scene, Vec3 } from './scene'

export { completeRacks } from './layout-racks'

export interface SceneOptions { powerCables?: boolean }

const nominal = nominalManifest()

/**
 * The whole physical picture. Sites stand side by side along X, production first, then by distance. More than a handful
 * stand in rows, the first one at the front, because a single line of forty rooms fits on no screen.
 * Racks, devices and furniture with a 3D model (crac, ups, pdu-floor, generator) use the model frame: `position` is the
 * centre of the bottom front edge. Other furniture is a plain box: `position` is the centre of its bottom face and
 * `size` runs along world x, y, z.
 */
export function buildScene(input: Environment, catalog: Catalog, manifest: ModelManifest, options: SceneOptions = {}): Scene {
  const env = completeRacks(input, catalog)
  const models = new Map(env.devices.map((d) => [d.id, modelFor(d, catalog)]))
  const siteOf = new Map(env.devices.map((d) => [d.id, d.siteId])), outside = new Set<string>()
  for (const l of env.links) {
    const a = siteOf.get(l.a), b = siteOf.get(l.b)
    if (a && b && a !== b) { outside.add(a); outside.add(b) }
  }
  const contents = rackContents(env, catalog)
  const racks = groupBy(env.racks.filter((r) => contents.has(r.id)), (r) => r.siteId), devices = groupBy(env.devices, (d) => d.siteId)
  const plans = env.sites.map((site) => planSite({ site, racks: racks.get(site.id) ?? [], devices: devices.get(site.id) ?? [], hasOutsideLinks: outside.has(site.id) }, { catalog, manifest, models, contents }))

  // place sites from left to right, then centre the lot on x = 0
  const order = env.sites.map((site, i) => ({ i, km: distance(site) })).sort((a, b) => a.km - b.km || a.i - b.i)
  const gap = (n: number) => 1.8 + 0.6 * Math.log10(1 + order[n]!.km - order[n - 1]!.km)
  const line = order.reduce((w, { i }, n) => w + plans[i]!.east - plans[i]!.west + (n ? gap(n) : 0), 0), depth = Math.max(...plans.map((p) => p.site.size[2] + behindOf(p))) + STREET
  const wanted = plans.length > ONE_ROW ? line / Math.ceil(Math.sqrt(line / (depth * 1.1))) : Infinity
  const rows: { at: Map<number, number>; edge: number }[] = []
  order.forEach(({ i }, n) => {
    const plan = plans[i]!, width = plan.east - plan.west, now = rows.at(-1), from = now ? now.edge + gap(n) : 0
    if (now && from + width / 2 <= wanted) { now.at.set(i, from - plan.west); now.edge = from + width } else rows.push({ at: new Map([[i, -plan.west]]), edge: width })
  })
  const moved: Plan[] = [], fronts = new Map<string, number>()
  let z = 0 // the middle of the row; the next one stands behind it
  rows.forEach((row, r) => {
    const members = [...row.at.keys()].map((i) => plans[i]!), half = Math.max(...members.map((p) => p.site.size[2] / 2))
    if (r) z -= half + STREET
    for (const [i, x] of row.at) { moved[i] = move(plans[i]!, x - row.edge / 2, z - plans[i]!.site.size[2] / 2); fronts.set(plans[i]!.site.siteId, z + half + 1.2) }
    z -= Math.max(...members.map((p) => p.site.size[2] / 2 + behindOf(p)))
  })

  const scene: Scene = {
    version: 1, name: env.name,
    sites: moved.map((p) => p.site), racks: moved.flatMap((p) => p.racks), devices: moved.flatMap((p) => p.devices), furniture: moved.flatMap((p) => p.furniture), cables: [],
  }
  scene.cables = routeCables({
    env, devices: scene.devices, racks: scene.racks,
    routes: new Map(moved.map((p) => [p.site.siteId, p.routes])),
    fronts, sideX: Math.max(0, ...rows.map((r) => r.edge)) / 2 + 1,
    model: (key): ModelInfo => manifest[key] ?? nominal[key]!,
    powerCables: options.powerCables ?? false,
  })
  return scene
}

const ONE_ROW = 5, STREET = 3 // metres of open ground in front of a row, where the lines between sites run
/** How far a generator or other plant reaches out behind the room. */
const behindOf = (p: Plan) => Math.max(0, ...p.furniture.map((f) => p.site.origin[2] - p.site.size[2] / 2 - (f.position[2] - f.size[2])))

/** Kilometres from production, for ordering and spacing only. Unstated distances get a middling guess. */
const distance = (s: Site) => s.distanceKm ?? (s.role === 'production' ? 0 : isCloud(s) ? 1000 : 20)

const tidy = (n: number) => Math.round(n * 1e4) / 1e4 + 0 // + 0 turns -0, which JSON cannot hold, into 0
function move(p: Plan, dx: number, dz: number): Plan {
  const by = (v: Vec3): Vec3 => [tidy(v[0] + dx), tidy(v[1]), tidy(v[2] + dz)]
  const all = <T extends { position: Vec3 }>(list: T[]) => list.map((x) => ({ ...x, position: by(x.position) }))
  const r = p.routes
  const routes: Routes = { ...r, rows: r.rows.map((z) => z + dz), westX: r.westX + dx, eastX: r.eastX + dx, ...(r.panel ? { panel: by(r.panel) } : {}) }
  return { ...p, site: { ...p.site, origin: by(p.site.origin) }, racks: all(p.racks), devices: all(p.devices), furniture: all(p.furniture), routes }
}
