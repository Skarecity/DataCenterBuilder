import type { Catalog } from '@/catalog/load'
import type { Device, Environment, Partition, Protection, ProtectionKind, Site } from '@/model/environment'
import { archOf, isServer, isStorage } from './graph'
import { byId } from './by-id'

/** What each kind of protection covers and where its copy lives. Shared by flows, drills and findings. */

const inGroup = <K extends ProtectionKind>(...kinds: K[]) => { const s = new Set<ProtectionKind>(kinds); return (p: { kind: ProtectionKind }) => s.has(p.kind) }

/** Made by the array, for volumes on that array only. */
export const isArrayCopy = inGroup('active-active', 'sync-mirror', 'async-mirror', 'snapshot', 'immutable-snapshot')
export const isSnapshot = inGroup('snapshot', 'immutable-snapshot')
export const isBackup = inGroup('backup-disk', 'backup-vtl', 'backup-tape', 'backup-cloud', 'vault')
/** Takes over without a person: said to, or a cluster that nobody called manual. */
export const isAutomatic = (p: Protection) => p.automated ?? p.kind === 'cluster-ha'
export const isComputeHa = inGroup('cluster-ha', 'restart-ha')
export const isContinuous = inGroup('active-active', 'sync-mirror', 'async-mirror', 'logical-replication', 'db-replication', 'db-active-active', 'host-mirror')
const isHostLevel = inGroup('logical-replication', 'db-replication')

/** True when an application write waits for the second copy. A database copy that states zero loss must be synchronous, and a mirror kept by the operating system that states a loss cannot be. */
export const isSynchronous = (p: Protection) => ['active-active', 'sync-mirror', 'db-active-active'].includes(p.kind) || (p.kind === 'host-mirror' && !p.rpoMin) || (isHostLevel(p) && p.rpoMin === 0)
export const isAsynchronous = (p: Protection) => isContinuous(p) && !isSynchronous(p)
/** Survives someone holding administrator rights. */
/** Real cartridges, and nobody said whether they stay in the drive. One on a shelf is out of an attacker's reach, one in the drive is not. */
export const isUnsureTape = (p: Protection, target?: string) => p.kind === 'backup-tape' && p.offline === undefined && !p.immutable && target !== 'virtual-tape'
export const isProtectedFromAdmin = (p: Protection) => p.immutable || p.offline || p.kind === 'immutable-snapshot' || p.kind === 'vault'

const deviceOf = (env: Environment, id?: string) => byId(env.devices, id)
const siteById = (env: Environment, id?: string) => byId(env.sites, id)

export function covers(env: Environment, p: Protection, part: Partition): boolean {
  if (part.kind === 'vios') return p.scope.partitionIds.includes(part.id)
  const { partitionIds, deviceIds } = p.scope
  if (partitionIds.length || deviceIds.length) {
    return partitionIds.includes(part.id) || deviceIds.includes(part.deviceId) || part.storage.some((s) => deviceIds.includes(s.deviceId))
  }
  const from = deviceOf(env, p.fromDeviceId)
  if (!from) return true // nothing narrows it down
  if (isArrayCopy(p) && part.storage.length && isStorage(from)) return part.storage.some((s) => s.deviceId === from.id)
  return from.siteId === deviceOf(env, part.deviceId)?.siteId
}

export const protectionsFor = (env: Environment, part: Partition) => env.protections.filter((p) => covers(env, p, part))

/** The name of a protection, with where it copies to when another one has the same name. */
export function labelOf(env: Environment, p: Protection): string {
  if (!env.protections.some((x) => x !== p && x.name === p.name)) return p.name
  const to = deviceOf(env, p.toDeviceId)?.name ?? siteById(env, p.toSiteId)?.name
  return to ? `${p.name} to ${to}` : p.name
}

export interface CopyTarget { device?: Device; site?: Site }

/** Where the second copy lives, as far as the environment says. */
export function targetOf(env: Environment, p: Protection, part: Partition, catalog?: Catalog): CopyTarget {
  const named = deviceOf(env, p.toDeviceId)
  if (named) return { device: named, site: siteById(env, p.toSiteId) ?? siteById(env, named.siteId) }
  if (isSnapshot(p) && !p.toSiteId) {
    const device = deviceOf(env, p.fromDeviceId) ?? deviceOf(env, part.storage[0]?.deviceId)
    return { device, site: siteById(env, device?.siteId) }
  }
  const site = siteById(env, p.toSiteId)
  if (!site || isBackup(p)) return { site }
  const here = env.devices.filter((d) => d.siteId === site.id && d.id !== part.deviceId)
  const host = deviceOf(env, part.deviceId)
  const device = isArrayCopy(p) || p.kind === 'host-mirror'
    ? here.find((d) => isStorage(d, catalog))
    : here.find((d) => isServer(d, catalog) && (!host || archOf(d, env, catalog) === archOf(host, env, catalog)))
  return { device, site }
}
