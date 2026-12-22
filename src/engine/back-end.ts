import type { Catalog } from '@/catalog/load'
import type { Environment } from '@/model/environment'
import { isStorage, SAN, type Graph } from './graph'
import { byId } from './by-id'

/** The array behind a virtualizer: on its SAN, at its site, and used by no partition directly. Undefined when none fits, or more than one does. */
export function backEnd(env: Environment, catalog: Catalog, graph: Graph, id: string): string | undefined {
  const used = new Set(env.partitions.flatMap((p) => p.storage.map((s) => s.deviceId))), site = byId(env.devices, id)?.siteId
  const found = env.devices.filter((d) => d.id !== id && isStorage(d, catalog) && !used.has(d.id) && d.siteId === site && graph.path(id, d.id, SAN))
  return found.length === 1 ? found[0]!.id : undefined
}
