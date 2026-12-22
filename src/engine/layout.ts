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
 * The whole physical picture. Sites stand side by side along X, production first, then by distance.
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
  const at: number[] = []
  let edge = 0, last = 0
  order.forEach(({ i, km }, n) => {
    const plan = plans[i]!
    at[i] = edge + (n ? 1.8 + 0.6 * Math.log10(1 + km - last) : 0) - plan.west
    edge = at[i]! + plan.east
    last = km
  })
  const moved = plans.map((p, i) => move(p, at[i]! - edge / 2, -p.site.size[2] / 2))

  const scene: Scene = {
    version: 1, name: env.name,
    sites: moved.map((p) => p.site), racks: moved.flatMap((p) => p.racks), devices: moved.flatMap((p) => p.devices), furniture: moved.flatMap((p) => p.furniture), cables: [],
  }
  scene.cables = routeCables({
    env, devices: scene.devices, racks: scene.racks,
    routes: new Map(moved.map((p) => [p.site.siteId, p.routes])),
    frontZ: Math.max(...moved.map((p) => p.site.size[2] / 2)) + 1.2,
    model: (key): ModelInfo => manifest[key] ?? nominal[key]!,
    powerCables: options.powerCables ?? false,
  })
  return scene
}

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
