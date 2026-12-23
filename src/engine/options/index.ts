import type { Catalog } from '@/catalog/load'
import type { Environment, Workload } from '@/model/environment'
import type { Fault } from '../drills'
import { capabilities } from '../capabilities'
import { DWELL_DAYS, weightOf, type Ctx } from '../findings/context'
import { contextFor, raiseInSteps, SEVERITIES } from '../findings'
import { day, list, minutes, span } from '../findings/text'
import type { Finding, Raised } from '../findings/types'
import { Build, isApplied } from './build'
import { activate } from './activate'
import { availability } from './availability'
import { copies } from './copies'
import { operations } from './operations'
import { recovery } from './recovery'
import { safety } from './safety'
import { storage } from './storage'
import { support } from './support'
import { surroundings } from './surroundings'
import type { Option, Proposal } from './types'
import { byId } from '../by-id'

const areas: ((c: Ctx, found: Raised[]) => Proposal[])[] = [activate, recovery, copies, safety, storage, availability, support, surroundings, operations]

const EFFORT = ['days', 'weeks', 'months']

function run(p: Proposal, env: Environment, catalog: Catalog, today: string): Environment {
  if (isApplied(env, p.id)) return env
  const b = new Build(env, catalog, today, { id: p.id, title: p.title })
  p.build(b)
  return b.env
}

/**
 * The finding that keeps `f` open, if there is one: the same one, or a new one of the same rule about the same equipment.
 * A date that moved into the future is progress, so for support dates only something as urgent as before counts.
 */
export function survivor<T extends Finding>(f: Finding, after: T[], before: Set<string>): T | undefined {
  const same = after.find((x) => x.id === f.id)
  if (same) return same
  const about = new Set(f.evidence.map((e) => e.id)), rank = (x: Finding) => SEVERITIES.indexOf(x.severity)
  return after.find((x) => x.ruleId === f.ruleId && !before.has(x.id) && x.evidence.some((e) => about.has(e.id)) && !(f.ruleId.endsWith('-support') && rank(x) > rank(f)))
}

/** The faults people judge a design by. */
export function hardFaults(c: Ctx): { label: string; fault: Fault; name: string }[] {
  const main = [...c.env.workloads].sort((a, b) => weightOf(b) - weightOf(a))[0]
  const parts = (main?.members ?? []).map((m) => ({ tier: m.tier, p: c.partitions.get(m.partitionId) })).filter((x) => x.p), data = (parts.find((x) => x.tier === 'db') ?? parts.find((x) => x.tier === 'all') ?? parts[0])?.p ?? c.important[0]
  const site = (data && c.siteOf(data)) ?? c.homeSites[0] ?? c.env.sites.find((s) => s.role === 'production') ?? c.env.sites[0]
  // The array that carries the most weight, not the one with the most disks.
  const load = (id: string) => c.workloadsOf(c.usersOf(id)).reduce((n, w) => n + weightOf(w), 0)
  const array = (data && c.storageOf(data)[0]) ?? c.env.devices.filter((d) => c.isStorage(d) && d.siteId === site?.id).sort((a, b) => load(b.id) - load(a.id))[0], host = data && c.hostOf(data)
  return [
    ...(site ? [{ label: `${site.name} is lost`, fault: { kind: 'site', id: site.id } as Fault, name: site.name }] : []),
    { label: `Ransomware, after ${DWELL_DAYS} days unnoticed`, fault: { kind: 'ransomware', dwellDays: DWELL_DAYS } as Fault, name: 'ransomware' },
    ...(array ? [{ label: `Storage array ${array.name} is lost`, fault: { kind: 'device', id: array.id } as Fault, name: array.name }] : []),
    ...(host ? [{ label: `${host.name} is lost${main ? `, the server behind ${main.name}` : ''}`, fault: { kind: 'device', id: host.id } as Fault, name: host.name }] : []),
  ]
}

type Outcome = ReturnType<Ctx['drill']>['workloads'][number]
const RUNS = new Set(['unaffected', 'degraded'])
/** Lower is better. Running beats a short stop, which beats a recovery, which beats having no way back. */
export function pain(o: Outcome | undefined): number {
  if (!o || RUNS.has(o.status)) return o?.status === 'degraded' ? 1 : 0
  if (o.status === 'interrupted') return 10
  const r = o.recovery
  if (!r) return 1e9
  return 1e3 + (r.rpoMin?.max ?? 1e5) + (r.rtoMin?.max ?? 1e6) + (r.fits === false ? 1e6 : 0) + (r.complete ? 0 : 1e7)
}
function say(o: Outcome | undefined, w: Workload): string {
  if (!o || RUNS.has(o.status)) return `${w.name} keeps running`
  const r = o.recovery
  if (o.status === 'interrupted') return `${w.name} is back by itself ${!r?.rtoMin ? 'in minutes' : r.rtoMin.min < 1 ? `within ${minutes(r.rtoMin.max)}` : `in about ${span(r.rtoMin)}`}`
  if (!r) return 'there is no recorded way back'
  // A copy without a machine is worth something, and a client should hear exactly what.
  const age = r.rpoMin?.max ? `a copy that is up to ${minutes(r.rpoMin.max)} old` : r.rpoMin ? 'an up-to-date copy' : 'a copy of unknown age'
  if (r.protectionId && r.complete && (r.fits === false || !r.rtoMin)) return `${w.name} can be rebuilt from ${age}, ${r.fits === false ? 'once there is a machine with room for it' : 'in a time nobody has measured'}`
  const lost = r.rpoMin?.max ? `up to ${minutes(r.rpoMin.max)} of work lost` : r.rpoMin ? 'nothing lost' : 'an unknown amount of work lost'
  return r.rtoMin && r.complete && r.fits !== false ? `${w.name} is back in about ${span(r.rtoMin)}, with ${lost}` : `we cannot say when ${w.name} would be back`
}
/** What the drills show, in one line for each fault that ends better. */
function measured(before: Ctx, after: Ctx): string[] {
  return hardFaults(before).flatMap(({ fault, name }) => {
    if (fault.kind === 'device' && !after.devices.has(fault.id)) return []
    const a = before.drill(fault), b = after.drill(fault), of = (r: typeof a, w: Workload) => r.workloads.find((x) => x.workloadId === w.id)
    const better = [...before.env.workloads].sort((x, y) => weightOf(y) - weightOf(x)).find((w) => { const [x, y] = [pain(of(a, w)), pain(of(b, w))]; return x >= 10 && y < x * 0.7 })
    if (!better) return []
    const then = say(of(b, better), better), now = say(of(a, better), better)
    if (then === now) return [] // better, but not in a way these words can show
    return [`${name === 'ransomware' ? 'After a ransomware attack' : `If ${name} is lost`}, ${then}. Today ${now.replace(better.name, 'it')}.`]
  }).slice(0, 2)
}

/** What the drills do not show, when a client could expect them to: a locked copy adds little to the attack drill if an offline one survives already. */
function unmoved(before: Ctx, after: Ctx, closes: string[]): string[] {
  if (!closes.some((id) => id.startsWith('no-locked-copy'))) return []
  const fault: Fault = { kind: 'ransomware', dwellDays: DWELL_DAYS }, had = before.drill(fault).workloads, sum = (l: Outcome[]) => l.reduce((n, w) => n + pain(w), 0)
  const via = [...new Set(had.flatMap((w) => (w.recovery?.protectionId ? [w.recovery.via, ...w.recovery.also.filter((x) => x.protectionId).map((x) => x.via)] : [])))]
  return via.length && sum(after.drill(fault).workloads) >= sum(had) ? [`${list(via)} would already survive an attack. This adds a second way back on that day, not a faster one or a newer copy.`] : []
}

/** A test proves the way it was done with. When a proposal changes that way, the proof is gone until somebody tests again. */
function unproven(env: Environment, next: Environment): string[] {
  const lost = env.protections.filter((p) => p.lastTested && p.lastTested !== 'never' && !byId(next.protections, p.id)?.lastTested && next.protections.some((x) => x.id === p.id))
  return lost.length ? [`${list(lost.map((p) => p.name))} ${lost.length === 1 ? 'was' : 'were'} tested, and what replaces ${lost.length === 1 ? 'it' : 'them'} has not been. Test the move again before you rely on it.`] : []
}
/** Making a pair often takes a second machine of a model that has left the price list. The client should hear that from us first. */
function offMarket(env: Environment, next: Environment, catalog: Catalog): string[] {
  const had = new Map(env.devices.map((d) => [d.id, d.productId]))
  const gone = [...new Set(next.devices.filter((d) => d.productId && had.get(d.id) !== d.productId).map((d) => d.productId!))].map((id) => catalog.product(id)).filter((p) => p?.status === 'withdrawn')
  return gone.map((p) => `${p!.name} is no longer sold new${p!.lifecycle?.withdrawn ? `, since ${day(p!.lifecycle.withdrawn)}` : ''}. Ask first whether one can still be had. If not, the pair has to be built from a newer model.`)
}

/** A new line between two buildings costs every month and takes long to arrive, so a proposal that needs one says so. */
function newLine(p: Proposal, env: Environment, next: Environment): string[] {
  const site = new Map(next.devices.map((d) => [d.id, d.siteId])), old = new Set(env.links.map((l) => l.id)), name = (id?: string) => byId(next.sites, id)?.name ?? 'the other site'
  const added = next.links.find((l) => !old.has(l.id) && l.kind !== 'internet' && site.get(l.a) !== site.get(l.b))
  if (!added || /line (?:between|to|for)/i.test([p.title, ...p.tradeoffs].join(' '))) return []
  return [`It needs a network line between ${name(site.get(added.a))} and ${name(site.get(added.b))}. None is on record. If there really is none, it has to be ordered, which adds a monthly cost and can take months.`]
}

/**
 * What settles the most comes first: the most points at the highest level, then at the next one down, then what can be done
 * soonest. Something that only buys time comes after everything that would remove the same cause.
 */
function inOrder<T extends { p: Proposal; closes: string[] }>(made: T[], open: Finding[]): T[] {
  const level = new Map(open.map((f) => [f.id, SEVERITIES.indexOf(f.severity)]))
  const worth = new Map(made.map((x) => [x, SEVERITIES.map((_, i) => x.closes.filter((id) => level.get(id) === i).length)]))
  const compare = (a: T, b: T) => { const [x, y] = [worth.get(a)!, worth.get(b)!], at = x.findIndex((n, i) => n !== y[i]); return at < 0 ? EFFORT.indexOf(a.p.effort) - EFFORT.indexOf(b.p.effort) : y[at]! - x[at]! }
  const out = made.filter((x) => !x.p.stopgap).sort(compare)
  for (const x of made.filter((y) => y.p.stopgap).sort(compare)) {
    const cure = out.findLastIndex((y) => !y.p.stopgap && y.closes.some((id) => x.closes.includes(id))), place = out.findIndex((y) => compare(x, y) < 0)
    out.splice(Math.max(cure + 1, place < 0 ? out.length : place), 0, x)
  }
  return out
}

const recent: { key: string; catalog: Catalog; made: Option[] }[] = []
/**
 * Everything worth proposing to this client. An option that would settle nothing is not offered.
 * Each one is tried out to see what it settles, which takes seconds for thousands of machines, and both the findings and
 * the proposals need the result. So the last few answers are kept, by what the environment says and not by which object it is.
 */
export function options(env: Environment, catalog: Catalog, today: string): Option[] {
  const steps = optionsInSteps(env, catalog, today)
  for (;;) { const s = steps.next(); if (s.done) return s.value }
}
/** The same work, one proposal at a time, so that a screen can stay alive and show how far it is. Afterwards `options` answers at once. */
export function* optionsInSteps(env: Environment, catalog: Catalog, today: string): Generator<Progress, Option[]> {
  const key = `${today} ${JSON.stringify(env)}`, had = recent.find((x) => x.key === key && x.catalog === catalog)
  if (had) return [...had.made]
  const made = yield* work(structuredClone(env), catalog, today) // a copy, so that a later edit of the original cannot reach the proposals
  recent.unshift({ key, catalog, made }); recent.length = Math.min(recent.length, 3)
  return [...made]
}
export interface Progress { done: number; /** Zero while the number is not known yet. */ of: number }
function* work(env: Environment, catalog: Catalog, today: string): Generator<Progress, Option[]> {
  const c = contextFor(env, catalog, today)
  const looked = raiseInSteps(c); let found: Raised[]
  for (;;) { const s = looked.next(); if (s.done) { found = s.value; break } yield { done: 0, of: 0 } }
  const open = found.filter((f) => f.severity !== 'strength'), known = new Set(found.map((f) => f.id)), have = capabilities(env, catalog)
  const seen = new Set<string>()
  const ideas = areas.flatMap((area) => area(c, open)).filter((p) => !seen.has(p.id) && seen.add(p.id))
  const asked = new Set(open.map((f) => f.by)) // a rule that found nothing before cannot say whether something is settled
  function* attempt(p: Proposal, at: Progress) {
    const next = run(p, env, catalog, today)
    if (next === env) return []
    const after = contextFor(next, catalog, today), again = raiseInSteps(after, asked); let left: Raised[]
    for (;;) { const s = again.next(); if (s.done) { left = s.value; break } yield at }
    const closes = open.filter((f) => !survivor(f, left, known)).map((f) => f.id)
    if (!closes.length) return []
    const gained = capabilities(next, catalog)
    return [{ p, closes, gains: [...measured(c, after), ...p.gains], tradeoffs: [...unmoved(c, after, closes), ...p.tradeoffs, ...unproven(env, next), ...newLine(p, env, next), ...offMarket(env, next, catalog)], adds: [...gained].filter(([id, x]) => x.have && !have.get(id)?.have).map(([id]) => id) }]
  }
  const made: { p: Proposal; closes: string[]; gains: string[]; tradeoffs: string[]; adds: Option['adds'] }[] = []
  for (const [i, p] of ideas.entries()) made.push(...(yield* attempt(p, { done: i, of: ideas.length })))
  const offered = new Set(made.map((x) => x.p.id)), guesses = new Set(open.filter((f) => f.guess).map((f) => f.id))
  const unchecked = (closes: string[]) => (closes.every((id) => guesses.has(id)) ? [{ text: 'The cabling has been checked on site. We assumed it, and this is only needed if we assumed right.', met: 'unknown' as const }] : [])
  return inOrder(made, open).map(({ p: { build: _, alternatives, stopgap: _s, ...p }, closes, gains, tradeoffs, adds }): Option => ({
    ...p, closes, gains, tradeoffs, adds, prerequisites: [...unchecked(closes), ...p.prerequisites],
    alternatives: [...new Set(alternatives.flatMap((a) => (typeof a === 'string' ? [a] : offered.has(a.id) ? [a.id] : a.otherwise ? [a.otherwise] : [])))].filter((x) => x !== p.id),
    apply: (e) => run({ ...p, alternatives, build: _ }, e, catalog, today),
  }))
}
export type { Option } from './types'
