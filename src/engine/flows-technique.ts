import type { Catalog } from '@/catalog/load'
import type { Device, Environment, Partition, Protection, Workload } from '@/model/environment'

/** How a second copy is kept up to date. It decides who sends what, and whether anything runs at the other end. */

export type Technique =
  | 'array' // the array sends the writes; no server at the other end takes part
  | 'machine' // the hypervisor sends changed blocks of a virtual machine, whose copy is switched off
  | 'disks' // the operating system writes its disks twice; the second set stays closed
  | 'journal' // IBM i journal entries, applied to a live copy
  | 'log' // database log records, applied by a standby database that is running
  | 'both' // two databases that are both in use

const MACHINE = /vsphere|vmware|zerto|hyper-?v|\bsrm\b|site recovery|nutanix/i
/** Mirrors that a hypervisor or its partner makes, whatever the record calls them. Site Recovery Manager only starts the recovery, so it says nothing about who copies. */
const MACHINE_MIRROR = /vsphere rep|zerto|hyper-?v|veeam|recoverpoint for|vmware live|nutanix/i
const STARTS_ONLY = /\bsrm\b|site recovery manager/i
const DATABASE = /data ?guard|oracle|hana|hadr|db2|sql|always ?on|availability group|golden ?gate|postgres|mongo|sybase|log shipping|database/i

export function techniqueOf(p: Protection, part: Partition, catalog: Catalog): Technique {
  if (p.kind === 'host-mirror') return 'disks'
  if (p.kind === 'db-active-active') return 'both'
  if (p.kind === 'db-replication') return part.osId === 'ibm-i' ? 'journal' : 'log'
  const words = `${p.productId ?? ''} ${p.name}`, byHypervisor = catalog.product(p.productId)?.category === 'hypervisor'
  if (p.kind !== 'logical-replication') return part.kind === 'vm' && !STARTS_ONLY.test(p.name) && (byHypervisor || MACHINE_MIRROR.test(words)) ? 'machine' : 'array'
  if (byHypervisor || MACHINE.test(words)) return 'machine'
  return part.osId === 'ibm-i' ? 'journal' : part.kind === 'vm' && !DATABASE.test(words) ? 'machine' : 'log'
}

const installed = (env: Environment, part: Partition) => env.software.filter((s) => s.on.kind === 'partition' && s.on.id === part.id).map((s) => s.productId ?? s.label ?? '')

const NAMED_FOR_IT = /(?:^|[^a-z])ora|sql|db|hana|postgres/i // ORAPRD, tms-sql01, hildb01
/** Whether anything says that this partition holds a database. A file server or a web server has none, and its walk should not claim one. */
export function holdsDatabase(env: Environment, w: Workload, part: Partition): boolean {
  const tier = w.members.find((m) => m.partitionId === part.id)?.tier
  if (tier === 'db' || env.protections.some((p) => p.kind.startsWith('db-') && p.scope.partitionIds.includes(part.id))) return true
  return /ibm-i|z-?os/.test(part.osId ?? '') || installed(env, part).some((s) => DATABASE.test(s)) || (tier === 'all' && (!!w.productId || NAMED_FOR_IT.test(part.name)))
}

/** The partition that receives the changes, when the record points to one. The same operating system is not enough: that could be any machine. */
export function receiver(env: Environment, p: Protection, part: Partition, to: Device, technique: Technique): { part?: Partition; sure: boolean } {
  if (technique === 'array' || technique === 'machine') return { sure: true }
  const here = env.partitions.filter((x) => x.deviceId === to.id && x.kind !== 'vios' && x.id !== part.id)
  const databases = installed(env, part).filter((s) => DATABASE.test(s)), together = env.workloads.filter((w) => w.members.some((m) => m.partitionId === part.id)).flatMap((w) => w.members.map((m) => m.partitionId))
  const clues: ((x: Partition) => boolean)[] = [
    (x) => p.scope.partitionIds.includes(x.id),
    (x) => technique !== 'disks' && installed(env, x).some((s) => databases.includes(s)),
    (x) => together.includes(x.id) && x.osId === part.osId,
  ]
  for (const clue of clues) { const found = here.filter(clue); if (found.length === 1) return { part: found[0], sure: true } }
  const standby = here.filter((x) => x.purpose === 'ha' || x.purpose === 'dr')
  return here.length === 1 && standby.length === 1 ? { part: standby[0], sure: false } : { sure: false }
}

const READING: [RegExp, string][] = [
  [/hana/i, 'Reports can use the second copy only if the read-enabled mode of HANA system replication is set up.'],
  [/oracle|data ?guard/i, 'Reports can use the standby while it follows only with the Active Data Guard option, which has its own licence.'],
  [/db2|hadr/i, 'Reports can use the standby only if reads on standby are switched on.'],
  [/sql.?server|always ?on|availability group/i, 'Reports can use the second copy only if it is set up as a readable secondary, which depends on the edition.'],
]
/** What it takes to read from a standby database while it follows. */
export function readingNeeds(env: Environment, p: Protection, part: Partition, workloadProduct = ''): string {
  const words = [p.name, p.productId ?? '', ...installed(env, part), workloadProduct]
  for (const w of words) { const hit = READING.find(([re]) => re.test(w)); if (hit) return hit[1] }
  return 'Whether reports can use the second copy while it follows depends on the database and its licence.'
}
