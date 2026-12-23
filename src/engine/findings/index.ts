import type { Catalog } from '@/catalog/load'
import type { Environment } from '@/model/environment'
import { availability } from './availability'
import { Ctx, weightOf } from './context'
import { cyber } from './cyber'
import { recovery } from './recovery'
import { strengths } from './strengths'
import { support } from './support'
import { surroundings } from './surroundings'
import type { Draft, Raised, Severity } from './types'

/** Every rule, by name. */
const rules: Record<string, (c: Ctx) => Draft[]> = { ...recovery, ...cyber, ...availability, ...support, ...surroundings, strengths }

export const SEVERITIES: Severity[] = ['critical', 'high', 'medium', 'low', 'strength']
const SURE = { certain: 0, likely: 1, ask: 2 } as const

/**
 * What would happen, worst first. This is the order inside each level: first what the business might not come back from,
 * then what stops it for long, then what wears it down, then what only makes life harder.
 */
export const CONSEQUENCE = [
  'site-loss', 'targets-missed', 'test-too-slow', 'no-backup', 'no-locked-copy', 'backups-at-home', 'recovery-server', 'level-on-hardware', 'untested-recovery', 'hw-support', 'short-retention',
  'single-server', 'single-array', 'single-fabric', 'single-network', 'single-vios', 'headroom', 'mfa-unknown', 'no-restart', 'os-support', 'stale-test', 'test-unknown', 'first-test', 'manual-failover', 'recovery-order',
  'no-ups', 'single-feed', 'storage-full', 'sw-support', 'sync-distance', 'single-carrier', 'app-support', 'server-full', 'open-line', 'not-encrypted', 'rack-limits', 'no-generator', 'single-cord', 'clean-room',
  'detection-unknown', 'monitoring-unknown', 'no-targets', 'single-console', 'automation-unknown', 'on-extension', 'old-generation', 'no-shared-speed', 'speed-mismatch', 'beside-cluster', 'no-cabling', 'unrecognised',
  'second-site', 'tested-recovery', 'locked-copies', 'offline-copy', 'tapes-collected', 'restart', 'dual-fabric', 'dual-vios', 'in-support',
]
/** Rule id: the part of the finding id that does not depend on the client. */
export const ruleOf = (findingId: string) => findingId.split(':')[0]!

/** A claim about cabling that nobody described is a question. It is said to be one, and it never ranks above medium. */
function unsure(c: Ctx, d: Draft): Draft {
  if (!d.guessed?.length) return d
  const why = 'because nothing we were given describes it', noted = new Map(d.guessed.map((l) => [l.assumed[0]!.value, l]))
  const evidence = [...d.evidence, ...[...noted].map(([value, l]) => c.ev('link', l.id, `Assumed: ${value}`))]
  if (d.severity === 'strength') return { ...d, evidence, confidence: 'likely', consequence: `${d.consequence} We assumed ${d.guessed.length > 1 ? 'part of this' : 'this'} cabling, ${why}. Check that every machine really has both cables.` }
  return { ...d, evidence, confidence: 'ask', severity: d.severity === 'critical' || d.severity === 'high' ? 'medium' : d.severity, consequence: `${d.consequence} We assumed this cabling, ${why}.`, question: `${d.question ? `${d.question} ` : ''}Can someone check the cables themselves, and tell us what is plugged in where?` }
}

/** What the rules have to say, worst first, before options are attached. */
export function raise(c: Ctx): Raised[] {
  const steps = raiseInSteps(c)
  for (;;) { const s = steps.next(); if (s.done) return s.value }
}
/** The same, one rule at a time. `only` names the rules to ask, for callers that already know which ones matter. */
export function* raiseInSteps(c: Ctx, only?: Set<string>): Generator<{ done: number; of: number }, Raised[]> {
  const rank = (rule: string) => { const at = CONSEQUENCE.indexOf(rule); return at < 0 ? CONSEQUENCE.length : at }
  const weight = new Map(c.env.workloads.map((w) => [w.id, weightOf(w)]))
  const all = Object.entries(rules).filter(([by]) => !only || only.has(by)), drafts: { d: Draft; by: string; order: number }[] = []
  for (const [order, [by, rule]] of all.entries()) { yield { done: order, of: all.length }; drafts.push(...rule(c).map((d) => ({ d, by, order }))) }
  return drafts
    .map(({ d, by, order }) => ({ d: unsure(c, d), guess: !!d.guessed?.length, by, order })).map(({ d: { impact, guessed: _, ...d }, guess, by, order }) => ({ order, f: { ...d, guess, by, src: d.src ?? [], ruleId: ruleOf(d.id), closes: [], breadth: [...new Set(impact)].reduce((n, id) => n + (weight.get(id) ?? 0), 0) } satisfies Raised }))
    .sort((a, b) => SEVERITIES.indexOf(a.f.severity) - SEVERITIES.indexOf(b.f.severity) || rank(a.f.ruleId) - rank(b.f.ruleId) || b.f.breadth - a.f.breadth || a.order - b.order || SURE[a.f.confidence] - SURE[b.f.confidence])
    .map((x) => x.f)
}
export const contextFor = (env: Environment, catalog: Catalog, today: string) => new Ctx(env, catalog, today)
