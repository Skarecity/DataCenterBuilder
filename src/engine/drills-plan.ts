import type { Device, Partition, Protection } from '@/model/environment'
import { planCopy } from './drills-backup'
import { copiesMachine, copyTrouble, standbyOn } from './drills-copies'
import { canHost, fitOn, hosts, reaches, type Fit } from './drills-place'
import { isBackup, isComputeHa, isSnapshot, isSynchronous, targetOf } from './drills-protection'
import { HYPERSWAP, STEPS, total } from './drills-steps'
import type { Recovery, RecoveryStep } from './drills-types'
import type { Health, World } from './drills-world'
import { list, minutes } from './flows-text'
import type { Range } from './flows-types'
import { crossing, isStorage, LAN, SAN, siteDistanceKm } from './graph'

/** For one stopped partition: every protection it has, whether it helps with this fault, and the best that does. */

export interface Plan {
  part: Partition
  via: string
  protection?: Protection
  target?: Device
  steps: RecoveryStep[]
  rpo: Range | null
  timeKnown: boolean
  atLeast?: boolean // something that takes time could not be counted
  quick: boolean // happens without people
  local?: boolean // the same disks, on another server: tried before any copy
  quicker?: Recovery['quicker']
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
    storesUp: stores.every((d) => w.storeUp(d.id)), inside: part.storage.some((s) => s.deviceId === part.deviceId),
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

/** z/OS can move to the mirror without a restart, but only when the client has switched HyperSwap on. */
function hyperSwap(c: Case, p: Protection, copy: Device): Recovery['quicker'] {
  if (p.kind !== 'sync-mirror' || !p.automated || !c.hostUp || c.storesUp || c.w.arch(c.part.deviceId) !== 'z' || c.part.osId !== 'ibm-zos') return undefined
  return { via: 'HyperSwap', rtoMin: HYPERSWAP, rpoMin: ZERO, when: `HyperSwap is switched on, and ${c.host!.name} is cabled to ${copy.name}` }
}

/** The server could also stay where it is and use the far array, but only after work that nobody should take for granted. */
function stayPut(c: Case, copy: Device): string[] {
  const { w, host } = c, line = host && w.env.links.map((l) => ({ l, sites: [l.a, l.b].map((x) => w.dev(x)?.siteId) })).find((x) => x.l.purpose === 'replication' && x.sites.includes(host.siteId) && x.sites.includes(copy.siteId))
  if (!c.hostUp || !host || host.siteId === copy.siteId || !line) return []
  const km = crossing(w.env, line.l)?.km ?? siteDistanceKm(w.site(host.siteId), w.site(copy.siteId)), ms = km && (2 * km * w.catalog.limit('fibre-latency-us-per-km-oneway', 4.9)) / 1000
  return [`${host.name} could also carry on and use ${copy.name} from afar. That takes zoning and host mapping between the sites, prepared beforehand${ms ? `, and adds about ${ms.toFixed(1)} ms to every read and write` : ', and makes every read and write slower'}. None of this is recorded, so it is not counted on.`]
}

/** Volumes kept in step by the arrays, or by a server writing to two arrays. */
function mirrored(c: Case, p: Protection): Answer {
  const { w, part, host } = c, t = targetOf(w.env, p, part, w.catalog), copy = t.device, whole = copiesMachine(w, p, part)
  if (intactAndRestartable(c)) return { no: 'The data is not the problem here. Restarting is quicker than moving to the copy.' }
  if (!copy) return { no: 'Where it keeps its copy is not recorded.' }
  if (w.broken(copy.id)) return { no: `Its copy is on ${copy.name}, which ${w.fate(copy.id)}.` }
  const behind = lag(p), assumptions: string[] = []
  if (p.kind === 'active-active') assumptions.push('Assumes that a quorum witness, away from both arrays, is in place to decide which side carries on. None is recorded.')
  const everCabled = !!host && !!w.base.graph.path(host.id, copy.id, ['san', 'isl', 'lan', 'wan'])
  if (c.hostUp && !c.storesUp && host) {
    if (p.kind === 'active-active' && (reaches(w, host.id, copy.id, true) || !everCabled)) {
      if (!everCabled) assumptions.push(`Assumes that ${host.name} is cabled to ${copy.name} as well. No such path is recorded, and without one it would stop.`)
      return plan(c, p, { via: w.label(p), quick: true, target: host, steps: [STEPS.pause(copy.name)], rpo: ZERO, assumptions })
    }
  }
  const swap = hyperSwap(c, p, copy), extra = swap ? { quicker: swap } : {}
  if (swap) assumptions.push(`This is the case without HyperSwap. With it, programs would pause for under 10 seconds and nothing would restart, provided that ${host!.name} is cabled to ${copy.name}. Your notes say that failover is automatic, but not whether HyperSwap is switched on. It is off unless somebody enabled it.`)
  if (c.hostUp && !c.storesUp && host && reaches(w, host.id, copy.id)) {
    return plan(c, p, { via: w.label(p), target: host, steps: [STEPS.decide(p.automated), STEPS.activate(copy.name, p.automated), STEPS.restart(part, host.name), STEPS.check()], ...behind, ...extra, assumptions })
  }
  if (!swap && !whole) assumptions.push(...stayPut(c, copy))
  const place = hosts(w, part, { siteId: copy.siteId }).find((x) => x.device.siteId === copy.siteId && reaches(w, x.device.id, copy.id))
  const where = w.site(copy.siteId)?.name ?? copy.name
  if (!place) {
    return plan(c, p, { via: w.label(p), placed: false, fits: false, timeKnown: false, steps: [STEPS.decide(p.automated), STEPS.activate(copy.name, p.automated)], rpo: behind.rpo, ...extra, assumptions, gaps: [`The data is safe on ${copy.name}, but no working server at ${where} can run ${part.name}.`], needs: [...behind.needs, `How soon a server could be in place at ${where}`] })
  }
  const on = place.device
  return plan(c, p, { via: w.label(p), target: on, ...place.fit, ...behind, ...extra, assumptions, steps: [STEPS.decide(p.automated), STEPS.activate(copy.name, p.automated), whole ? STEPS.replica(part, on.name) : STEPS.restart(part, on.name), STEPS.check(), ...siteChange(c, on, p.automated)] })
}

/** A second, live copy on another server: fed by the first database, or a replica of the whole machine. */
function replicated(c: Case, p: Protection): Answer {
  const { w, part } = c, t = targetOf(w.env, p, part, w.catalog), whole = copiesMachine(w, p, part)
  const to = t.device && isStorage(t.device, w.catalog) ? hosts(w, part, { siteId: t.device.siteId }).find((x) => x.device.siteId === t.device!.siteId)?.device : t.device
  if (!to) return { no: `No server is recorded at the other end${t.site ? `, at ${t.site.name}` : ''}.` }
  const trouble = copyTrouble(w, part, to, whole)
  if (trouble) return { no: trouble }
  if (p.kind === 'db-active-active') return plan(c, p, { via: w.label(p), quick: true, target: to, steps: [STEPS.reconnect(to.name)], rpo: ZERO, ...fitOn(w, to, [part]), assumptions: ['Assumes that applications are set up to reconnect to the other database by themselves.'] })
  const name = (whole ? undefined : standbyOn(w, part, to)?.name) ?? to.name, near = to.siteId === c.host?.siteId, behind = lag(p)
  // Cluster software in the same building decides by itself. Between buildings somebody nearly always confirms.
  if (p.automated && near && !whole) {
    const assumptions = behind.rpo?.max === 0 ? ['Loses nothing as long as the copy was in step at that moment. If it had fallen behind, the cluster software waits for a person.'] : []
    return plan(c, p, { via: w.label(p), quick: true, target: to, ...fitOn(w, to, [part]), ...behind, steps: [STEPS.notice(), STEPS.copyTakesOver(name), STEPS.reconnect(name)], assumptions })
  }
  if (intactAndRestartable(c)) return { no: 'Restarting is quicker than switching to the copy, and loses nothing.' }
  const place = near ? to.name : w.site(to.siteId)?.name ?? to.name
  return plan(c, p, {
    via: w.label(p), target: to, ...fitOn(w, to, [part]), ...behind,
    steps: [STEPS.decide(p.automated), whole ? STEPS.replica(part, to.name) : STEPS.switchRole(name, p.automated), STEPS.check(), STEPS.redirect(place, p.automated)],
    assumptions: p.kind === 'logical-replication' && !whole ? [part.osId === 'ibm-i' ? 'Anything left out of the replication, such as objects that are not journaled, is missing on the copy.' : 'Anything left out of the replication is missing on the copy.'] : [],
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

/** Systems that share the work: when one stops, the others are already running. */
export const sharesWork = (p: Protection) => p.kind === 'cluster-ha' && /sysplex/i.test(`${p.name} ${p.productId ?? ''}`)

/** True when restart software had another server to use before the fault and has none now. */
export function lostStandby(w: World, part: Partition, p: Protection): boolean {
  if (!isComputeHa(p) || sharesWork(p) || !w.dead.size) return false
  const home = w.dev(part.deviceId)?.siteId, named = namedStandby(w, part, p)
  const any = (alive: (id: string) => boolean) => w.base.servers.some((d) => d.id !== part.deviceId && (named ? d.id === named : d.siteId === home || d.siteId === p.toSiteId) && canHost(w, d.id, w.arch(part.deviceId)) && alive(d.id))
  const key = `${p.id}|${part.deviceId}|${part.osId}`
  const before = w.base.standby.get(key) ?? w.base.standby.set(key, any(() => true)).get(key)!
  return before && !any((id) => w.alive(id))
}

/** Software that starts the same partition or application on another server. It needs the data to be reachable from there. */
function restarted(c: Case, p: Protection): Answer {
  const { w, part, host } = c, named = namedStandby(c.w, c.part, p)
  if (c.corrupt) return { no: 'It would restart the same damaged data.' }
  if (sharesWork(p)) return { no: c.storesUp ? 'It lets other systems carry on with the work, but none of them is running.' : `All its systems use the same data on ${c.stores.find((d) => !w.storeUp(d.id))!.name}, which ${w.fate(c.stores.find((d) => !w.storeUp(d.id))!.id)}.` }
  if (c.inside) return { no: `The disks of ${part.name} are inside ${host?.name}, so no other server can reach them.` }
  let extra: RecoveryStep[] = [], via = w.label(p), rpo: Range | null = ZERO, needs: string[] = [], quick = p.automated || p.kind === 'cluster-ha', stores = c.stores
  if (!c.storesUp) {
    const lostStore = c.stores.find((d) => !w.storeUp(d.id))!
    const r = w.protections(part).filter((x) => ['active-active', 'host-mirror', 'sync-mirror', 'async-mirror'].includes(x.kind)).map((x) => ({ x, to: targetOf(w.env, x, part, w.catalog).device })).find((y) => w.storeUp(y.to?.id))
    if (!r) return { no: `It needs the data on ${lostStore.name}, which ${w.fate(lostStore.id)}.` }
    const behind = lag(r.x)
    via = `${w.label(p)} with ${w.label(r.x)}`; rpo = behind.rpo; needs = behind.needs; stores = [r.to!]
    const waits = r.x.kind !== 'active-active' && !(r.x.kind === 'host-mirror' && isSynchronous(r.x))
    quick &&= !waits
    if (waits) extra = [STEPS.decide(p.automated || r.x.automated), STEPS.activate(r.to!.name, p.automated || r.x.automated)]
  }
  if (!quick && !extra.length && c.h.why === 'partition') return { no: 'It has to be started by hand, and then starting the partition where it was is just as quick.' }
  if (!quick && !extra.length) extra = [STEPS.byHand()]
  const same = c.h.why === 'partition' && c.hostUp && p.kind === 'restart-ha' && host ? [{ device: host, fit: { fits: true as const, gaps: [] } }] : []
  const place = [...same, ...standbys(w, part, p)]
    .filter((x) => stores.every((s) => reaches(w, x.device.id, s.id))).sort((a, b) => Number(a.fit.fits === false) - Number(b.fit.fits === false))[0]
  if (!place) return { no: `${named ? `It is set up to use ${w.name(named)}, which ${w.alive(named) ? 'cannot reach the data now' : w.fate(named)}.` : `No other working server at ${w.siteOf(part.deviceId)?.name ?? 'this site'} can reach the data and take over ${part.name}.`}` }
  const on = place.device
  return plan(c, p, { via, quick, target: on, ...place.fit, rpo, needs, steps: [...extra, ...(quick || p.kind === 'cluster-ha' ? [STEPS.notice()] : []), ...(p.kind === 'cluster-ha' ? [STEPS.takeOver(on.name)] : [STEPS.restart(part, on.name)]), STEPS.appStart(), ...(quick ? [] : siteChange(c, on, p.automated))] })
}

function answer(c: Case, p: Protection): Answer {
  if (isComputeHa(p)) return restarted(c, p)
  if (isSnapshot(p) || isBackup(p)) return planCopy(c, p)
  if (c.corrupt) return { no: copiedToo(c) }
  const at = targetOf(c.w.env, p, c.part, c.w.catalog).device, onServer = !!at && !isStorage(at, c.w.catalog) && (p.kind === 'host-mirror' || copiesMachine(c.w, p, c.part))
  return ['active-active', 'sync-mirror', 'async-mirror', 'host-mirror'].includes(p.kind) && !onServer ? mirrored(c, p) : replicated(c, p)
}

/** The server died and its disks did not: the same partition can start on another server that reaches them, and loses nothing. */
function elsewhere(c: Case): Plan | undefined {
  const { w, part, host } = c
  if (c.corrupt || c.h.why !== 'host' || !host || !c.stores.length || !c.storesUp || c.inside || part.kind === 'bare-metal' || part.kind === 'cloud-instance') return undefined
  const on = hosts(w, part, { siteId: host.siteId }).filter((x) => w.arch(host.id) && c.stores.every((s) => reaches(w, x.device.id, s.id))).sort((a, b) => Number(a.fit.fits === false) - Number(b.fit.fits === false))[0]
  if (!on) return undefined
  const ha = w.protections(part).filter(isComputeHa), name = on.device.name
  const assumptions = [ha.length ? `${list(ha.map((p) => p.name))} does not cover this move, so it is counted as work by hand.` : 'High availability is not recorded, so this is counted as work by hand. If it is switched on, the restart needs nobody.']
  if (c.stores.some((s) => w.after.path(on.device.id, s.id, [...SAN, ...LAN])?.some((l) => l.assumed.length))) assumptions.push(`That ${name} reaches ${list(c.stores.map((s) => s.name))} follows from cabling that was assumed, so check it.`)
  const gaps = on.fit.fits === 'unknown' ? [`Whether ${name} has room for ${part.name} is not recorded.`] : on.fit.gaps
  const made = plan(c, undefined, { via: `Start on ${name}`, local: true, target: on.device, fits: on.fit.fits, gaps, rpo: ZERO, assumptions, steps: [STEPS.byHand(), STEPS.attach(part, name), STEPS.restart(part, name), STEPS.appStart(), ...siteChange(c, on.device, false)] })
  return (made as { plan: Plan }).plan
}

/** When nothing on record helps but the data still exists, mending the fault is the way back. */
function mend(c: Case): Plan | undefined {
  const { w, h, part, host } = c
  if (c.corrupt) return undefined
  const make = (via: string, steps: RecoveryStep[], needs: string[]) => (plan(c, undefined, { via, steps, needs, rpo: ZERO, target: host, timeKnown: !needs.length }) as { plan: Plan }).plan
  if (h.why === 'partition') return make(`Restart of ${part.name}`, [STEPS.startAgain(part.name)], [])
  if (h.why === 'vios') { const v = w.env.partitions.filter((x) => x.kind === 'vios' && w.deadParts.has(x.id) && x.deviceId === part.deviceId).map((x) => x.name).join(' and '); return make(`Restart of ${v}`, [STEPS.startAgain(v)], []) }
  const powerOnly = [c.host, ...c.stores].map((d) => d && w.broken(d.id)).every((d) => !d || w.dead.get(d.id) === 'power')
  if (h.why !== 'path' && powerOnly) return make('Return of power', [STEPS.startAgain(host?.name ?? part.name)], ['When power would be back'])
  if (h.why === 'path') return make('Repair of the storage network', [STEPS.startAgain(part.name)], ['How soon a replacement switch or cable could be in place'])
  if (h.why === 'host' && c.storesUp && c.stores.length && !c.inside && w.dead.get(part.deviceId) === 'failed') return make(`Repair or replacement of ${host!.name}`, [STEPS.startAgain(part.name)], [`How soon ${host!.name} could be repaired or replaced under your maintenance contract`])
  return undefined
}

/** Better first: somewhere to run, by itself or on the same disks before any copy, targets met, large enough, least work lost, soonest back. */
function compare(a: Plan, b: Plan, rpoTarget = Infinity, rtoTarget = Infinity): number {
  const guess = (p: Plan) => p.rpo?.max ?? (p.protection && isBackup(p.protection) ? 1e7 : 60) // a copy that runs behind is still minutes, not days
  const time = (p: Plan) => (p.timeKnown ? total(p.steps).max : 1e8)
  const rank = (p: Plan) => (p.fits === false ? 2 : p.quick ? 0 : p.local || (p.protection && isComputeHa(p.protection) && p.rpo?.max === 0) ? 1 : 2)
  const key = (p: Plan) => [p.placed ? 0 : 1, rank(p), guess(p) <= rpoTarget && time(p) <= rtoTarget ? 0 : 1, p.fits === false ? 1 : 0, guess(p), time(p)]
  const [x, y] = [key(a), key(b)]
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i]! - y[i]!
  return 0
}

export function planFor(w: World, h: Health, rpoTarget?: number, rtoTarget?: number): Planned {
  const c = caseOf(w, h), plans: Plan[] = [], ruledOut: Planned['ruledOut'] = []
  for (const p of w.protections(h.part)) {
    const a = answer(c, p)
    if ('no' in a) { ruledOut.push({ protectionId: p.id, name: w.label(p), why: a.no }); continue }
    const x = a.plan
    if (p.lastTested === undefined || p.lastTested === 'never') x.steps = [...x.steps, STEPS.firstTime(total(x.steps).max)]
    plans.push(x)
  }
  // Restart software on record is the better way to say "start it on the other server".
  const direct = plans.some((p) => p.protection && isComputeHa(p.protection) && p.placed && p.fits !== false && p.rpo?.max === 0 && p.target?.siteId === c.host?.siteId) ? undefined : elsewhere(c)
  if (direct) plans.push(direct)
  plans.sort((a, b) => compare(a, b, rpoTarget, rtoTarget))
  const best = plans[0] ?? mend(c), next = best?.local ? plans.find((p) => p.protection && p.placed && p.target !== best.target) : undefined
  if (next) best!.assumptions = [...best!.assumptions, `If that does not work, the next way back is ${next.via}${next.target ? ` on ${next.target.name}` : ''}${next.rpo?.max ? `, with up to ${minutes({ min: next.rpo.max, max: next.rpo.max })} of work lost` : ''}.`]
  return { ...(best ? { plan: best } : {}), ruledOut }
}
