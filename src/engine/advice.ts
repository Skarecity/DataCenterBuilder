import type { Catalog } from '@/catalog/load'
import type { Environment } from '@/model/environment'
import { contextFor, raise, raiseInSteps } from './findings'
import type { Finding, Raised } from './findings/types'
import { options, type Progress } from './options'

/**
 * What a client has to know, worst first. Each finding lists the options that would settle it.
 * `today` comes from the caller, so the same environment always gives the same answer.
 */
export function findings(env: Environment, catalog: Catalog, today: string): Finding[] {
  const offers = options(env, catalog, today)
  return issues(env, catalog, today).map((f) => ({ ...f, closes: offers.filter((o) => o.closes.includes(f.id)).map((o) => o.id) }))
}

/** The same list without the options, which take most of the time to work out. */
export const issues = (env: Environment, catalog: Catalog, today: string): Issue[] => raise(contextFor(env, catalog, today)).map(plain)
export function* issuesInSteps(env: Environment, catalog: Catalog, today: string): Generator<Progress, Issue[]> { return (yield* raiseInSteps(contextFor(env, catalog, today))).map(plain) }
export type Issue = Omit<Finding, 'closes'>
const plain = ({ breadth: _, guess: _g, closes: _c, by: _b, ...f }: Raised): Issue => f

export { capabilities, type Capability } from './capabilities'
export { clashes, type Clash } from './options/clash'
export { compare, type Comparison, type Footprint } from './compare'
export type { Area, Evidence, Finding, Severity } from './findings/types'
export { options, optionsInSteps, type Option, type Progress } from './options'
export type { Prerequisite } from './options/types'
