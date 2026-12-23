import type { Assumption, Environment, Partition, ProtectionKind, Site, StorageAttach, Link, Workload } from '@/model/environment'
import type { Family } from './notes/techniques'

export interface ImportResult {
  env: Environment
  format: { id: string; title: string; lines: [number, number] }[]
  understood: { line: number; text: string; as: string; objectIds: string[] }[]
  assumed: { objectId: string; text: string }[]
  unread: { line: number; text: string }[]
  questions: string[]
}

export interface Line { n: number; text: string }

/** A run of lines in one format. `host` and `on` come from the command line above it, when there is one. */
export interface Block {
  format: string
  lines: Line[]
  site?: DSite // from the nearest heading that names a site
  host?: string // the machine the command ran on, read from its prompt
  on?: string // the system named in the command, as in `lssyscfg -r lpar -m PROD1`
  fields?: string[] // column names given on the command line, as in `-F name,type_model`
}

/*
 * The draft. Parsers fill it with whatever they learn, in any order, by asking for "the machine with this serial"
 * or "the machine called this". References are object pointers, so a machine can gain its real name later.
 */
interface Drafted { origin?: string; line?: number; assumed: Assumption[]; id?: string }

export interface DSite extends Drafted {
  what: 'site'; name: string; aka: Set<string>; role: Site['role']; kind: Site['kind']; named: boolean; roleSaid: boolean
  providerId?: string; region?: string; location?: string; distanceKm?: number; powerFeeds?: 1 | 2; ups?: boolean; generator?: boolean
}
export interface DRack extends Drafted { what: 'rack'; name: string; site: DSite; units?: number }

export interface DeviceConfig {
  coresInstalled?: number; coresActive?: number; memoryGB?: number; usableTB?: number; usedTB?: number; effectiveTB?: number
  drives?: number; firmware?: string; serial?: string; machineType?: string; powerFeeds?: number; encrypted?: boolean
  drivesInstalled?: number; frames?: number; notes?: string
}
export interface DDevice extends Drafted {
  what: 'device'; name: string; named: boolean; site?: DSite; productId?: string; label?: string; category?: string
  candidates?: string[] // the client's words fit more than one product
  rack?: DRack; u?: number; role?: string; config: DeviceConfig; hosts?: string[]
  usedPercent?: number
  reachedBy?: StorageAttach['via'] // how servers reach this array, when the notes say
  beside?: DDevice // the server a tape drive was named with
  generic?: boolean // known only by what it is: "a tape library"
}
export interface DAttach { device: DDevice; via: StorageAttach['via']; usableTB?: number }
export interface DPartition extends Drafted {
  what: 'partition'; name: string; named: boolean; device?: DDevice; kind: Partition['kind']; osId?: string; osVersion?: string; osLabel?: string
  cores?: number; virtualProcessors?: number; memoryGB?: number; mode?: Partition['mode']; purpose?: Partition['purpose']
  settled?: boolean // its own sentence has been read
  storage: DAttach[]; diskTB?: number; note?: string; off?: boolean; datastore?: string; via?: StorageAttach['via']
}
export type Tier = Workload['members'][number]['tier']
export interface DWorkload extends Drafted {
  what: 'workload'; name: string; productId?: string; candidates?: string[]; criticality?: Workload['criticality']
  members: { partition: DPartition; tier: Tier }[]; rpoTargetMin?: number; rtoTargetMin?: number
}
export interface DLink extends Drafted {
  what: 'link'; a: DDevice; b: DDevice; kind: Link['kind']; purpose: Link['purpose']; count?: number; speedGb?: number
  fabric?: 'A' | 'B'; distanceKm?: number; rttMs?: number; encrypted?: boolean
}
/** What a protection covers, in the client's terms. Turned into partitions once everything has been read. */
export interface Reach { os: Set<Family>; vms: boolean; partitions: DPartition[]; devices: DDevice[]; workloads: DWorkload[]; site?: DSite; said: boolean }
export interface DProtection extends Drafted {
  what: 'protection'; name: string; kind: ProtectionKind; productId?: string; reach: Reach
  app?: RegExp // the kind of database it copies, for the ones that copy a database
  from?: DDevice; to?: DDevice; toSite?: DSite; rpoMin?: number; everyMin?: number; retentionDays?: number
  offsiteEveryMin?: number; immutable?: boolean; offline?: boolean; automated?: boolean; lastTested?: string; testTookMin?: number
  standIn?: boolean // drawn because something runs the failover, until the text says what copies the data
  keeper?: string // who has the cartridges, when the text says
}
export interface DSoftware extends Drafted {
  what: 'software'; productId?: string; label?: string; version?: string
  on: { kind: 'environment' } | { kind: 'site'; at: DSite } | { kind: 'device'; at: DDevice } | { kind: 'partition'; at: DPartition }
}
export type DObject = DSite | DRack | DDevice | DPartition | DWorkload | DLink | DProtection | DSoftware

/** A link between buildings, as described. Its two ends are chosen once all machines are known. */
export interface Circuit { kind: Link['kind']; speedGb?: number; distanceKm?: number; rttMs?: number; count?: number; encrypted?: boolean; sites: DSite[]; cloud?: boolean; origin: string; line: number }
/** A volume on an array. Names tie volumes to servers better than anything else in a storage listing. */
export interface Volume { array: DDevice; name: string; tb?: number; group?: string; snapshots?: number; safeguarded?: number; receiving?: boolean; line: number }

/** Things the client ruled out, raised or was unsure about. They never become objects; they shape the questions. */
export interface Remark { topic: string; stance: 'no' | 'plan' | 'was' | 'maybe'; text: string; line: number; about?: DPartition[]; device?: DDevice }
