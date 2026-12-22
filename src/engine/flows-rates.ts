import type { Catalog } from '@/catalog/load'
import type { Device, Environment, Link, Partition, Protection } from '@/model/environment'
import { streams, tapeDrives } from './flows-tape'
import type { Basis, Range } from './flows-types'
import { terabytes } from './flows-text'
import { categoryOf, LAN, SAN, type Graph } from './graph'

/** How long it takes to move a client's data, worked out from its size and the slowest stage on the way. */

export interface Stage {
  name: string // "2 tape drives in TS4300"
  deviceId?: string; linkId?: string
  rate: number // MB/s, at the rated speed
  each?: number // MB/s for one of several drives that work side by side
  best: number; worst: number // what is seen in practice
  basis: Basis
}
export interface Transfer {
  tb: number | null
  toStorage: Link[] | null // between the server and its storage
  toCopy: Link[] | null // between the server and the copy
  stages: Stage[]
  slowest: Stage | null
  minutes: Range | null // from the stages with a known speed; not the whole answer when `unknown` names any
  unknown: string[] // parts of the way with no recorded speed: "SAN-A to TS4300"
  notes: string[] // what the estimate assumes
  needs: string[] // what to ask before one can be given
}

/** Line rate in MB/s. Fibre Channel speeds are named so that 16G carries 1,600 MB/s; Ethernet divides bits by eight. */
export const lineRate = (l: Link): number | undefined => l.speedGb && l.count * l.speedGb * (l.kind === 'fc' || l.kind === 'ficon' || l.kind === 'sas' ? 100 : 125)

export function dataSize(parts: Partition[]): number | null {
  const all = parts.flatMap((p) => (p.storage.length ? p.storage.map((s) => s.usableTB) : [undefined]))
  return all.length && all.every((x) => x !== undefined) ? all.reduce((a, b) => a! + b!, 0)! : null
}

const COPY = ['backup', ...SAN] as const

/** The way from a server to where a copy is kept: a storage network when there is one, otherwise the LAN or WAN. */
export const copyPath = (g: Graph, from: string, to: string): Link[] | null => g.path(from, to, COPY) ?? g.path(from, to, [...COPY, ...LAN, 'replication'])

/** Where the copy stands. A backup in the cloud often names a service and a place but no machine, so the way there ends at the first machine recorded at that place. */
export function copyDevice(env: Environment, catalog: Catalog, g: Graph, p: Protection, from: string): { device?: Device; exact: boolean } {
  const named = env.devices.find((d) => d.id === p.toDeviceId)
  if (named || p.kind !== 'backup-cloud' || !p.toSiteId) return { ...(named ? { device: named } : {}), exact: true }
  const there = env.devices.filter((d) => d.siteId === p.toSiteId && d.id !== from), store = there.find((d) => ['cloud-storage', 'file-object-storage'].includes(categoryOf(d, catalog) ?? ''))
  if (store) return { device: store, exact: true }
  const near = there.map((d) => ({ d, steps: copyPath(g, from, d.id)?.length ?? Infinity })).sort((a, b) => a.steps - b.steps)[0]
  return { ...(near && near.steps < Infinity ? { device: near.d } : {}), exact: false }
}

/** Cartridges and drives, as opposed to a disk system that behaves like tape. */
export function isTape(env: Environment, catalog: Catalog, p: Protection): boolean {
  const target = env.devices.find((d) => d.id === p.toDeviceId), kind = target && categoryOf(target, catalog)
  return kind === 'tape-library' || (p.kind === 'backup-tape' && !['virtual-tape', 'backup-appliance', 'storage-array', 'storage-virtualizer', 'file-object-storage', 'cloud-storage'].includes(kind ?? ''))
}

export function transfer(env: Environment, catalog: Catalog, g: Graph, p: Protection, parts: Partition[], hostId: string, writer?: Device): Transfer {
  const name = (id: string) => env.devices.find((d) => d.id === id)?.name ?? id
  const notes: string[] = [], needs: string[] = [], stages: Stage[] = [], unknown: string[] = []
  const tb = dataSize(parts), storage = parts[0]?.storage[0]?.deviceId, { device: target, exact } = copyDevice(env, catalog, g, p, hostId)
  const toStorage = !storage || storage === hostId ? [] : g.path(hostId, storage, [...SAN, 'lan'])
  const toCopy = target ? copyPath(g, hostId, target.id) : null

  for (const l of [...(toStorage ?? []), ...(toCopy ?? [])]) {
    const rate = lineRate(l)
    // Protocol overhead, sharing with other work and pauses: half the line rate is a cautious floor.
    if (!rate) unknown.push(`${name(l.a)} to ${name(l.b)}`)
    else if (!stages.some((s) => s.linkId === l.id)) stages.push({ name: `the link between ${name(l.a)} and ${name(l.b)}`, linkId: l.id, rate, best: rate, worst: rate / 2, basis: 'physics' })
  }
  if (!toStorage && storage) unknown.push(`${name(storage)} to ${name(hostId)}`)
  if (!toCopy && target?.id !== hostId) unknown.push(`${name(hostId)} to ${target?.name ?? `the copy made by ${p.name}`}`)

  if (isTape(env, catalog, p)) {
    const t = tapeDrives(env, catalog, target, writer), rate = t.each * t.count
    stages.push({ name: t.count === 1 ? `the tape drive${target && !/^tape drive\b/i.test(target.name) ? ` in ${target.name}` : ''}` : `the ${t.count} tape drives in ${target!.name}`, deviceId: target?.id, rate, ...(t.count > 1 ? { each: t.each } : {}), best: rate * 2, worst: t.each, basis: t.basis })
    notes.push(streams(t), ...t.notes)
  } else if (stages.length) {
    const service = catalog.product(p.productId)
    notes.push(`How fast ${exact && target ? target.name : service?.category === 'cloud-storage' ? service.name : p.name} itself can take in or give back data is not recorded. If it is slower than the links, the time is longer.`)
  }

  const slowest = stages.reduce<Stage | null>((a, b) => (!a || b.rate < a.rate ? b : a), null), gaps = [...new Set(unknown)]
  if (tb === null) needs.push(`How much data ${parts.map((x) => x.name).join(' and ') || 'the workload'} holds`)
  if (!slowest) needs.push(`The speed of the link to ${target?.name ?? `the copy made by ${p.name}`}`)
  else if (gaps.length) notes.push(`The speed of ${gaps.length === 1 ? 'this link' : 'these links'} is not recorded: ${gaps.join('; ')}. If ${gaps.length === 1 ? 'it is' : 'one of them is'} slower than ${slowest.name}, the copy takes longer.`)
  if (tb !== null) notes.push(`Uses the ${terabytes(tb)} of storage assigned to ${parts.map((x) => x.name).join(' and ')}. If less is in use, the time is shorter.`)
  const at = (rate: number) => (tb! * 1e6) / rate / 60
  const minutes = tb === null || !slowest ? null : { min: at(Math.min(...stages.map((s) => s.best))), max: at(Math.min(...stages.map((s) => s.worst))) }
  return { tb, toStorage, toCopy, stages, slowest, minutes, unknown: gaps, notes, needs }
}
