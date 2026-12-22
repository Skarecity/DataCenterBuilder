import { z } from 'zod'

/**
 * What a client has. Plain JSON: saved to disk by the user, never sent anywhere.
 * Anything the tool filled in rather than read is listed in `assumed`, so the client can correct it.
 */

const id = z.string().min(1)

export const Assumption = z.strictObject({ field: z.string(), value: z.string(), why: z.string() })
const provenance = {
  origin: z.string().optional(), // the pasted line this came from
  assumed: z.array(Assumption).default([]),
}

export const SiteRole = z.enum(['production', 'ha', 'dr', 'backup', 'branch', 'cloud'])
export const Site = z.strictObject({
  id, name: z.string(), role: SiteRole,
  kind: z.enum(['own', 'colo', 'cloud']).default('own'),
  providerId: z.string().optional(), // catalog id when kind is cloud
  region: z.string().optional(),
  location: z.string().optional(),
  distanceKm: z.number().nonnegative().optional(), // from the production site
  powerFeeds: z.number().int().min(1).max(2).default(2),
  ups: z.boolean().optional(),
  generator: z.boolean().optional(),
  ...provenance,
})

export const Rack = z.strictObject({ id, siteId: id, name: z.string(), units: z.number().int().min(1).max(100).default(42), ...provenance })

export const Device = z.strictObject({
  id, name: z.string(), siteId: id,
  productId: z.string().optional(), // absent when not recognised
  label: z.string().optional(), // what the client called it, when not recognised
  category: z.string().optional(), // best guess when not recognised
  rackId: z.string().optional(),
  u: z.number().int().positive().optional(), // lowest rack unit it occupies
  role: z.string().optional(),
  config: z.strictObject({
    coresInstalled: z.number().optional(), coresActive: z.number().optional(), memoryGB: z.number().optional(),
    usableTB: z.number().optional(), usedTB: z.number().optional(), effectiveTB: z.number().optional(),
    drives: z.number().optional(), firmware: z.string().optional(), serial: z.string().optional(),
    machineType: z.string().optional(), powerFeeds: z.number().int().min(1).max(2).optional(),
    encrypted: z.boolean().optional(), drivesInstalled: z.number().optional(), frames: z.number().optional(),
    notes: z.string().optional(),
  }).default({}),
  ...provenance,
})

export const StorageAttach = z.strictObject({
  deviceId: id,
  via: z.enum(['npiv', 'vscsi', 'fc', 'iscsi', 'nvme-of', 'nfs', 'smb', 'ficon', 'sas', 'internal', 'cloud']),
  usableTB: z.number().optional(),
})

export const Partition = z.strictObject({
  id, name: z.string(), deviceId: id,
  kind: z.enum(['lpar', 'vios', 'vm', 'container-node', 'bare-metal', 'cloud-instance']),
  osId: z.string().optional(), osVersion: z.string().optional(),
  cores: z.number().optional(), virtualProcessors: z.number().optional(), memoryGB: z.number().optional(),
  mode: z.enum(['dedicated', 'capped', 'uncapped']).optional(),
  purpose: z.enum(['production', 'ha', 'dr', 'test', 'development', 'infrastructure']).default('production'),
  storage: z.array(StorageAttach).default([]),
  ...provenance,
})

export const Workload = z.strictObject({
  id, name: z.string(), productId: z.string().optional(),
  criticality: z.enum(['mission', 'business', 'support']).default('business'),
  members: z.array(z.strictObject({ partitionId: id, tier: z.enum(['web', 'app', 'db', 'all']).default('all') })).min(1),
  rpoTargetMin: z.number().nonnegative().optional(), rtoTargetMin: z.number().nonnegative().optional(),
  ...provenance,
})

export const Link = z.strictObject({
  id, a: id, b: id, // device ids
  kind: z.enum(['fc', 'ficon', 'eth', 'sas', 'wan', 'dark-fibre', 'internet', 'coupling']),
  purpose: z.enum(['san', 'lan', 'mgmt', 'replication', 'backup', 'isl', 'wan', 'cloud']),
  count: z.number().int().positive().default(1), speedGb: z.number().positive().optional(),
  fabric: z.enum(['A', 'B']).optional(),
  distanceKm: z.number().nonnegative().optional(), rttMs: z.number().nonnegative().optional(), encrypted: z.boolean().optional(),
  ...provenance,
})

export const ProtectionKind = z.enum([
  // continuous
  'active-active', // both arrays serve the same volumes: HyperSwap, policy-based high availability, SafeGuard for others
  'sync-mirror', 'async-mirror', 'logical-replication', 'db-replication', 'db-active-active', 'host-mirror',
  // restart or fail over compute
  'cluster-ha', 'restart-ha',
  // copies
  'snapshot', 'immutable-snapshot', 'backup-disk', 'backup-vtl', 'backup-tape', 'backup-cloud', 'vault',
])

export const Protection = z.strictObject({
  id, name: z.string(), kind: ProtectionKind,
  productId: z.string().optional(),
  scope: z.strictObject({ // what it protects; empty lists mean everything at the site of `fromDeviceId`
    partitionIds: z.array(id).default([]), deviceIds: z.array(id).default([]),
  }),
  fromDeviceId: z.string().optional(), toDeviceId: z.string().optional(), toSiteId: z.string().optional(),
  rpoMin: z.number().nonnegative().optional(), // stated or derived data-loss window
  everyMin: z.number().positive().optional(), // interval for copies and backups
  offsiteEveryMin: z.number().positive().optional(), // how often tape cartridges leave the building
  retentionDays: z.number().nonnegative().optional(),
  immutable: z.boolean().default(false), offline: z.boolean().optional(),
  automated: z.boolean().optional(), // failover or restore is scripted or orchestrated; a cluster does it by itself unless this says no
  lastTested: z.string().optional(), // ISO date, or 'never'
  testTookMin: z.number().positive().optional(), // how long that recovery took, start to finish
  ...provenance,
})

export const SoftwareInstall = z.strictObject({
  id, productId: z.string().optional(), label: z.string().optional(), version: z.string().optional(),
  on: z.strictObject({ kind: z.enum(['environment', 'site', 'device', 'partition']), id: z.string().optional() }),
  ...provenance,
})

export const Environment = z.strictObject({
  schema: z.literal(1),
  name: z.string(), industry: z.string().optional(), notes: z.string().optional(),
  sites: z.array(Site).min(1), racks: z.array(Rack).default([]), devices: z.array(Device).default([]),
  partitions: z.array(Partition).default([]), workloads: z.array(Workload).default([]), links: z.array(Link).default([]),
  protections: z.array(Protection).default([]), software: z.array(SoftwareInstall).default([]),
})

export type Assumption = z.infer<typeof Assumption>
export type SiteRole = z.infer<typeof SiteRole>
export type Site = z.infer<typeof Site>
export type Rack = z.infer<typeof Rack>
export type Device = z.infer<typeof Device>
export type StorageAttach = z.infer<typeof StorageAttach>
export type Partition = z.infer<typeof Partition>
export type Workload = z.infer<typeof Workload>
export type Link = z.infer<typeof Link>
export type ProtectionKind = z.infer<typeof ProtectionKind>
export type Protection = z.infer<typeof Protection>
export type SoftwareInstall = z.infer<typeof SoftwareInstall>
export type Environment = z.infer<typeof Environment>
export type EnvironmentInput = z.input<typeof Environment>

/** Every dangling reference, in plain words. Empty means the environment is internally consistent. */
export function checkReferences(env: Environment): string[] {
  const out: string[] = []
  const sites = new Set(env.sites.map((x) => x.id)), racks = new Map(env.racks.map((x) => [x.id, x]))
  const devices = new Map(env.devices.map((x) => [x.id, x])), parts = new Set(env.partitions.map((x) => x.id))
  const need = (ok: boolean, msg: string) => { if (!ok) out.push(msg) }
  for (const list of [env.sites, env.racks, env.devices, env.partitions, env.workloads, env.links, env.protections, env.software]) {
    const ids = list.map((x) => x.id)
    for (const dup of ids.filter((x, i) => ids.indexOf(x) !== i)) out.push(`id "${dup}" is used twice`)
  }
  for (const r of env.racks) need(sites.has(r.siteId), `rack ${r.name} is in unknown site ${r.siteId}`)
  for (const d of env.devices) {
    need(sites.has(d.siteId), `${d.name} is in unknown site ${d.siteId}`)
    if (d.rackId) {
      need(racks.has(d.rackId), `${d.name} is in unknown rack ${d.rackId}`)
      const r = racks.get(d.rackId)
      if (r) need(r.siteId === d.siteId, `${d.name} and its rack ${r.name} are in different sites`)
    }
  }
  for (const p of env.partitions) {
    need(devices.has(p.deviceId), `partition ${p.name} is on unknown device ${p.deviceId}`)
    for (const s of p.storage) need(devices.has(s.deviceId), `partition ${p.name} uses unknown storage ${s.deviceId}`)
  }
  for (const w of env.workloads) for (const m of w.members) need(parts.has(m.partitionId), `workload ${w.name} runs on unknown partition ${m.partitionId}`)
  for (const l of env.links) for (const e of [l.a, l.b]) need(devices.has(e), `link ${l.id} ends at unknown device ${e}`)
  for (const p of env.protections) {
    for (const x of p.scope.partitionIds) need(parts.has(x), `${p.name} protects unknown partition ${x}`)
    for (const x of [...p.scope.deviceIds, p.fromDeviceId, p.toDeviceId]) if (x) need(devices.has(x), `${p.name} refers to unknown device ${x}`)
    if (p.toSiteId) need(sites.has(p.toSiteId), `${p.name} targets unknown site ${p.toSiteId}`)
  }
  for (const s of env.software) {
    if (s.on.kind === 'site') need(sites.has(s.on.id ?? ''), `software ${s.id} is on unknown site`)
    if (s.on.kind === 'device') need(devices.has(s.on.id ?? ''), `software ${s.id} is on unknown device`)
    if (s.on.kind === 'partition') need(parts.has(s.on.id ?? ''), `software ${s.id} is on unknown partition`)
  }
  return out
}

export const siteOf = (env: Environment, deviceId: string) => env.sites.find((s) => s.id === env.devices.find((d) => d.id === deviceId)?.siteId)
