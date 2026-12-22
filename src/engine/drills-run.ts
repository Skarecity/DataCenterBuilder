import type { Catalog } from '@/catalog/load'
import type { Device, Environment, Partition, Workload } from '@/model/environment'
import { fitOn } from './drills-place'
import { caseOf, lostStandby, planFor, type Plan, type Planned } from './drills-plan'
import { total } from './drills-steps'
import type { DrillResult, Fault, Recovery, Status, WorkloadResult } from './drills-types'
import { headline, timeline } from './drills-words'
import { World, type Baseline, type Health } from './drills-world'
import { capital, list } from './flows-text'
import { LAN } from './graph'

/** Applies the faults, then works out for every workload what stops, what brings it back, and what is lost. */

type Tier = Workload['members'][number]['tier']
const TIERS: Tier[] = ['web', 'app', 'db', 'all']
const ROLE: Record<Tier, string> = { web: 'web servers', app: 'application servers', db: 'databases', all: 'servers' }
interface Member { part: Partition; tier: Tier; health: Health }
interface Effect { failed: Member[]; up: Member[]; lost: string[]; cut: { cut: 'remote' | 'all' | null; by: string }; split?: { from: Partition; to: Partition } }

/** Members that carry the work. Standby copies count only when there is nothing else. */
function active(w: World, load: Workload): Member[] {
  const all = load.members.map((m) => ({ part: w.part(m.partitionId), tier: m.tier })).filter((m): m is { part: Partition; tier: Tier } => !!m.part)
  const main = all.filter((m) => m.part.purpose !== 'ha' && m.part.purpose !== 'dr')
  return (main.length ? main : all).map((m) => ({ ...m, health: w.health(m.part) }))
}

function effect(w: World, load: Workload): Effect {
  const members = active(w, load), lost: string[] = [], failed: Member[] = [], up: Member[] = []
  for (const tier of TIERS) {
    const here = members.filter((m) => m.tier === tier), ok = here.filter((m) => m.health.ok), out = here.filter((m) => !m.health.ok)
    up.push(...ok)
    // Web and application servers are usually copies of each other. Two databases usually are not.
    if (out.length && ok.length && (tier === 'web' || tier === 'app')) lost.push(`${list(out.map((m) => m.part.name))} ${out.length === 1 ? 'is' : 'are'} out, leaving ${ok.length} of ${here.length} ${ROLE[tier]}`)
    else failed.push(...out)
  }
  for (const m of up) {
    lost.push(...m.health.lost, ...w.brokenProtections(m.part))
    for (const p of w.protections(m.part)) if (lostStandby(w, m.part, p)) lost.push(`${p.name} has no other working server for ${m.part.name}`)
  }
  const standby = load.members.map((x) => w.part(x.partitionId)).filter((p): p is Partition => !!p && !members.some((m) => m.part === p) && !w.health(p).ok)
  if (standby.length) lost.push(`The standby copy ${list(standby.map((p) => p.name))} is out`)

  // Tiers have to reach each other, and users have to reach the first of them.
  let split: Effect['split']
  const chain = TIERS.slice(0, 3).map((t) => up.filter((m) => m.tier === t)).filter((x) => x.length)
  for (let i = 1; i < chain.length && !split; i++) {
    const cut = (a: Member, b: Member) => { if (a.part.deviceId === b.part.deviceId) return false; const r = w.routes(a.part.deviceId, b.part.deviceId, LAN); return !!r.before.length && !r.after.length }
    if (chain[i - 1]!.every((a) => chain[i]!.every((b) => cut(a, b)))) split = { from: chain[i - 1]![0]!.part, to: chain[i]![0]!.part }
  }
  const front = chain[0] ?? up, seen = front.map((m) => w.users(m.part.deviceId))
  const worst = seen.length && seen.every((x) => x.cut) ? seen.find((x) => x.cut === 'remote') ?? seen[0]! : { cut: null, by: '' }
  for (const x of up.map((m) => w.users(m.part.deviceId))) lost.push(...x.lost)
  return { failed, up, lost: [...new Set(lost)].map(capital), cut: worst, ...(split ? { split } : {}) }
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
    if (m.health.why === 'storage') { const s = c.stores.find((x) => w.dead.get(x.id) === 'failed'); if (s) return `If ${s.name} can be repaired with its drives intact, nothing is lost. ${terms}` }
    if (m.health.why === 'path') return `The data is intact. Service returns when the path to ${list(failed.filter((x) => x.health.why === 'path').flatMap((x) => caseOf(w, x.health).stores.map((s) => s.name)))} is mended. ${terms}`
  }
  return undefined
}

/** A stopped network rather than a stopped server: nothing is lost, and nothing on record routes around it. */
const networkRepair = (by: string): Recovery => ({
  via: 'Repair of the network', steps: [{ title: 'Connections are tested again', minutes: { min: 5, max: 30 }, basis: 'typical' }], rpoMin: { min: 0, max: 0 }, rtoMin: null,
  unproven: false, fits: true, complete: true, gaps: [], needs: [`How soon ${by} could be repaired or replaced`], assumptions: [], also: [],
})

/** Puts the recoveries of the separate parts together. They run side by side, so the longest one sets the time. */
function combine(failed: Member[], planned: Planned[]): Recovery | undefined {
  const done = failed.map((m, i) => ({ m, plan: planned[i]!.plan })), have = done.filter((x): x is { m: Member; plan: Plan } => !!x.plan), none = done.filter((x) => !x.plan)
  if (!have.length) return undefined
  // Losing the only copy of the data cannot be made good by recovering a web server.
  if (none.some((x) => x.m.tier === 'db' || x.m.tier === 'all')) return undefined
  const time = (p: Plan) => (p.timeKnown ? total(p.steps) : null), weight = (p: Plan) => time(p)?.max ?? Infinity, isData = (m: Member) => Number(m.tier === 'db' || m.tier === 'all')
  const lead = [...have].sort((a, b) => (weight(b.plan) === weight(a.plan) ? isData(b.m) - isData(a.m) : weight(b.plan) - weight(a.plan)))[0]!.plan
  const all = have.map((x) => x.plan), gather = (f: (p: Plan) => string[]) => [...new Set(all.flatMap(f))]
  const rpos = all.map((p) => p.rpo), rtos = all.map(time)
  const widest = (r: ({ min: number; max: number } | null)[]) => (r.some((x) => !x) ? null : { min: Math.max(...r.map((x) => x!.min)), max: Math.max(...r.map((x) => x!.max)) })
  const steps = lead.steps, rto = widest(rtos)
  return {
    via: lead.via, ...(lead.protection ? { protectionId: lead.protection.id } : {}), ...(lead.target ? { targetDeviceId: lead.target.id } : {}), steps,
    rpoMin: widest(rpos), rtoMin: rto && total(steps),
    unproven: all.some((p) => p.protection && (p.protection.lastTested === undefined || p.protection.lastTested === 'never')),
    fits: all.some((p) => p.fits === false) ? false : all.some((p) => p.fits === 'unknown') ? 'unknown' : true, complete: !none.length,
    gaps: [...gather((p) => p.gaps), ...none.map((x) => `Nothing on record brings back ${x.m.part.name}. It would have to be built again, and that time is not included.`)],
    needs: gather((p) => p.needs), assumptions: gather((p) => p.assumptions),
    also: have.filter((x) => x.plan !== lead).map((x) => ({ partitionId: x.m.part.id, via: x.plan.via, ...(x.plan.protection ? { protectionId: x.plan.protection.id } : {}), rtoMin: time(x.plan) })),
  }
}

export function runDrill(env: Environment, catalog: Catalog, faults: Fault[], base?: Baseline): DrillResult {
  const w = new World(env, catalog, faults, base)
  const effects = env.workloads.map((load) => ({ load, e: effect(w, load) }))
  const plans = effects.map(({ load, e }) => e.failed.map((m) => planFor(w, m.health, load.rpoTargetMin, load.rtoTargetMin)))
  checkTogether(w, plans.flat().map((p) => p.plan).filter((p): p is Plan => !!p))

  const workloads = effects.map(({ load, e }, i): WorkloadResult => {
    const planned = plans[i]!, base = { workloadId: load.id, lostRedundancy: e.lost, stopped: e.failed.map((m) => m.part.id), ruledOut: [...new Map(planned.flatMap((p) => p.ruledOut).map((r) => [r.protectionId, r])).values()] }
    if (e.failed.length) {
      const recovery = combine(e.failed, planned), quick = planned.every((p) => p.plan?.quick && p.plan.fits !== false)
      const twin = e.up.some((m) => e.failed.some((f) => f.tier === m.tier)), still = `${list(e.up.map((m) => m.part.name))} ${e.up.length === 1 ? 'is' : 'are'} still running`
      const also = !e.up.length ? '' : twin ? ` ${still}. Whether the work can go on there alone is not recorded, so it is counted as stopped.` : ` ${still}, but cannot do the job alone.`
      const causes = [...new Set(e.failed.map((m) => m.health.cause))], cause = `${capital(causes.slice(0, 3).join('; '))}${causes.length > 3 ? `; and ${causes.length - 3} more parts are out` : ''}.${also}`
      const repair = quick ? undefined : repairNote(w, e.failed)
      return { ...base, status: quick ? 'interrupted' : 'down', cause, dependsOn: [...new Set(e.failed.map((m) => m.health.dependsOn))].slice(0, 3).join('; '), ...(recovery ? { recovery } : {}), ...(repair ? { repair } : {}), ...verdict(load, 'down', recovery) }
    }
    if (e.split || e.cut.cut === 'all') {
      const recovery = networkRepair(e.cut.by && e.cut.by !== 'a cable' ? e.cut.by : list(w.names) || 'the network')
      const ends = e.split && [e.split.from.deviceId, e.split.to.deviceId], between = ends && w.missing(w.routes(ends[0]!, ends[1]!, LAN).before, ends)
      const cause = e.split ? `${e.split.from.name} can no longer reach ${e.split.to.name}, because ${between} is out.` : `The servers are running, but nobody can reach them without ${e.cut.by}.`
      const dependsOn = e.split ? `${e.split.from.name} reaches ${e.split.to.name} only through ${between}` : `users reach ${list(e.up.map((m) => m.part.name))} only through ${e.cut.by}`
      return { ...base, status: 'down', cause, dependsOn, recovery, ...(e.cut.cut ? { usersCutOff: 'all' as const } : {}), repair: 'The data is intact. Service returns when the network is mended.', ...verdict(load, 'down', recovery) }
    }
    const remote = e.cut.cut === 'remote', status: Status = remote || e.lost.length ? 'degraded' : 'unaffected'
    const cause = remote ? `The servers are running, but users outside the building cannot get in without ${e.cut.by}. People on the local network can still work.` : status === 'degraded' ? 'It keeps running, with less protection than before.' : 'Nothing it depends on has failed.'
    return { ...base, status, cause, ...(remote ? { usersCutOff: 'remote' as const } : {}), ...verdict(load, status, undefined) }
  })
  return { workloads, timeline: timeline(w, workloads), headline: headline(w, workloads) }
}

function verdict(load: Workload, status: Status, r: Recovery | undefined): { meetsRpo?: boolean; meetsRto?: boolean } {
  const out: { meetsRpo?: boolean; meetsRto?: boolean } = {}, running = status === 'unaffected' || status === 'degraded'
  if (load.rpoTargetMin !== undefined) { if (running) out.meetsRpo = true; else if (!r) out.meetsRpo = false; else if (r.rpoMin) out.meetsRpo = r.rpoMin.max <= load.rpoTargetMin }
  if (load.rtoTargetMin !== undefined) {
    const least = r && total(r.steps).min
    if (running) out.meetsRto = true
    else if (!r || r.fits === false || !r.complete || least! > load.rtoTargetMin) out.meetsRto = false
    else if (r.rtoMin) out.meetsRto = r.rtoMin.max <= load.rtoTargetMin
  }
  return out
}
