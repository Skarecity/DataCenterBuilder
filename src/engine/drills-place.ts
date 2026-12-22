import type { Device, Partition } from '@/model/environment'
import type { World } from './drills-world'
import { terabytes } from './flows-text'
import { LAN, SAN } from './graph'
import { overCap } from './ibmi'

const ANY = [...SAN, ...LAN]

/** Where a partition could run after a failure, and whether it would fit. */

export interface Fit { fits: boolean | 'unknown'; gaps: string[] }

/** Room on a server once the production work already there is counted. Test systems could be switched off, so they are not. */
export function fitOn(w: World, d: Device, parts: Partition[]): Fit {
  const moving = new Set(parts.map((p) => p.id)), staying = w.on(d.id).filter((p) => !moving.has(p.id) && (p.purpose === 'production' || p.kind === 'vios'))
  const sum = (list: Partition[], k: 'cores' | 'memoryGB') => list.reduce((n, p) => n + (p[k] ?? 0), 0)
  const who = parts.length === 1 ? parts[0]!.name : `${parts.map((p) => p.name).join(' and ')} together`, verb = parts.length === 1 ? 'uses' : 'use'
  const gaps: string[] = [], cores = d.config.coresActive ?? d.config.coresInstalled
  const needMem = sum(parts, 'memoryGB'), needCores = sum(parts.filter((p) => p.kind !== 'vm'), 'cores') // virtual machines share cores
  const usedMem = sum(staying, 'memoryGB'), usedCores = sum(staying.filter((p) => p.kind !== 'vm'), 'cores')
  const other = (n: number, unit: string) => (n ? `, with ${n}${unit} already in use` : '')
  // One system without a size on record is enough to leave the answer open. A Virtual I/O Server is too small to matter.
  const all = [...staying, ...parts], sized = (k: 'cores' | 'memoryGB') => all.every((p) => p[k] !== undefined || p.kind === 'vios' || (k === 'cores' && p.kind === 'vm'))
  let known = false
  if (d.config.memoryGB !== undefined && needMem) {
    known = sized('memoryGB')
    if (needMem > d.config.memoryGB - usedMem) gaps.push(`${d.name} is too small: it has ${d.config.memoryGB} GB of memory${other(usedMem, ' GB')}, and ${who} ${verb} ${needMem} GB.`)
  }
  if (cores !== undefined && needCores) {
    known ||= sized('cores')
    if (needCores > cores - usedCores) {
      const spare = d.config.coresInstalled !== undefined && needCores <= d.config.coresInstalled - usedCores
      gaps.push(`${d.name} is too small: it has ${cores} ${d.config.coresActive === undefined ? '' : 'active '}processor cores${other(usedCores, '')}, and ${who} ${verb} ${needCores}.${spare ? ' Enough cores are installed, but more would have to be activated.' : ''}`)
    }
  }
  const product = w.catalog.product(d.productId), cap = gaps.length ? undefined : overCap(product, all, d.config.coresInstalled), before = overCap(product, staying, d.config.coresInstalled)
  if (cap && !before) gaps.push(`${d.name} is too small: ${cap.limit}, and ${staying.some((p) => p.osId === 'ibm-i') ? 'the systems there would use' : `${who} ${verb}`} ${cap.use}.`)
  return { fits: gaps.length ? false : known ? true : 'unknown', gaps }
}

export const canHost = (w: World, id: string, arch: ReturnType<World['arch']>) => ['server', 'mainframe', 'cloud-compute'].includes(w.category(id) ?? '') && (!arch || w.arch(id) === arch)

/** Working servers of the right kind, best first: the one named, then the site that holds the data, then the ones with room. */
export function hosts(w: World, part: Partition, prefer: { deviceId?: string; siteId?: string } = {}): { device: Device; fit: Fit }[] {
  const arch = w.arch(part.deviceId)
  const score = (x: { device: Device; fit: Fit }) => (x.device.id === prefer.deviceId ? 8 : 0) + (x.device.siteId === prefer.siteId ? 4 : 0) + (x.fit.fits === true ? 2 : x.fit.fits === 'unknown' ? 1 : 0)
  return w.base.servers
    .filter((d) => d.id !== part.deviceId && w.alive(d.id) && canHost(w, d.id, arch))
    .map((device) => ({ device, fit: fitOn(w, device, [part]) }))
    .sort((a, b) => score(b) - score(a) || (b.device.config.memoryGB ?? 0) - (a.device.config.memoryGB ?? 0))
}

/** Can this server use that array? True when it has a path, or when its cabling is not recorded at all. Between sites only a storage network counts, unless both ends were set up to serve every server. */
export function reaches(w: World, hostId: string, storageId: string, everywhere = false): boolean {
  if (hostId === storageId) return true
  if (!w.storeUp(storageId)) return false
  const near = w.dev(hostId)?.siteId === w.dev(storageId)?.siteId
  if (w.stillReaches(hostId, storageId, near || everywhere ? ANY : SAN)) return true // a line that only carries replication does not count: nothing is zoned or mapped across it
  const cabled = w.env.links.some((l) => (l.a === hostId || l.b === hostId) && (l.purpose === 'san' || l.kind === 'fc'))
  return !cabled && near
}

export interface Room { state: 'ok' | 'unknown' | 'none'; device?: Device; gaps: string[] }

/** Somewhere to put restored data near a server. */
export function roomFor(w: World, host: Device, tb: number | null, part: Partition): Room {
  const free = (d: Device) => (d.config.usableTB === undefined ? undefined : d.config.usableTB - (d.config.usedTB ?? 0))
  const own = part.storage.find((s) => w.storeUp(s.deviceId) && (s.deviceId !== part.deviceId || host.id === part.deviceId) && reaches(w, host.id, s.deviceId))
  if (own) return { state: 'ok', device: w.dev(own.deviceId), gaps: [] } // the original volumes can be written over
  const near = (w.base.stores.get(host.siteId) ?? []).filter((d) => w.storeUp(d.id) && reaches(w, host.id, d.id))
  const size = tb === null ? 'the data' : terabytes(tb)
  const fits = near.find((d) => tb !== null && (free(d) ?? -1) >= tb)
  if (fits) {
    const os = part.osId, compat = w.catalog.product(fits.productId)?.compat.find((c) => c.with === os)
    if (compat?.support !== 'unsupported') return { state: 'ok', device: fits, gaps: compat?.support === 'supported' ? [] : [`${fits.name} has room for ${size}. Check that it supports the operating system of ${part.name}.`] }
  }
  if ((free(host) ?? -1) >= (tb ?? Infinity)) return { state: 'ok', device: host, gaps: [] }
  const unsure = near.find((d) => free(d) === undefined || tb === null)
  if (unsure) return { state: 'unknown', device: unsure, gaps: [`Whether ${unsure.name} has room for ${size} is not recorded.`] }
  if (near.length && !fits) return { state: 'none', gaps: [`No working array near ${host.name} has room for ${size}.`] }
  // A server that is there but has no storage on record may well have disks inside.
  if (host.id !== part.deviceId && host.config.usableTB === undefined) return { state: 'unknown', gaps: [`No storage is recorded for ${host.name}, so whether it can hold ${size} is unknown.`] }
  return { state: 'none', gaps: [`No other storage on record can hold ${size} for ${host.name}.`] }
}
