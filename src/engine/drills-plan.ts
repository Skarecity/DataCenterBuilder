import type { Device, Partition, Protection } from '@/model/environment'
import { planCopy } from './drills-backup'
import { canHost, fitOn, hosts, reaches, type Fit } from './drills-place'
import { isBackup, isComputeHa, isSnapshot, isSynchronous, targetOf } from './drills-protection'
import { STEPS, total } from './drills-steps'
import type { RecoveryStep } from './drills-types'
import type { Health, World } from './drills-world'
import type { Range } from './flows-types'
import { isStorage } from './graph'

/** For one stopped partition: every protection it has, whether it helps with this fault, and the best that does. */

export interface Plan {
  part: Partition
  via: string
  protection?: Protection
  target?: Device
  steps: RecoveryStep[]
  rpo: Range | null
  timeKnown: boolean
  quick: boolean // happens without people
  placed: boolean // there is somewhere to run
  fits: Fit['fits']; gaps: string[]; needs: string[]; assumptions: string[]
}
export type Answer = { plan: Plan } | { no: string }
export interface Planned { plan?: Plan; ruledOut: { protectionId: string; name: string; why: string }[] }

/** The facts about one stopped partition that decide what can help. */
export interface Case { w: World; h: Health; part: Partition; host?: Device; hostUp: boolean; corrupt: boolean; stores: Device[]; storesUp: boolean; inside: boolean }

export function caseOf(w: World, h: Health): Case {
  const part = h.part, host = w.dev(part.deviceId)
  const stores = part.storage.filter((s) => s.deviceId !== part.deviceId).map((s) => w.dev(s.deviceId)).filter((d): d is Device => !!d)
  return {
    w, h, part, host, stores, hostUp: w.alive(part.deviceId), corrupt: w.dwellDays !== undefined || w.wrecked.has(part.id),
    storesUp: stores.every((d) => w.alive(d.id)), inside: part.storage.some((s) => s.deviceId === part.deviceId),
  }
}

const plan = (c: Case, p: Protection | undefined, x: Partial<Plan> & Pick<Plan, 'via' | 'steps' | 'rpo'>): Answer => ({
  plan: { part: c.part, ...(p ? { protection: p } : {}), timeKnown: true, quick: false, placed: true, fits: true, gaps: [], needs: [], assumptions: [], ...x },
})
const ZERO: Range = { min: 0, max: 0 }
const intactAndRestartable = (c: Case) => c.h.why === 'partition' || c.h.why === 'vios'

const copiedToo = (c: Case) => `It copies every change as it happens, so it copied the ${c.w.dwellDays !== undefined ? 'encryption' : 'mistake'} too.`

/** How much work a copy that runs behind can lose. */
function lag(p: Protection): { rpo: Range | null; needs: string[] } {
  if (isSynchronous(p)) return { rpo: { min: 0, max: p.rpoMin ?? 0 }, needs: [] }
  if (p.rpoMin !== undefined) return { rpo: { min: 0, max: p.rpoMin }, needs: [] }
  if (p.everyMin !== undefined) return { rpo: { min: 0, max: p.everyMin * 2 }, needs: [] } // a cycle has to finish before it counts
  return { rpo: null, needs: [`How far ${p.name} runs behind`] }
}

const siteChange = (c: Case, target: Device, automated: boolean) => (target.siteId === c.host?.siteId ? [] : [STEPS.redirect(c.w.site(target.siteId)?.name ?? target.name, automated)])

/** Volumes kept in step by the arrays, or by a server writing to two arrays. */
function mirrored(c: Case, p: Protection): Answer {
  const { w, part, host } = c, t = targetOf(w.env, p, part, w.catalog), copy = t.device
  if (intactAndRestartable(c)) return { no: 'The data is not the problem here. Restarting is quicker than moving to the copy.' }
  if (!copy) return { no: 'Where it keeps its copy is not recorded.' }
  if (!w.alive(copy.id)) return { no: `Its copy is on ${copy.name}, which ${w.fate(copy.id)}.` }
  const behind = lag(p), assumptions: string[] = []
  if (p.kind === 'active-active') assumptions.push('Assumes that a quorum witness, away from both arrays, is in place to decide which side carries on. None is recorded.')
  const everCabled = !!host && !!w.base.graph.path(host.id, copy.id, ['san', 'isl', 'lan', 'wan'])
  if (c.hostUp && !c.storesUp && host) {
    if (p.kind === 'active-active' && (reaches(w, host.id, copy.id) || !everCabled)) {
      if (!everCabled) assumptions.push(`Assumes that ${host.name} is cabled to ${copy.name} as well. No such path is recorded, and without one it would stop.`)
      return plan(c, p, { via: p.name, quick: true, target: host, steps: [STEPS.pause(copy.name)], rpo: ZERO, assumptions })
    }
    if (reaches(w, host.id, copy.id)) {
      return plan(c, p, { via: p.name, target: host, steps: [STEPS.decide(p.automated), STEPS.activate(copy.name, p.automated), STEPS.restart(part, host.name), STEPS.check()], ...behind, assumptions })
    }
  }
  const place = hosts(w, part, { siteId: copy.siteId }).find((x) => x.device.siteId === copy.siteId && reaches(w, x.device.id, copy.id))
  const where = w.site(copy.siteId)?.name ?? copy.name
  if (!place) {
    return plan(c, p, { via: p.name, placed: false, fits: false, timeKnown: false, steps: [STEPS.decide(p.automated), STEPS.activate(copy.name, p.automated)], rpo: behind.rpo, assumptions, gaps: [`The data is safe on ${copy.name}, but no working server at ${where} can run ${part.name}.`], needs: [...behind.needs, `How soon a server could be in place at ${where}`] })
  }
  const on = place.device
  return plan(c, p, { via: p.name, target: on, ...place.fit, ...behind, assumptions, steps: [STEPS.decide(p.automated), STEPS.activate(copy.name, p.automated), STEPS.restart(part, on.name), STEPS.check(), ...siteChange(c, on, p.automated)] })
}

/** A second, live database fed by the first. */
function replicated(c: Case, p: Protection): Answer {
  const { w, part } = c, t = targetOf(w.env, p, part, w.catalog)
  const to = t.device && isStorage(t.device, w.catalog) ? hosts(w, part, { siteId: t.device.siteId }).find((x) => x.device.siteId === t.device!.siteId)?.device : t.device
  if (!to) return { no: `No server is recorded at the other end${t.site ? `, at ${t.site.name}` : ''}.` }
  if (!w.alive(to.id)) return { no: `Its copy is on ${to.name}, which ${w.fate(to.id)}.` }
  const standby = w.env.partitions.find((x) => x.deviceId === to.id && x.id !== part.id && x.kind !== 'vios' && x.osId === part.osId && x.purpose !== 'production')
  if (standby && w.deadParts.has(standby.id)) return { no: `Its copy is on ${standby.name}, which has stopped.` }
  if (p.kind === 'db-active-active') return plan(c, p, { via: p.name, quick: true, target: to, steps: [STEPS.reconnect(to.name)], rpo: ZERO, ...fitOn(w, to, [part]), assumptions: ['Assumes that applications are set up to reconnect to the other database by themselves.'] })
  if (intactAndRestartable(c)) return { no: 'Restarting is quicker than switching to the copy, and loses nothing.' }
  const name = standby?.name ?? to.name
  return plan(c, p, {
    via: p.name, target: to, ...fitOn(w, to, [part]), ...lag(p),
    steps: [STEPS.decide(p.automated), STEPS.switchRole(name, p.automated), STEPS.check(), STEPS.redirect(to.siteId === c.host?.siteId ? to.name : w.site(to.siteId)?.name ?? to.name, p.automated)],
    assumptions: p.kind === 'logical-replication' ? ['Anything left out of the replication, such as objects that are not journaled, is missing on the copy.'] : [],
  })
}

/** The server a cluster is set up to use, when one is recorded. */
const namedStandby = (w: World, part: Partition, p: Protection) => p.toDeviceId ?? (p.kind === 'cluster-ha'
  ? w.env.partitions.find((x) => x.id !== part.id && x.osId === part.osId && (x.purpose === 'ha' || x.purpose === 'dr') && x.deviceId !== part.deviceId)?.deviceId : undefined)

/** Servers that software could restart this partition on. */
function standbys(w: World, part: Partition, p: Protection) {
  const home = w.dev(part.deviceId)?.siteId, named = namedStandby(w, part, p)
  return hosts(w, part, { deviceId: named, siteId: home }).filter((x) => (named ? x.device.id === named : x.device.siteId === home || x.device.siteId === p.toSiteId))
}

/** True when restart software had another server to use before the fault and has none now. */
export function lostStandby(w: World, part: Partition, p: Protection): boolean {
  if (!isComputeHa(p) || !w.dead.size) return false
  const home = w.dev(part.deviceId)?.siteId, named = namedStandby(w, part, p)
  const any = (alive: (id: string) => boolean) => w.env.devices.some((d) => d.id !== part.deviceId && (named ? d.id === named : d.siteId === home || d.siteId === p.toSiteId) && canHost(w, d.id, w.arch(part.deviceId)) && alive(d.id))
  const key = `${p.id}|${part.deviceId}|${part.osId}`
  const before = w.base.standby.get(key) ?? w.base.standby.set(key, any(() => true)).get(key)!
  return before && !any((id) => w.alive(id))
}

/** Software that starts the same partition or application on another server. It needs the data to be reachable from there. */
function restarted(c: Case, p: Protection): Answer {
  const { w, part, host } = c
  if (c.corrupt) return { no: 'It would restart the same damaged data.' }
  if (c.inside) return { no: `The disks of ${part.name} are inside ${host?.name}, so no other server can reach them.` }
  let extra: RecoveryStep[] = [], via = p.name, rpo: Range | null = ZERO, needs: string[] = [], quick = true, stores = c.stores
  if (!c.storesUp) {
    const lostStore = c.stores.find((d) => !w.alive(d.id))!
    const r = w.protections(part).filter((x) => ['active-active', 'host-mirror', 'sync-mirror', 'async-mirror'].includes(x.kind)).map((x) => ({ x, to: targetOf(w.env, x, part, w.catalog).device })).find((y) => w.alive(y.to?.id))
    if (!r) return { no: `It needs the data on ${lostStore.name}, which ${w.fate(lostStore.id)}.` }
    const behind = lag(r.x)
    via = `${p.name} with ${r.x.name}`; rpo = behind.rpo; needs = behind.needs; stores = [r.to!]
    quick = r.x.kind === 'active-active' || r.x.kind === 'host-mirror'
    if (!quick) extra = [STEPS.decide(p.automated || r.x.automated), STEPS.activate(r.to!.name, p.automated || r.x.automated)]
  }
  const same = c.h.why === 'partition' && c.hostUp && p.kind === 'restart-ha' && host ? [{ device: host, fit: { fits: true as const, gaps: [] } }] : []
  const place = [...same, ...standbys(w, part, p), ...(c.storesUp ? [] : hosts(w, part, { siteId: stores[0]!.siteId }).filter((x) => x.device.siteId === stores[0]!.siteId))]
    .filter((x) => stores.every((s) => reaches(w, x.device.id, s.id))).sort((a, b) => Number(a.fit.fits === false) - Number(b.fit.fits === false))[0]
  if (!place) return { no: `No other working server on record can reach the data and take over ${part.name}.` }
  const on = place.device
  return plan(c, p, { via, quick, target: on, ...place.fit, rpo, needs, steps: [...extra, STEPS.notice(), ...(p.kind === 'cluster-ha' ? [STEPS.takeOver(on.name)] : [STEPS.restart(part, on.name)]), STEPS.appStart(), ...(quick ? [] : siteChange(c, on, p.automated))] })
}

function answer(c: Case, p: Protection): Answer {
  if (isComputeHa(p)) return restarted(c, p)
  if (isSnapshot(p) || isBackup(p)) return planCopy(c, p)
  if (c.corrupt) return { no: copiedToo(c) }
  return ['active-active', 'sync-mirror', 'async-mirror', 'host-mirror'].includes(p.kind) ? mirrored(c, p) : replicated(c, p)
}

/** When nothing on record helps but the data still exists, mending the fault is the way back. */
function mend(c: Case): Plan | undefined {
  const { w, h, part, host } = c
  if (c.corrupt) return undefined
  const make = (via: string, steps: RecoveryStep[], needs: string[]) => (plan(c, undefined, { via, steps, needs, rpo: ZERO, target: host, timeKnown: !needs.length }) as { plan: Plan }).plan
  if (h.why === 'partition') return make(`Restart of ${part.name}`, [STEPS.startAgain(part.name)], [])
  if (h.why === 'vios') { const v = w.env.partitions.filter((x) => x.kind === 'vios' && w.deadParts.has(x.id) && x.deviceId === part.deviceId).map((x) => x.name).join(' and '); return make(`Restart of ${v}`, [STEPS.startAgain(v)], []) }
  const powerOnly = [c.host, ...c.stores].every((d) => !d || w.alive(d.id) || w.dead.get(d.id) === 'power')
  if (h.why !== 'path' && powerOnly) return make('Return of power', [STEPS.startAgain(host?.name ?? part.name)], ['When power would be back'])
  if (h.why === 'path') return make('Repair of the storage network', [STEPS.startAgain(part.name)], ['How soon a replacement switch or cable could be in place'])
  if (h.why === 'host' && c.storesUp && c.stores.length && !c.inside && w.dead.get(part.deviceId) === 'failed') return make(`Repair or replacement of ${host!.name}`, [STEPS.startAgain(part.name)], [`How soon ${host!.name} could be repaired or replaced under your maintenance contract`])
  return undefined
}

/** Better first: somewhere to run, targets met, large enough, least work lost, soonest back. */
function compare(a: Plan, b: Plan, rpoTarget = Infinity, rtoTarget = Infinity): number {
  const guess = (p: Plan) => p.rpo?.max ?? (p.protection && isBackup(p.protection) ? 1e7 : 60) // a copy that runs behind is still minutes, not days
  const time = (p: Plan) => (p.timeKnown ? total(p.steps).max : 1e8)
  const key = (p: Plan) => [p.placed ? 0 : 1, guess(p) <= rpoTarget && time(p) <= rtoTarget ? 0 : 1, p.fits === false ? 1 : 0, guess(p), time(p)]
  const [x, y] = [key(a), key(b)]
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i]! - y[i]!
  return 0
}

export function planFor(w: World, h: Health, rpoTarget?: number, rtoTarget?: number): Planned {
  const c = caseOf(w, h), plans: Plan[] = [], ruledOut: Planned['ruledOut'] = []
  for (const p of w.protections(h.part)) {
    const a = answer(c, p)
    if ('no' in a) { ruledOut.push({ protectionId: p.id, name: p.name, why: a.no }); continue }
    const x = a.plan
    if (p.lastTested === undefined || p.lastTested === 'never') x.steps = [...x.steps, STEPS.firstTime(total(x.steps).max)]
    plans.push(x)
  }
  const best = plans.sort((a, b) => compare(a, b, rpoTarget, rtoTarget))[0] ?? mend(c)
  return { ...(best ? { plan: best } : {}), ruledOut }
}
