import type { Catalog } from '@/catalog/load'
import type { Environment, Link, Partition, Protection } from '@/model/environment'
import type { Basis, Range } from './flows-types'
import { terabytes } from './flows-text'
import { categoryOf, LAN, SAN, type Graph } from './graph'

/** How long it takes to move a client's data, worked out from its size and the slowest stage on the way. */

export interface Stage {
  name: string // "2 tape drives in TS4300"
  deviceId?: string; linkId?: string
  rate: number // MB/s, at the rated speed
  best: number; worst: number // what is seen in practice
  basis: Basis
}
export interface Transfer {
  tb: number | null
  toStorage: Link[] | null // between the server and its storage
  toCopy: Link[] | null // between the server and the copy
  stages: Stage[]
  slowest: Stage | null
  minutes: Range | null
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

export function transfer(env: Environment, catalog: Catalog, g: Graph, p: Protection, parts: Partition[], hostId: string): Transfer {
  const name = (id: string) => env.devices.find((d) => d.id === id)?.name ?? id
  const notes: string[] = [], needs: string[] = [], stages: Stage[] = []
  const tb = dataSize(parts), storage = parts[0]?.storage[0]?.deviceId
  const toStorage = !storage || storage === hostId ? [] : g.path(hostId, storage, [...SAN, 'lan'])
  const toCopy = p.toDeviceId ? copyPath(g, hostId, p.toDeviceId) : null

  for (const l of [...(toStorage ?? []), ...(toCopy ?? [])]) {
    const rate = lineRate(l)
    // Protocol overhead, sharing with other work and pauses: half the line rate is a cautious floor.
    if (rate && !stages.some((s) => s.linkId === l.id)) stages.push({ name: `the link between ${name(l.a)} and ${name(l.b)}`, linkId: l.id, rate, best: rate, worst: rate / 2, basis: 'typical' })
  }

  const target = env.devices.find((d) => d.id === p.toDeviceId)
  if (p.kind === 'backup-tape' || (target && categoryOf(target, catalog) === 'tape-library')) {
    const words = `${target?.name ?? ''} ${target?.label ?? ''} ${target?.config.notes ?? ''} ${env.software.filter((s) => s.on.id === target?.id).map((s) => s.productId).join(' ')}`
    const gen = Number(/lto[\s-]*(\d+)/i.exec(words)?.[1] ?? 0) || undefined
    const id = gen && gen >= 10 ? 'lto10-native-mbs' as const : 'lto9-native-mbs' as const
    const each = catalog.limit(id, 400), drives = target?.config.drivesInstalled ?? 1
    stages.push({ name: drives === 1 ? `the tape drive${target ? ` in ${target.name}` : ''}` : `the ${drives} tape drives in ${target!.name}`, deviceId: target?.id, rate: each * drives, best: each * drives * 2, worst: each, basis: catalog.limits.has(id) ? 'catalog' : 'typical' })
    notes.push(`Tape time uses ${each} MB/s for each drive. The short end is ${drives === 1 ? 'the drive' : `${drives === 2 ? 'both' : `all ${drives}`} drives`} with data that halves in size when compressed; the long end is one drive with data that does not compress.`)
    if (!gen) notes.push('The generation of the tape drives is not recorded, so LTO-9 speed is used. Older drives take longer.')
    else if (gen < 9) notes.push(`These are LTO-${gen} drives, which are slower than the LTO-9 speed used here, so the real time is longer.`)
    if (!target?.config.drivesInstalled) notes.push('The number of tape drives is not recorded, so one is assumed.')
  } else if (stages.length) {
    notes.push(`How fast ${target?.name ?? p.name} itself can take in or give back data is not recorded. If it is slower than the links, the time is longer.`)
  }

  const slowest = stages.reduce<Stage | null>((a, b) => (!a || b.rate < a.rate ? b : a), null)
  if (tb === null) needs.push(`How much data ${parts.map((x) => x.name).join(' and ') || 'the workload'} holds`)
  if (!slowest) needs.push(`The speed of the link to ${target?.name ?? `the copy made by ${p.name}`}`)
  if (tb !== null) notes.push(`Uses the ${terabytes(tb)} of storage assigned to ${parts.map((x) => x.name).join(' and ')}. If less is in use, the time is shorter.`)
  const at = (rate: number) => (tb! * 1e6) / rate / 60
  const minutes = tb === null || !slowest ? null : { min: at(Math.min(...stages.map((s) => s.best))), max: at(Math.min(...stages.map((s) => s.worst))) }
  return { tb, toStorage, toCopy, stages, slowest, minutes, notes, needs }
}
