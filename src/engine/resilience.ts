import type { Catalog } from '@/catalog/load'
import type { Environment } from '@/model/environment'
import { runDrill } from './drills-run'
import type { Fault } from './drills-types'
import { baseline } from './drills-world'
import { capital, list } from './flows-text'

export interface WeakPoint {
  id: string
  kind: Exclude<Fault['kind'], 'ransomware' | 'admin-error'> // with `id`, a fault that `drill` accepts
  workloads: string[] // ids of the workloads that stop
  why: string
}

/** Every device, fabric, Virtual I/O Server and power feed that stops a workload when it fails alone. Found by failing each one. */
export function singlePointsOfFailure(env: Environment, catalog: Catalog): WeakPoint[] {
  if (!env.workloads.length) return []
  const base = baseline(env, catalog), fabrics = [...new Set(env.links.flatMap((l) => (l.fabric ? [l.fabric] : [])))].sort()
  const tries: { kind: WeakPoint['kind']; id: string }[] = [
    ...env.devices.map((d) => ({ kind: 'device' as const, id: d.id })),
    ...fabrics.map((id) => ({ kind: 'fabric' as const, id })),
    ...env.partitions.filter((p) => p.kind === 'vios').map((p) => ({ kind: 'partition' as const, id: p.id })),
    ...env.sites.filter((s) => s.kind !== 'cloud').map((s) => ({ kind: 'power-feed' as const, id: s.id })),
  ]
  return tries.flatMap((t) => {
    const down = runDrill(env, catalog, [t as Fault], base).workloads.filter((w) => w.status === 'down')
    if (!down.length) return []
    const name = (id: string) => env.workloads.find((w) => w.id === id)!.name
    const part = t.kind === 'fabric' ? `fabric ${t.id}` : t.kind === 'power-feed' ? `the power feed at ${env.sites.find((s) => s.id === t.id)!.name}` : (t.kind === 'device' ? env.devices : env.partitions).find((x) => x.id === t.id)!.name
    const reasons = [...new Set(down.map((d) => d.dependsOn!))], shown = capital(reasons.slice(0, 2).join('; '))
    const why = `If ${part} fails, ${list(down.map((d) => name(d.workloadId)))} ${down.length === 1 ? 'stops' : 'stop'}. ${shown}. Nothing on record takes over by itself.`
    return [{ ...t, workloads: down.map((d) => d.workloadId), why }]
  })
}
