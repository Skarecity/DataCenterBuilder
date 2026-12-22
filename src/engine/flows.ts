import type { Catalog } from '@/catalog/load'
import { Catalog as CatalogIndex } from '@/catalog/load'
import type { Environment, Protection } from '@/model/environment'
import { covers, isAsynchronous, isBackup, isSnapshot, isSynchronous } from './drills-protection'
import { answersFromFlash, readHops, writeHops } from './flows-array'
import { atLeast, moveCopy } from './flows-backup'
import { Ctx, waitOf } from './flows-context'
import { snapshot, snapshotRestore, type CopyHops } from './flows-copy'
import { asyncReplication, copyTitle, replicatedWrite } from './flows-replicate'
import { about, micros, minutes } from './flows-text'
import type { Flow, FlowKind, Hop } from './flows-types'
import { userTransaction } from './flows-user'

export type { Basis, Flow, FlowKind, Hop, Range } from './flows-types'

const TITLES: Record<FlowKind, string> = {
  'read-hit': 'Read from array cache', 'read-miss': 'Read from the drives', write: 'Write', 'replicated-write': 'Write to two places',
  'async-replication': 'Copy that runs behind', snapshot: 'Snapshot', backup: 'Backup', restore: 'Restore', 'user-transaction': 'One user transaction',
}
const ORDER: FlowKind[] = ['read-hit', 'read-miss', 'write', 'replicated-write', 'async-replication', 'snapshot', 'backup', 'restore', 'user-transaction']
const nothing = new CatalogIndex([])

/** The flows this workload can really do today. A mirrored workload has no plain write: every write goes to both places. */
export function flowsFor(env: Environment, workloadId: string): FlowKind[] {
  return ORDER.filter((k) => !('no' in prepare(env, nothing, workloadId, k)))
}

type Ready = { ctx: Ctx; build: () => Hop[] | CopyHops; protection?: Protection; title?: string }

function prepare(env: Environment, catalog: Catalog, workloadId: string, kind: FlowKind): Ready | { no: string } {
  const workload = env.workloads.find((w) => w.id === workloadId)
  if (!workload) return { no: 'This workload is not in the environment.' }
  const ctx = new Ctx(env, catalog, workload), part = ctx.dataPartition()
  if (!part || !ctx.dev(part.deviceId)) return { no: `No server is recorded for ${workload.name}.` }
  if (kind === 'user-transaction') return { ctx, build: () => userTransaction(ctx) }

  if (kind === 'snapshot' || kind === 'backup' || kind === 'restore') {
    const backup = () => ctx.protection(isBackup, covers), snap = () => ctx.protection(isSnapshot, covers)
    const found = kind === 'snapshot' ? snap() : kind === 'backup' ? backup() : backup() ?? snap()
    if (!found) return { no: `No ${kind === 'snapshot' ? 'snapshot' : 'backup'} is recorded for ${workload.name}.` }
    const { p, part: on } = found
    return { ctx, protection: p, build: () => kind === 'snapshot' ? snapshot(ctx, p, on) : kind === 'restore' && isSnapshot(p) ? snapshotRestore(ctx, p, on) : moveCopy(ctx, p, on, kind) }
  }

  const attach = ctx.attach(part)
  if (!attach) return { no: `No storage is recorded for ${part.name}.` }
  if (attach.via === 'sas' || attach.via === 'internal' || attach.via === 'cloud' || attach.deviceId === part.deviceId) {
    if (kind === 'read-hit') return { no: `${part.name} does not read through an array cache.` }
  }
  if (kind === 'read-hit' || kind === 'read-miss') return { ctx, ...(kind === 'read-miss' && answersFromFlash(ctx, attach.deviceId) ? { title: 'Read from flash' } : {}), build: () => readHops(ctx, part, attach, kind === 'read-hit') }
  const sync = env.protections.find((p) => isSynchronous(p) && covers(env, p, part)), later = env.protections.find((p) => isAsynchronous(p) && covers(env, p, part))
  if (kind === 'write') return sync ? { no: `Every write by ${part.name} also goes to a second copy through ${sync.name}. See that flow instead.` } : { ctx, build: () => { const w = writeHops(ctx, part, attach); return [...w.waiting, ...w.after] } }
  if (kind === 'replicated-write') return sync ? { ctx, protection: sync, build: () => replicatedWrite(ctx, sync, part, attach) } : { no: `No synchronous copy is recorded for ${workload.name}, so no write waits for a second place.` }
  return later ? { ctx, protection: later, title: copyTitle(ctx, later, part, attach), build: () => asyncReplication(ctx, later, part, attach, sync) } : { no: `No asynchronous copy is recorded for ${workload.name}.` }
}

/** Follows one operation through the client's own equipment. An operation the environment cannot do comes back empty, with the reason. */
export function flow(env: Environment, catalog: Catalog, workloadId: string, kind: FlowKind): Flow {
  const ready = prepare(env, catalog, workloadId, kind)
  if ('no' in ready) return { kind, title: TITLES[kind], summary: ready.no, hops: [], totalUs: { min: 0, max: 0 }, caveats: [ready.no] }
  const { ctx, protection } = ready, built = ready.build()
  const copy = Array.isArray(built) ? undefined : built, hops = Array.isArray(built) ? built : built.hops
  const totalUs = waitOf(hops)
  return {
    kind, title: ready.title ?? TITLES[kind], hops, totalUs, summary: summarise(ctx, kind, protection, hops, copy), caveats: [...ctx.caveats],
    ...(protection ? { protectionId: protection.id } : {}),
    ...(copy ? { durationMin: copy.durationMin, ...(copy.atLeastMin ? { atLeastMin: copy.atLeastMin } : {}), ...(copy.bottleneck ? { bottleneck: copy.bottleneck } : {}) } : {}),
  }
}

function summarise(ctx: Ctx, kind: FlowKind, p: Protection | undefined, hops: Hop[], copy: CopyHops | undefined): string {
  const part = ctx.dataPartition()!, attach = ctx.attach(part), store = attach ? (attach.deviceId === part.deviceId ? 'its own drives' : ctx.name(attach.deviceId)) : 'storage'
  const wait = micros(waitOf(hops)), known = hops.some((h) => h.us)
  const took = copy?.durationMin ? about(copy.durationMin) : undefined, open = (copy && atLeast(copy)) ?? 'The time cannot be worked out from what is recorded.'
  switch (kind) {
    case 'read-hit': return `${part.name} reads data that ${store} already holds in cache. The program waits about ${wait}.`
    case 'read-miss': return `${part.name} reads data that has to come from ${!attach || attach.deviceId === part.deviceId ? store : `the drives ${ctx.is(attach.deviceId, 'storage-virtualizer') ? 'behind' : 'of'} ${store}`}. The program waits about ${wait}.`
    case 'write': return `${part.name} saves a change to ${store}. The program waits about ${wait}, and the drives are written after that.`
    case 'replicated-write': return `${part.name} saves a change, and ${p!.name} holds up the answer until a second copy is safe. The program waits about ${wait}.`
    case 'async-replication': return `${part.name} saves a change and waits about ${wait}. ${p!.name} then sends it on without holding anyone up${p!.rpoMin ? `, and runs up to ${minutes({ min: p!.rpoMin, max: p!.rpoMin })} behind` : ''}.`
    case 'snapshot': return `${p!.name} marks a moment in time on ${ctx.name(hops[0]!.deviceId)}. It takes seconds, because no data moves.`
    case 'backup': return took ? `${p!.name} copies all the data once, taking ${took}.` : `${p!.name} copies all the data once. ${open}`
    case 'restore': return took ? `The data comes back from the copy made by ${p!.name} in ${took}. Users wait for all of it, and for the preparation and checks around it.` : `The data comes back from the copy made by ${p!.name}. ${open}`
    case 'user-transaction': return known ? `One request to ${ctx.workload.name}, through every tier and back, in about ${wait}.` : `One request to ${ctx.workload.name}, through every tier and back.`
  }
}
