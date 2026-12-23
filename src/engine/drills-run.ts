import type { Catalog } from '@/catalog/load'
import type { Device, Environment, Partition, Workload } from '@/model/environment'
import { brokenProtections } from './drills-copies'
import { fitOn } from './drills-place'
import { caseOf, lostStandby, planFor, sharesWork, type Plan, type Planned } from './drills-plan'
import { total } from './drills-steps'
import type { DrillResult, Fault, Recovery, Status, WorkloadResult } from './drills-types'
import { headline, timeline } from './drills-words'
import { opening, World, type Baseline, type Health } from './drills-world'
import { list, minutes } from './flows-text'
import type { Range } from './flows-types'
import { LAN } from './graph'

/** Applies the faults, then works out for every workload what stops, what brings it back, and what is lost. */

type Tier = Workload['members'][number]['tier']
const TIERS: Tier[] = ['web', 'app', 'db', 'all']
const ROLE: Record<Tier, string> = { web: 'web servers', app: 'application servers', db: 'databases', all: 'servers' }
interface Member { part: Partition; tier: Tier; health: Health }
interface Effect { failed: Member[]; up: Member[]; lost: string[]; cut: { cut: 'remote' | 'all' | null; by: string; guessed: boolean }; split?: { from: Partition; to: Partition; guessed: boolean } }

/** Members that carry the work. Standby copies count only when there is nothing else. */
function active(w: World, load: Workload): Member[] {
  const all = load.members.map((m) => ({ part: w.part(m.partitionId), tier: m.tier })).filter((m): m is { part: Partition; tier: Tier } => !!m.part)
  const main = all.filter((m) => m.part.purpose !== 'ha' && m.part.purpose !== 'dr')
  return (main.length ? main : all).map((m) => ({ ...m, health: w.health(m.part) }))
}

function effect(w: World, load: Workload, brief: boolean): Effect {
  if (brief && load.members.every((m) => { const p = w.part(m.partitionId); return !p || w.untouched(p) })) return { failed: [], up: [], lost: [], cut: { cut: null, by: '', guessed: false } }
  const members = active(w, load), lost: string[] = [], failed: Member[] = [], up: Member[] = []
  for (const tier of TIERS) {
    const here = members.filter((m) => m.tier === tier), ok = here.filter((m) => m.health.ok), out = here.filter((m) => !m.health.ok)
    up.push(...ok)
    // Web and application servers are usually copies of each other. Two databases usually are not.
    if (out.length && ok.length && (tier === 'web' || tier === 'app')) lost.push(`${list(out.map((m) => m.part.name))} ${out.length === 1 ? 'is' : 'are'} out, leaving ${ok.length} of ${here.length} ${ROLE[tier]}`)
    else failed.push(...out)
  }
  if (!brief) for (const m of up) {
    lost.push(...m.health.lost, ...brokenProtections(w, m.part, load.name))
    for (const p of w.protections(m.part)) if (lostStandby(w, m.part, p)) lost.push(`${w.label(p)} has no other working server for ${m.part.name}`)
  }
  const standby = load.members.map((x) => w.part(x.partitionId)).filter((p): p is Partition => !!p && !members.some((m) => m.part === p) && !w.health(p).ok)
  if (standby.length) lost.push(`The standby copy ${list(standby.map((p) => p.name))} is out`)

  // Tiers have to reach each other, and users have to reach the first of them.
  let split: Effect['split']
  const chain = TIERS.slice(0, 3).map((t) => up.filter((m) => m.tier === t)).filter((x) => x.length)
  for (let i = 1; i < chain.length && !split; i++) {
    const cut = (a: Member, b: Member) => { if (a.part.deviceId === b.part.deviceId) return false; const r = w.routes(a.part.deviceId, b.part.deviceId, LAN); return !!r.before.length && !r.after.length }
    if (chain[i - 1]!.every((a) => chain[i]!.every((b) => cut(a, b)))) { const from = chain[i - 1]![0]!.part, to = chain[i]![0]!.part; split = { from, to, guessed: w.guessedLan(from.deviceId, to.deviceId) } }
  }
  const front = chain[0] ?? up, seen = front.map((m) => w.users(m.part.deviceId))
  const worst = seen.length && seen.every((x) => x.cut) ? seen.find((x) => x.cut === 'remote') ?? seen[0]! : { cut: null, by: '', guessed: false }
  for (const x of up.map((m) => w.users(m.part.deviceId))) lost.push(...x.lost)
  return { failed, up, lost: [...new Set(lost)].map((x) => opening(w.base, x)), cut: worst, ...(split ? { split } : {}) }
}

/** Several recoveries may land on one server. Each could fit alone and all of them not. */
function checkTogether(w: World, plans: Plan[]) {
  const by = new Map<Device, Plan[]>()
  for (const p of plans) if (p.target && p.target.id !== p.part.deviceId) by.set(p.target, [...(by.get(p.target) ?? []), p])
  for (const [d, group] of by) {
    const parts = [...new Set(group.map((p) => p.part))]
    if (parts.length < 2) continue
    const all = fitOn(w, d, parts)
    if (all.fits !== false) continue
    for (const p of group) if (p.fits !== false) { p.fits = false; p.gaps = [...p.gaps, ...all.gaps] }
  }
}

function repairNote(w: World, failed: Member[]): string | undefined {
  for (const m of failed) {
    const c = caseOf(w, m.health)
    if (c.corrupt || w.dead.get(m.part.deviceId) === 'site' || !c.host) continue
    const terms = 'How long that takes depends on spare parts and the maintenance contract, which are not recorded.'
    if (m.health.why === 'host' && c.stores.length && c.storesUp && !c.inside) return `${list(c.stores.map((s) => s.name))} still holds the data. If ${c.host.name} can be repaired, nothing is lost. ${terms}`
    if (m.health.why === 'storage') { const s = c.stores.map((x) => w.broken(x.id)).find((x) => x && w.dead.get(x.id) === 'failed'); if (s) return `If ${s.name} can be repaired${w.category(s.id) === 'storage-virtualizer' ? '' : ' with its drives intact'}, nothing is lost. ${terms}` }
    if (m.health.why === 'path') return `The data is intact. Service returns when the path to ${list(failed.filter((x) => x.health.why === 'path').flatMap((x) => caseOf(w, x.health).stores.map((s) => s.name)))} is mended. ${terms}`
  }
  return undefined
}

/** Partitions with the same trouble in one phrase: "the data of A, B and C is on FS1". */
function together(all: Health[]): [dependsOn: string, cause: string][] {
  const by = new Map<string, Health[]>()
  for (const h of all) { const key = h.tell!('*', false).join('|'); by.set(key, [...(by.get(key) ?? []), h]) }
  return [...by.values()].map((g) => { const names = [...new Set(g.map((h) => h.part.name))]; return g[0]!.tell!(list(names), names.length > 1) })
}

/** A stopped network rather than a stopped server: nothing is lost, and nothing on record routes around it. */
const networkRepair = (by: string): Recovery => ({
  via: 'Repair of the network', steps: [{ title: 'Connections are tested again', minutes: { min: 5, max: 30 }, basis: 'typical' }], rpoMin: { min: 0, max: 0 }, rtoMin: null,
  unproven: false, fits: true, complete: true, gaps: [], needs: [`How soon ${by} could be repaired or replaced`], assumptions: [], also: [],
})

const holdsData = (m: { tier: Tier }) => m.tier === 'db' || m.tier === 'all'

/** Systems of one Parallel Sysplex share the work, so those that still run carry it on. Returns what to say about the ones that are out. */
function carried(w: World, e: Effect, planned: Planned[]): { out: Set<Member>; lost: string[] } {
  const runs = [...e.up, ...e.failed.filter((_, i) => planned[i]!.plan?.quick && planned[i]!.plan!.fits !== false)]
  const plex = (m: Member) => w.protections(m.part).find(sharesWork)
  const out = e.failed.filter((m) => !runs.includes(m) && m.health.why !== 'data' && plex(m) && runs.some((x) => x.tier === m.tier && plex(x) === plex(m)))
  if (!out.length) return { out: new Set(), lost: [] }
  const left = runs.filter((x) => plex(x) && plex(x) === plex(out[0]!))
  return { out: new Set(out), lost: [`${list(out.map((m) => m.part.name))} ${out.length === 1 ? 'is' : 'are'} out, and ${list(left.map((m) => m.part.name))} ${left.length === 1 ? 'carries' : 'carry'} on with the work, because they share it in ${w.label(plex(out[0]!)!)}. This assumes that the application uses data sharing. One that is tied to a single system stops with it`] }
}

/** What the client measured counts for more than a typical range. */
function measured(w: World, plans: Plan[], target: number | undefined): Recovery['tested'] {
  const p = plans.map((x) => x.protection).find((x) => x?.testTookMin && x.lastTested !== 'never')
  return p && { protectionId: p.id, name: w.label(p), minutes: p.testTookMin!, ...(target === undefined ? {} : { missesTarget: p.testTookMin! > target }) }
}
const exact = (n: number) => minutes({ min: n, max: n })

/** Puts the recoveries of the separate parts together. They run side by side, so the longest one sets the time. */
function combine(w: World, load: Workload, failed: Member[], planned: Planned[]): Recovery | undefined {
  const done = failed.map((m, i) => ({ m, plan: planned[i]!.plan })), have = done.filter((x): x is { m: Member; plan: Plan } => !!x.plan), none = done.filter((x) => !x.plan)
  if (!have.length) return undefined
  // Losing the only copy of the data cannot be made good by recovering a web server.
  if (none.some((x) => holdsData(x.m))) return undefined
  const time = (p: Plan) => (p.timeKnown ? total(p.steps) : null), weight = (p: Plan) => time(p)?.max ?? Infinity
  // The slowest part sets the time. When one of them cannot be timed there is no total, and the data matters most.
  const dated = have.every((x) => x.plan.timeKnown), late = (a: { plan: Plan }, b: { plan: Plan }) => (weight(b.plan) === weight(a.plan) ? 0 : weight(b.plan) - weight(a.plan)), first = (a: { m: Member }, b: { m: Member }) => Number(holdsData(b.m)) - Number(holdsData(a.m))
  const lead = [...have].sort((a, b) => (dated ? late(a, b) || first(a, b) : first(a, b) || late(a, b)))[0]!.plan
  const all = have.map((x) => x.plan), gather = (f: (p: Plan) => string[]) => [...new Set(all.flatMap(f))]
  const widest = (r: (Range | null)[]) => (r.some((x) => !x) ? null : { min: Math.max(0, ...r.map((x) => x!.min)), max: Math.max(0, ...r.map((x) => x!.max)) })
  // Work is lost where the data is. A web or application server from an older copy is worth a mention, not a loss.
  const stored = load.members.some(holdsData), data = have.filter((x) => !stored || holdsData(x.m)), older = have.filter((x) => !data.includes(x) && x.plan.rpo?.max !== 0)
  const aside = older.length ? [`${older.length === 1 ? `${older[0]!.m.part.name} comes` : `${list(older.map((x) => x.m.part.name))} come`} back from a copy ${older.every((x) => x.plan.rpo) ? `up to ${exact(Math.max(...older.map((x) => x.plan.rpo!.max)))} old` : 'of unknown age'}. We assume that no business data is kept there, so that is not counted as work lost.`] : []
  const steps = lead.steps, rto = widest(all.map(time)), tested = measured(w, [...data.map((x) => x.plan), lead, ...all], load.rtoTargetMin)
  const at = (x: { plan: Plan }) => w.siteOf(x.plan.target?.id), split = data.map((d) => ({ d, x: have.find((y) => !data.includes(y) && at(y) && at(d) && at(y) !== at(d)) })).find((y) => y.x)
  const apart = split ? [`${split.d.m.part.name} would run at ${at(split.d)!.name} and ${split.x!.m.part.name} at ${at(split.x!)!.name}. Expect the application to be slow until both are in one place.`] : []
  const over = tested && rto && tested.minutes > rto.max, ownTest = tested ? `Your own last test of ${tested.name} took ${exact(tested.minutes)}` : ''
  const quicker = all.every((p) => p.quicker) ? lead.quicker : undefined
  return {
    via: lead.via, ...(lead.protection ? { protectionId: lead.protection.id } : {}), ...(lead.target ? { targetDeviceId: lead.target.id } : {}), steps,
    rpoMin: widest(data.map((x) => x.plan.rpo)), rtoMin: rto && total(steps), ...(rto && all.some((p) => p.atLeast) ? { atLeast: true as const } : {}),
    unproven: all.some((p) => p.protection && (p.protection.lastTested === undefined || p.protection.lastTested === 'never')),
    fits: all.some((p) => p.fits === false) ? false : all.some((p) => p.fits === 'unknown') ? 'unknown' : true, complete: !none.length,
    gaps: [...(tested?.missesTarget ? [`${ownTest}, and your target is ${exact(load.rtoTargetMin!)}.`] : over ? [`${ownTest}. That is longer than the typical range shown here, so plan with your own figure.`] : []), ...gather((p) => p.gaps), ...apart, ...none.map((x) => `Nothing on record brings back ${x.m.part.name}. It would have to be built again, and that time is not included.`)],
    needs: gather((p) => p.needs), assumptions: [...gather((p) => p.assumptions), ...aside, ...(tested && !tested.missesTarget && !over ? [`The times shown are typical ranges. ${ownTest}.`] : [])],
    ...(tested ? { tested } : {}), ...(quicker ? { quicker } : {}),
    also: have.filter((x) => x.plan !== lead).map((x) => ({ partitionId: x.m.part.id, via: x.plan.via, ...(x.plan.protection ? { protectionId: x.plan.protection.id } : {}), rtoMin: time(x.plan) })),
  }
}

/** `brief` leaves out what only got weaker, for callers that ask what stops and how it comes back. "degraded" may then read "unaffected". */
export function runDrill(env: Environment, catalog: Catalog, faults: Fault[], base?: Baseline, brief = false): DrillResult {
  const w = new World(env, catalog, faults, base)
  const first = env.workloads.map((load) => { const e = effect(w, load, brief); return { load, e, plans: e.failed.map((m) => planFor(w, m.health, load.rpoTargetMin, load.rtoTargetMin)) } })
  const effects = first.map(({ load, e, plans }) => { const c = carried(w, e, plans); return { load, plans: plans.filter((_, i) => !c.out.has(e.failed[i]!)), e: { ...e, failed: e.failed.filter((m) => !c.out.has(m)), lost: [...c.lost, ...e.lost] } } })
  checkTogether(w, effects.flatMap((x) => x.plans).map((p) => p.plan).filter((p): p is Plan => !!p))
  const check = ' This follows from cabling that was assumed, so check the cabling first.', flag = (yes?: boolean) => (yes ? { cablingAssumed: true as const } : {})

  const workloads = effects.map(({ load, e, plans: planned }): WorkloadResult => {
    const base = { workloadId: load.id, lostRedundancy: e.lost, stopped: e.failed.map((m) => m.part.id), ruledOut: [...new Map(planned.flatMap((p) => p.ruledOut).map((r) => [r.protectionId, r])).values()] }
    if (e.failed.length) {
      const recovery = combine(w, load, e.failed, planned), quick = planned.every((p) => p.plan?.quick && p.plan.fits !== false), guessed = e.failed.every((m) => m.health.guessed)
      const twin = e.up.some((m) => e.failed.some((f) => f.tier === m.tier)), same = twin && e.failed.every((f) => f.health.why === 'data') && e.up.every((m) => w.protections(m.part).some((p) => sharesWork(p) && w.protections(e.failed[0]!.part).includes(p))), still = `${list(e.up.map((m) => m.part.name))} ${e.up.length === 1 ? 'is' : 'are'} still running`
      const also = !e.up.length ? '' : same ? ` ${list(e.up.map((m) => m.part.name))} ${e.up.length === 1 ? 'works' : 'work'} with the same data, so the damage is there too.` : twin ? ` ${still}. Whether the work can go on there alone is not recorded, so it is counted as stopped.` : ` ${still}, but cannot do the job alone.`
      const told = together(e.failed.map((m) => m.health)), causes = [...new Set(told.map((x) => x[1]))], cause = `${opening(w.base, causes.slice(0, 3).join('; '))}${causes.length > 3 ? `; and ${causes.length - 3} more parts are out` : ''}.${also}${guessed ? check : ''}`
      const repair = quick ? undefined : repairNote(w, e.failed)
      return { ...base, status: quick ? 'interrupted' : 'down', cause, dependsOn: opening(w.base, [...new Set(told.map((x) => x[0]))].slice(0, 3).join('; ')), ...flag(guessed), ...(recovery ? { recovery } : {}), ...(repair ? { repair } : {}), ...verdict(load, 'down', recovery) }
    }
    if (e.split || e.cut.cut === 'all') {
      const recovery = networkRepair(e.cut.by && e.cut.by !== 'a cable' ? e.cut.by : list(w.names) || 'the network'), guessed = e.split ? e.split.guessed : e.cut.guessed
      const ends = e.split && [e.split.from.deviceId, e.split.to.deviceId], between = ends && w.missing(w.routes(ends[0]!, ends[1]!, LAN).before, ends)
      const cause = e.split ? `${e.split.from.name} can no longer reach ${e.split.to.name}, because ${between} is out.` : `The servers are running, but nobody can reach them without ${e.cut.by}.`
      const dependsOn = e.split ? `${e.split.from.name} reaches ${e.split.to.name} only through ${between}` : `Users reach ${list(e.up.map((m) => m.part.name))} only through ${e.cut.by}`
      return { ...base, status: 'down', cause: `${cause}${guessed ? check : ''}`, dependsOn, ...flag(guessed), recovery, ...(e.cut.cut ? { usersCutOff: 'all' as const } : {}), repair: 'The data is intact. Service returns when the network is mended.', ...verdict(load, 'down', recovery) }
    }
    const remote = e.cut.cut === 'remote', unsure = e.up.map((m) => m.health.unsure).find((x) => x), status: Status = remote || unsure || e.lost.length ? 'degraded' : 'unaffected'
    if (unsure) return { ...base, status, cause: `It may stop: ${unsure}. If that is so, the data of ${list(e.up.filter((m) => m.health.unsure).map((m) => m.part.name))} is out of reach until the array is repaired or the data restored.`, mayStop: unsure, ...(remote ? { usersCutOff: 'remote' as const } : {}) }
    const cause = remote ? `The servers are running, but users outside the building cannot get in without ${e.cut.by}. People on the local network can still work.${e.cut.guessed ? check : ''}` : status === 'degraded' ? 'It keeps running, with less protection than before.' : 'Nothing it depends on has failed.'
    return { ...base, status, cause, ...(remote ? { usersCutOff: 'remote' as const, ...flag(e.cut.guessed) } : {}), ...verdict(load, status, undefined) }
  })
  // The story is written when somebody reads it. The findings run hundreds of drills and look only at the outcomes.
  let told: DrillResult['timeline'] | undefined, title: string | undefined
  return { workloads, get timeline() { return (told ??= timeline(w, workloads)) }, get headline() { return (title ??= headline(w, workloads)) } }
}

function verdict(load: Workload, status: Status, r: Recovery | undefined): { meetsRpo?: boolean; meetsRto?: boolean } {
  const out: { meetsRpo?: boolean; meetsRto?: boolean } = {}, running = status === 'unaffected' || status === 'degraded'
  if (load.rpoTargetMin !== undefined) { if (running) out.meetsRpo = true; else if (!r) out.meetsRpo = false; else if (r.rpoMin) out.meetsRpo = r.rpoMin.max <= load.rpoTargetMin }
  if (load.rtoTargetMin !== undefined) {
    const target = load.rtoTargetMin, least = r && total(r.steps).min
    // A test that was quick enough settles it, as long as it covered everything that sets the time.
    const shown = r?.tested && !r.tested.missesTarget && r.protectionId === r.tested.protectionId && r.also.every((a) => a.protectionId === r.protectionId || (a.rtoMin && a.rtoMin.max <= target))
    if (running) out.meetsRto = true
    else if (!r || r.fits === false || !r.complete || least! > target || r.tested?.missesTarget) out.meetsRto = false
    else if (r.rtoMin && (shown || r.rtoMin.max > target || !r.atLeast)) out.meetsRto = !!shown || r.rtoMin.max <= target
  }
  return out
}
