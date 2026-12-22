import type { Catalog } from '@/catalog/load'
import type { Environment } from '@/model/environment'
import { availability } from './availability'
import { Ctx, WEIGHT } from './context'
import { cyber } from './cyber'
import { recovery } from './recovery'
import { strengths } from './strengths'
import { support } from './support'
import { surroundings } from './surroundings'
import type { Draft, Raised, Severity } from './types'

/** Every rule, by name. The order here settles ties between findings of the same weight. */
const rules: Record<string, (c: Ctx) => Draft[]> = { ...recovery, ...cyber, ...availability, ...support, ...surroundings, strengths }

export const SEVERITIES: Severity[] = ['critical', 'high', 'medium', 'low', 'strength']
const SURE = { certain: 0, likely: 1, ask: 2 } as const

/** Rule id: the part of the finding id that does not depend on the client. */
export const ruleOf = (findingId: string) => findingId.split(':')[0]!

/** What the rules have to say, worst and widest first, before options are attached. */
export function raise(c: Ctx): Raised[] {
  const weight = new Map(c.env.workloads.map((w) => [w.id, WEIGHT[w.criticality]]))
  return Object.values(rules).flatMap((rule, order) => rule(c).map((d) => ({ d, order })))
    .map(({ d: { impact, ...d }, order }) => ({ order, f: { ...d, src: d.src ?? [], ruleId: ruleOf(d.id), closes: [], breadth: [...new Set(impact)].reduce((n, id) => n + (weight.get(id) ?? 0), 0) } satisfies Raised }))
    .sort((a, b) => SEVERITIES.indexOf(a.f.severity) - SEVERITIES.indexOf(b.f.severity) || b.f.breadth - a.f.breadth || a.order - b.order || SURE[a.f.confidence] - SURE[b.f.confidence])
    .map((x) => x.f)
}
export const contextFor = (env: Environment, catalog: Catalog, today: string) => new Ctx(env, catalog, today)
