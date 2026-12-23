import type { Catalog } from '@/catalog/load'
import type { Environment, Protection } from '@/model/environment'
import { isAutomatic, labelOf, protectionsFor } from './drills-protection'
import { runDrill } from './drills-run'
import type { Fault, WorkloadResult } from './drills-types'
import { baseline, opening } from './drills-world'
import { list } from './flows-text'
import { byId } from './by-id'

export interface WeakPoint {
  id: string
  kind: Exclude<Fault['kind'], 'ransomware' | 'admin-error'> // with `id`, a fault that `drill` accepts
  workloads: string[] // ids of the workloads that stop
  why: string
  cablingAssumed?: true // it follows from cables that the importer assumed
}

const automatic = (p: Protection) => isAutomatic(p) || ['active-active', 'db-active-active'].includes(p.kind)

/** What the automation on record does about this stop. Never "nothing" when something is set up to act by itself. */
function takeover(env: Environment, down: WorkloadResult[]): string {
  const parts = [...new Set(down.flatMap((d) => d.stopped))].map((id) => byId(env.partitions, id)!)
  if (!parts.length) return 'No second way through the network is on record.'
  const by = new Map(parts.map((p) => [p, protectionsFor(env, p).filter(automatic)])), all = [...new Set([...by.values()].flat())]
  if (!all.length) return 'Nothing on record takes over by itself.'
  const swap = down.find((d) => d.recovery?.quicker)?.recovery, bare = parts.filter((p) => !by.get(p)!.length)
  const home = new Set(parts.map((p) => byId(env.devices, p.deviceId)?.siteId))
  const said = all.slice(0, 2).map((p) => {
    const name = labelOf(env, p), to = byId(env.devices, p.toDeviceId)?.siteId ?? p.toSiteId, away = to && !home.has(to) ? byId(env.sites, to)?.name : undefined
    if (swap?.quicker && swap.protectionId === p.id) return `${name} is recorded as automatic. If ${swap.quicker.via} is switched on, the work only pauses, so check that first.`
    const no = down.flatMap((d) => d.ruledOut).find((r) => r.protectionId === p.id)
    if (no) return `${name} acts by itself, but does not help here. ${no.why}`
    return away ? `${name} is recorded as automatic, and could bring the work back at ${away}, but only after a stop.` : `${name} is recorded as automatic, but the work still stops while it switches over.`
  })
  return [...said, ...(bare.length ? [`Nothing on record takes over for ${list(bare.map((p) => p.name))} by itself.`] : [])].join(' ')
}

/** Every device, fabric, Virtual I/O Server and power feed that stops a workload when it fails alone. Found by failing each one. */
export function singlePointsOfFailure(env: Environment, catalog: Catalog): WeakPoint[] {
  const steps = weakPointsInSteps(env, catalog)
  for (;;) { const s = steps.next(); if (s.done) return s.value }
}
/** The same, one failure at a time, so that a screen can stay alive. */
export function* weakPointsInSteps(env: Environment, catalog: Catalog): Generator<{ done: number; of: number }, WeakPoint[]> {
  if (!env.workloads.length) return []
  const base = baseline(env, catalog), fabrics = [...new Set(env.links.flatMap((l) => (l.fabric ? [l.fabric] : [])))].sort()
  const tries: { kind: WeakPoint['kind']; id: string }[] = [
    ...env.devices.map((d) => ({ kind: 'device' as const, id: d.id })),
    ...fabrics.map((id) => ({ kind: 'fabric' as const, id })),
    ...env.partitions.filter((p) => p.kind === 'vios').map((p) => ({ kind: 'partition' as const, id: p.id })),
    ...env.sites.filter((s) => s.kind !== 'cloud').map((s) => ({ kind: 'power-feed' as const, id: s.id })),
  ]
  const found: WeakPoint[] = []
  for (const [i, t] of tries.entries()) { yield { done: i, of: tries.length }; const w = weakPoint(env, catalog, t, base); if (w) found.push(w) }
  return found
}
/** What stops when this one thing fails alone, if anything does. */
export function weakPoint(env: Environment, catalog: Catalog, t: { kind: WeakPoint['kind']; id: string }, base = baseline(env, catalog)): WeakPoint | undefined {
  const down = runDrill(env, catalog, [t as Fault], base, true).workloads.filter((w) => w.status === 'down')
  if (!down.length) return undefined
  const name = (id: string) => env.workloads.find((w) => w.id === id)!.name
  const part = t.kind === 'fabric' ? `fabric ${t.id}` : t.kind === 'power-feed' ? `the power feed at ${byId(env.sites, t.id)!.name}` : (t.kind === 'device' ? env.devices : env.partitions).find((x) => x.id === t.id)!.name
  const guessed = down.every((d) => d.cablingAssumed), reasons = [...new Set(down.map((d) => d.dependsOn!))], shown = opening(base, reasons.slice(0, 2).map((x, i) => (i ? x.replace(/^(The|Users|Everything) /, (y) => y.toLowerCase()) : x)).join('; '))
  const why = `If ${part} fails, ${list(down.map((d) => name(d.workloadId)))} ${down.length === 1 ? 'stops' : 'stop'}. ${shown}. ${takeover(env, down)}${guessed ? ' The cabling behind this was assumed, so check it first.' : ''}`
  return { ...t, workloads: down.map((d) => d.workloadId), why, ...(guessed ? { cablingAssumed: true as const } : {}) }
}
