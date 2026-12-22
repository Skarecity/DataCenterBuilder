import type { Device, Partition, Protection } from '@/model/environment'
import { canHost, reaches } from './drills-place'
import { isBackup, isComputeHa, isContinuous, isSnapshot, targetOf } from './drills-protection'
import type { World } from './drills-world'
import { techniqueOf } from './flows-technique'
import { list } from './flows-text'
import { isStorage, LAN, SAN } from './graph'

/** The second copy of a running system: who opens it, what it depends on, and whether that still works. */

/** The hypervisor or a tool beside it copies the whole machine. The replica is that same machine, so no other partition stands in for it. */
export const copiesMachine = (w: World, p: Protection, part: Partition) => isContinuous(p) && techniqueOf(p, part, w.catalog) === 'machine'

/** The partition on that server that holds the live copy, when one is recorded as a standby. */
export function standbyOn(w: World, part: Partition, server: Device): Partition | undefined {
  const team = new Set(w.env.workloads.filter((x) => x.members.some((m) => m.partitionId === part.id)).flatMap((x) => x.members.map((m) => m.partitionId)))
  const fit = w.on(server.id).filter((x) => x.id !== part.id && x.kind !== 'vios' && x.osId === part.osId && (x.purpose === 'ha' || x.purpose === 'dr'))
  return fit.find((x) => team.has(x.id)) ?? fit[0]
}

/** Arrays that hold the copy a server would open: those of its standby, or else the only one that its partitions use or that it reaches. */
function storesOf(w: World, server: Device, standby?: Partition): Device[] {
  const used = (parts: Partition[]) => [...new Set(parts.flatMap((p) => p.storage.map((s) => s.deviceId)))]
  if (standby) return used([standby]).filter((id) => id !== server.id).map((id) => w.dev(id)).filter((d): d is Device => !!d)
  const here = used(w.on(server.id).filter((p) => p.kind !== 'vios'))
  const found = here.length ? here : w.env.devices.filter((d) => d.siteId === server.siteId && w.category(d.id) === 'storage-array' && w.base.graph.path(server.id, d.id, [...SAN, ...LAN])).map((d) => d.id)
  const only = found.length === 1 && found[0] !== server.id ? w.dev(found[0]) : undefined
  return only ? [only] : []
}

/** Why a copy that a server keeps live cannot be opened, or undefined when it can. */
export function copyTrouble(w: World, part: Partition, server: Device, whole: boolean): string | undefined {
  if (!w.alive(server.id)) return `Its copy is on ${server.name}, which ${w.fate(server.id)}.`
  const standby = whole ? undefined : standbyOn(w, part, server)
  if (standby && w.deadParts.has(standby.id)) return `Its copy is on ${standby.name}, which has stopped.`
  const lost = storesOf(w, server, standby).find((d) => !w.storeUp(d.id)), own = lost && part.storage.some((s) => s.deviceId === lost.id)
  if (lost) return `${standby?.name ?? server.name} keeps the copy on ${own ? `the same array, ${lost.name}` : lost.name}, which ${w.fate(lost.id)}.`
  const health = standby && w.health(standby)
  return health && !health.ok && health.why === 'path' ? `Its copy is on ${standby.name}, and ${health.cause}.` : undefined
}

/** What has to come back before this copy can be used at another site. Empty when nothing is missing, or it never could be used. */
function recoveryOut(w: World, part: Partition, p: Protection): string[] {
  const t = targetOf(w.env, p, part, w.catalog), to = t.device, arch = w.arch(part.deviceId)
  if (!to) return t.site && w.lostSites.has(t.site.id) ? [t.site.name] : []
  if (w.dead.get(to.id) === 'site') return [w.siteOf(to.id)!.name]
  const bad = w.broken(to.id)
  if (bad) return [bad.name]
  if (!isStorage(to, w.catalog)) {
    if (!isDead(w, to, part, p)) return []
    const standby = copiesMachine(w, p, part) ? undefined : standbyOn(w, part, to)
    const lost = storesOf(w, to, standby).map((d) => w.broken(d.id)).find((d) => d)
    return [lost?.name ?? standby?.name ?? to.name]
  }
  const key = `${to.siteId}|${arch}|${to.id}`, hit = w.recoverySite.get(key)
  if (hit) return hit
  const there = w.base.servers.filter((d) => d.siteId === to.siteId && d.id !== part.deviceId && canHost(w, d.id, arch)), out = there.length && !there.some((d) => w.alive(d.id) && reaches(w, d.id, to.id)) ? there.filter((d) => !w.alive(d.id)).map((d) => d.name) : []
  w.recoverySite.set(key, out)
  return out
}
const isDead = (w: World, to: Device, part: Partition, p: Protection) => !!copyTrouble(w, part, to, copiesMachine(w, p, part))

/** With backups and nothing else, a server at another site is all there is to restore onto when the building is lost. */
function restoreOut(w: World, part: Partition, workload: string): string[] {
  const home = w.dev(part.deviceId)?.siteId, arch = w.arch(part.deviceId)
  if (!arch || !w.protections(part).some(isBackup)) return []
  const key = `restore|${home}|${arch}`, hit = w.recoverySite.get(key), far = hit ? [] : w.base.servers.filter((d) => d.siteId !== home && canHost(w, d.id, arch))
  const out = hit ?? (far.some((d) => w.alive(d.id)) ? [] : far.map((d) => d.name))
  w.recoverySite.set(key, out)
  return out.length ? [`${workload} has no server at another site to be restored on until ${list(out)} ${out.length === 1 ? 'is' : 'are'} back`] : []
}

/** Protections that worked before the fault and cannot run now, and recovery sites that could not take over any more. */
export function brokenProtections(w: World, part: Partition, workload: string): string[] {
  const home = w.dev(part.deviceId)?.siteId, away: { p: Protection; out: string[] }[] = []
  const broken = w.protections(part).flatMap((p) => {
    if (isComputeHa(p)) return []
    const t = targetOf(w.env, p, part, w.catalog), to = t.device?.id, at = t.device?.siteId ?? t.site?.id
    if (isContinuous(p) && at && at !== home) away.push({ p, out: recoveryOut(w, part, p) })
    if (to && w.broken(to)) return [`${w.label(p)} cannot run, because ${t.device!.name} ${w.fate(to)}`]
    if (!to && t.site && w.lostSites.has(t.site.id)) return [`${w.label(p)} cannot run, because ${t.site.name} is lost`]
    if (t.device && isContinuous(p) && !isStorage(t.device, w.catalog) && isDead(w, t.device, part, p)) return [`${w.label(p)} cannot run. ${copyTrouble(w, part, t.device, copiesMachine(w, p, part))!.replace(/\.$/, '')}`]
    const from = ['active-active', 'sync-mirror', 'async-mirror'].includes(p.kind) ? p.fromDeviceId ?? part.storage[0]?.deviceId : part.deviceId
    if (!to || !from || to === from || isSnapshot(p)) return []
    const all = ['replication', 'backup', ...SAN, ...LAN] as const
    const way = w.base.graph.path(from, to, all)
    return way && !w.stillReaches(from, to, all) ? [`${w.label(p)} cannot run, because ${w.name(from)} no longer reaches ${t.device!.name}${way.some((l) => l.assumed.length) ? ', going by cabling that was assumed' : ''}`] : []
  })
  const out = away.filter((x) => x.out.length), back = (names: string[]) => `until ${list(names)} ${new Set(names).size === 1 ? 'is' : 'are'} back`
  if (!away.length && w.dead.size) return [...broken, ...restoreOut(w, part, workload)]
  if (!out.length) return broken
  return [...broken, ...(out.length === away.length ? [`${workload} has no recovery site ${back(out.flatMap((x) => x.out))}`] : out.map((x) => `${w.label(x.p)} could not take over for ${part.name} ${back(x.out)}`))]
}
