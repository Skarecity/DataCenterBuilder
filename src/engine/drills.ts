import type { Catalog } from '@/catalog/load'
import type { Environment } from '@/model/environment'
import { runDrill } from './drills-run'
import type { DrillResult, Fault } from './drills-types'

export type { DrillResult, Fault, Recovery, RecoveryStep, Status, TimelineEntry, WorkloadResult } from './drills-types'
export { singlePointsOfFailure, type WeakPoint } from './resilience'

/** Breaks the given parts all at once and reports, for each workload, what happens and what brings it back. */
export const drill = (env: Environment, catalog: Catalog, faults: Fault[]): DrillResult => runDrill(env, catalog, faults)
