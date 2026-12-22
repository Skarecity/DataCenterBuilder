import type { Catalog } from '@/catalog/load'
import { CAPABILITIES, type CapabilityId } from '@/catalog/registry'
import type { Environment, Partition, Protection } from '@/model/environment'
import { isBackup, isComputeHa, isSnapshot } from './drills-protection'
import { Ctx, isCollected } from './findings/context'
import { hasCleanRoom, hasMfa } from './findings/cyber'
import { SAN } from './graph'

export interface Capability { have: boolean; by: string[] }

/** Things a product brings simply by being installed. Everything else has to show in how the environment is set up. */
const BY_PRODUCT = new Set<CapabilityId>([
  'live-mobility', 'ransomware-detection', 'encryption-in-memory', 'quantum-safe', 'automation', 'infrastructure-as-code', 'observability', 'resource-optimisation', 'capacity-on-demand',
  'shared-capacity-pool', 'concurrent-maintenance', 'compliance-automation', 'containers', 'ai-inference', 'inline-compression', 'storage-virtualisation', 'automated-tiering',
])
/** Many products can be automated or watched. Only a tool made for the job means that somebody does it. */
const MADE_FOR: Partial<Record<CapabilityId, string[]>> = { 'automation': ['automation'], 'infrastructure-as-code': ['automation'], 'observability': ['observability', 'automation'], 'compliance-automation': ['automation', 'security'], 'containers': ['container-platform'] }
/** What software does by its nature, for when its catalog entry is missing or thin. */
const SOFTWARE: [RegExp, CapabilityId[]][] = [
  [/ansible/, ['automation']], [/terraform/, ['infrastructure-as-code']], [/instana|storage-insights|splunk|nagios|zabbix|dynatrace|datadog/, ['observability']], [/turbonomic/, ['resource-optimisation']],
  [/powervc/, ['automation']], [/ransomware detection/, ['ransomware-detection']], [/openshift|kubernetes/, ['containers']], [/powersc|concert/, ['compliance-automation']],
]
/** What a machine does without being set up for it. Owning a server that could run containers is not the same as running them. */
const BOX_GIVES = new Set<CapabilityId>(['ransomware-detection', 'encryption-in-memory', 'quantum-safe', 'concurrent-maintenance', 'inline-compression', 'automated-tiering'])
const RENTED = new Set<CapabilityId>(['capacity-on-demand', 'concurrent-maintenance', 'live-mobility'])

/**
 * What this environment can do today, and what gives it that. "Able to" is not enough: an array that offers locked
 * copies counts only when such copies are being made.
 */
export function capabilities(env: Environment, catalog: Catalog): Map<CapabilityId, Capability> {
  const c = new Ctx(env, catalog, '0000-00-00'), by = new Map<CapabilityId, Set<string>>()
  const add = (id: CapabilityId, ...names: string[]) => { if (names.length) by.set(id, new Set([...(by.get(id) ?? []), ...names])) }
  const covering = (test: (x: Protection, p: Partition) => boolean) => env.protections.filter((x) => c.important.some((p) => c.protections(p).includes(x) && test(x, p))).map((x) => x.name)
  const away = (x: Protection, p: Partition) => { const t = c.targetSite(x, p); return !!t && t.id !== c.siteOf(p)?.id }

  add('local-ha', ...covering((x) => isComputeHa(x) || x.kind === 'db-active-active'))
  add('active-active-storage', ...covering((x) => x.kind === 'active-active'))
  add('active-active-database', ...covering((x) => x.kind === 'db-active-active'))
  add('sync-replication', ...covering((x) => ['active-active', 'sync-mirror', 'db-active-active'].includes(x.kind) || (x.kind === 'db-replication' && x.rpoMin === 0)))
  add('async-replication', ...covering((x) => x.kind === 'async-mirror'))
  add('logical-replication', ...covering((x) => x.kind === 'logical-replication' || x.kind === 'db-replication'))
  add('dr-orchestration', ...covering((x, p) => !!x.automated && !isBackup(x) && away(x, p)))
  add('cloud-dr', ...covering((x, p) => !isBackup(x) && c.targetSite(x, p)?.kind === 'cloud'))
  add('point-in-time-copy', ...covering((x) => isSnapshot(x)))
  add('immutable-copy', ...covering((x) => x.immutable || x.kind === 'immutable-snapshot' || x.kind === 'vault'))
  add('offline-copy', ...covering((x) => !!x.offline))
  add('air-gap', ...covering((x) => !!x.offline || x.kind === 'vault'))
  add('offsite-backup', ...covering((x, p) => isBackup(x) && (away(x, p) || isCollected(x))))
  if (hasCleanRoom(c)) add('clean-room-recovery', ...env.software.filter((s) => /clean.?room|cyber.?vault|isolated recovery/i.test(s.label ?? '')).map((s) => s.label!))
  if (hasMfa(c)) add('mfa', env.software.find((s) => /factor|mfa/i.test(s.label ?? ''))?.label ?? 'Sign-in service')

  const homes = c.homeSites.filter((s) => s.kind !== 'cloud'), hosts = [...new Set(c.important.map((p) => p.deviceId))]
  if (homes.length && homes.every((s) => s.powerFeeds === 2) && !env.devices.some((d) => d.config.powerFeeds === 1 && homes.some((s) => s.id === d.siteId))) add('redundant-power', ...homes.map((s) => s.name))
  const pairs = c.important.flatMap((p) => c.storageOf(p).map((s) => [p.deviceId, s.id] as const))
  if (pairs.length && [...new Set(pairs.map((x) => x.join('|')))].every((x) => { const [a, b] = x.split('|') as [string, string]; return c.graph.routes(a, b, SAN).length > 1 })) add('redundant-fabric', ...env.devices.filter((d) => c.is(d, 'san-switch', 'san-director') && homes.some((s) => s.id === d.siteId)).map((d) => d.name))
  const io = hosts.filter((h) => c.on(h).some((p) => p.kind === 'vios'))
  if (io.length && io.every((h) => c.on(h).filter((p) => p.kind === 'vios').length > 1)) add('redundant-io-server', ...io.flatMap((h) => c.on(h).filter((p) => p.kind === 'vios').map((p) => p.name)))
  const stores = [...new Set(c.important.flatMap((p) => c.storageOf(p)))]
  if (stores.length && stores.every((d) => d.config.encrypted)) add('encryption-at-rest', ...stores.map((d) => d.name))
  const lines = env.links.filter((l) => c.siteOf(c.devices.get(l.a))?.id !== c.siteOf(c.devices.get(l.b))?.id)
  if (lines.length && lines.every((l) => l.encrypted)) add('encryption-in-flight', 'Encrypted lines between sites')

  const gives = (id: CapabilityId, category: string, soft: boolean) => (soft ? BY_PRODUCT.has(id) && (!MADE_FOR[id] || MADE_FOR[id].includes(category)) : category.startsWith('cloud') ? RENTED.has(id) : BOX_GIVES.has(id))
  for (const d of env.devices) { const p = c.product(d); for (const id of p?.capabilities ?? []) if (gives(id as CapabilityId, p!.category, false)) add(id as CapabilityId, d.name) }
  for (const s of env.software) {
    const p = catalog.product(s.productId), name = p?.name ?? s.label ?? s.productId
    if (!name) continue
    for (const id of p?.capabilities ?? []) if (gives(id as CapabilityId, p!.category, true)) add(id as CapabilityId, name)
    for (const [re, ids] of SOFTWARE) if (re.test(`${s.productId ?? ''} ${name}`.toLowerCase())) for (const id of ids) add(id, name)
  }
  for (const p of env.partitions) if (p.kind === 'container-node') add('containers', p.name)
  return new Map((Object.keys(CAPABILITIES) as CapabilityId[]).map((id) => [id, { have: by.has(id), by: [...(by.get(id) ?? [])] }]))
}
