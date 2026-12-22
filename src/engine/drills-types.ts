import type { Basis, Range } from './flows-types'

/**
 * Ids: a fabric is 'A' or 'B' everywhere, or 'siteId:A' at one site. A power feed is 'siteId' (one feed there),
 * 'siteId:A', or 'A' at every site. Everything else is the id of the object.
 */
export type Fault =
  | { kind: 'device' | 'site' | 'fabric' | 'power-feed' | 'partition' | 'link'; id: string }
  | { kind: 'ransomware'; dwellDays: number }
  | { kind: 'admin-error'; partitionId: string }

/** degraded: running with less protection. interrupted: a short stop that ends by itself. down: stopped until people act. */
export type Status = 'unaffected' | 'degraded' | 'interrupted' | 'down'

export interface RecoveryStep { title: string; minutes: Range; basis: Basis; detail?: string }
export interface Recovery {
  via: string
  protectionId?: string // absent when nothing on record is used: a repair or a restart
  targetDeviceId?: string // where the workload runs afterwards
  steps: RecoveryStep[] // add up to rtoMin when that is known
  rpoMin: Range | null
  rtoMin: Range | null
  unproven: boolean // never tested, or nobody recorded a test
  fits: boolean | 'unknown' // whether the target is large enough
  complete: boolean // false when some part of the workload has no way back
  gaps: string[] // what stands in the way
  needs: string[] // what has to be known before a figure can be given
  assumptions: string[]
  also: { partitionId: string; via: string; protectionId?: string; rtoMin: Range | null }[] // other parts, recovered alongside
}
export interface WorkloadResult {
  workloadId: string
  status: Status
  lostRedundancy: string[]
  cause: string // what happened
  dependsOn?: string // the standing weakness behind it, when it stops: "PRODI runs on PROD-S924"
  recovery?: Recovery
  meetsRpo?: boolean // absent when there is no target, or the figure is unknown
  meetsRto?: boolean
  stopped: string[] // partitions that are needed and not working
  usersCutOff?: 'remote' | 'all'
  ruledOut: { protectionId: string; name: string; why: string }[] // protections that do not help here
  repair?: string // set when the data survives and mending the fault would lose nothing
}
export interface TimelineEntry { atMin: number; title: string; detail: string; tone: 'bad' | 'warn' | 'good' | 'info' }
export interface DrillResult { workloads: WorkloadResult[]; timeline: TimelineEntry[]; headline: string }
