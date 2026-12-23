import type { Catalog } from '@/catalog/load'
import type { Environment } from '@/model/environment'
import { runDrill } from './drills-run'
import type { DrillResult, Fault } from './drills-types'
import { baseline, type Baseline } from './drills-world'

export type { DrillResult, Fault, Recovery, RecoveryStep, Status, TimelineEntry, WorkloadResult } from './drills-types'
export { singlePointsOfFailure, weakPoint, weakPointsInSteps, type WeakPoint } from './resilience'

/** Breaks the given parts all at once and reports, for each workload, what happens and what brings it back. */
export const drill = (env: Environment, catalog: Catalog, faults: Fault[], base?: Baseline, brief = false): DrillResult => runDrill(env, catalog, faults, base, brief)
export { baseline, type Baseline }
