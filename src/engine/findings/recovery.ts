import type { Device, Partition, Protection, Site, Workload } from '@/model/environment'
import type { DrillResult, Fault } from '../drills'
import { isBackup, isContinuous, isSnapshot } from '../drills-protection'
import { backupsAtHome, isLoose, noBackupRecord, untested } from './backups'
import { carries, weightOf, type Ctx } from './context'
import { brief, either, list, minutes, num, span, verb } from './text'
import type { Draft } from './types'

/** Can the business come back, how far back in time, and has anyone tried? */

type Outcome = DrillResult['workloads'][number]
const outcome = (r: DrillResult, w: Workload): Outcome | undefined => r.workloads.find((x) => x.workloadId === w.id)
const stopped = (o: Outcome | undefined) => !!o && o.status !== 'unaffected' && o.status !== 'degraded'

/** What runs at a site with no current copy anywhere else. */
export function uncovered(c: Ctx, siteId: string): Partition[] {
  // A web or application server that also runs elsewhere holds no data of its own, so the other one is copy enough.
  const twin = (id: string) => c.env.workloads.some((w) => w.members.some((m) => m.partitionId === id && (m.tier === 'web' || m.tier === 'app') && w.members.some((o) => o.tier === m.tier && c.siteOf(c.partitions.get(o.partitionId))?.id !== siteId)))
  return c.important.filter((p) => c.siteOf(p)?.id === siteId && !c.liveAway(p).length && !twin(p.id))
}

export function siteLoss(c: Ctx): Draft[] {
  return c.homeSites.flatMap((site) => {
    const bare = uncovered(c, site.id)
    if (!bare.length) return []
    const ws = c.workloadsOf(bare), names = ws.length ? ws.map((w) => w.name) : bare.map((p) => p.name), mission = c.isVital(ws)
    const others = c.env.sites.filter((s) => s.id !== site.id && s.role !== 'branch'), other = others.find((s) => s.role === 'dr' || s.role === 'ha') ?? others[0]
    if (halfAway(c, bare)) return halfThere(c, site, bare)
    const described = bare.some((p) => c.protections(p).length), backedUpAway = bare.every((p) => c.outside(p).length)
    const local = c.env.protections.filter((x) => isBackup(x) && bare.some((p) => c.protections(p).includes(x) && !c.outside(p).includes(x)))
    const silent = bare.filter((p) => !c.backups(p).length && !c.protections(p).some(isSnapshot))
    const there = other ? c.env.devices.filter((d) => d.siteId === other.id && (c.isServer(d) || c.isStorage(d))) : []

    const say: string[] = []
    if (other) say.push(there.length ? `${other.name} has ${list(there.map((d) => d.name))}, but we see nothing that keeps a current copy of the data there.` : `${other.name} is on the list of sites, but we see no server or copy of the data there.`)
    else say.push('We see no second site and no copy in a cloud.')
    const loose = local.filter(isLoose), fixed = local.filter((x) => !loose.includes(x)), kept = [...fixed, ...loose]
    if (fixed.length) say.push(`${list(fixed.map((x) => x.name))} ${verb(fixed.map((x) => x.id), 'is', 'are')} kept at ${site.name} itself, so whatever takes the systems takes ${fixed.length > 1 ? 'those copies' : 'that copy'} too.`)
    if (loose.length) say.push(`The tapes from ${list(loose.map((x) => x.name))} help only if they were out of the building that day, and we have not been told that they are.`)
    if (!local.length && backedUpAway) say.push('Only backups are kept elsewhere, so the systems have to be rebuilt on other equipment before anything can be restored.')
    if (silent.length && described) say.push(`We have no record of any copy of ${either(silent.map((p) => p.name))}.`)
    const worst = ws.map((w) => outcome(c.drill({ kind: 'site', id: site.id }), w)).filter((o) => o?.recovery).sort((a, b) => (b!.recovery!.rtoMin?.max ?? 0) - (a!.recovery!.rtoMin?.max ?? 0))[0]
    if (worst?.recovery?.rtoMin) say.push(`We estimate ${span(worst.recovery.rtoMin)} before ${ws.find((w) => w.id === worst.workloadId)!.name} is back${worst.recovery.rpoMin ? `, with up to ${minutes(worst.recovery.rpoMin.max)} of work lost` : ''}.`)
    else if (!backedUpAway) say.push(`After a fire or flood, ${list(names)} would stay down until equipment is replaced and data is found.`)
    return [{
      id: `site-loss:${site.id}`, area: 'recovery', explain: 'ha-vs-dr-vs-backup', impact: c.ids(ws),
      title: other ? `If ${site.name} is lost, ${c.called(bare)} ${verb(names, 'has', 'have')} no current copy at ${other.name}` : `If ${site.name} is lost, ${c.called(bare)} ${verb(names, 'has', 'have')} nowhere to run`,
      // Critical is kept for one case: data that matters, whose every known copy is in the building with it.
      severity: !mission || backedUpAway ? 'medium' : c.vitalData(bare).some((p) => { const l = c.protections(p).filter((x) => isBackup(x) || isSnapshot(x)); return l.length > 0 && l.every((x) => !isLoose(x) && !c.outside(p).includes(x)) }) ? 'critical' : 'high',
      confidence: described ? 'likely' : 'ask',
      question: `If ${site.name} could not be used for a week, where would ${list(names)} run, and from which copy of the data?`,
      consequence: say.join(' '),
      evidence: [
        c.ev('site', site.id, `${site.name} runs ${list(bare.map((p) => p.name))}`),
        ...(other ? [c.ev('site', other.id, `${other.name}${other.distanceKm ? ` is ${num(other.distanceKm)} km away and` : ''} receives no replicated data that we know of`)] : []),
        ...kept.map((x) => c.ev('protection', x.id, `${x.name} keeps its copies at ${site.name}`)),
        ...ws.map((w) => c.ev('workload', w.id, `${w.name} depends on ${site.name}`)),
      ],
    }]
  })
}

/** Only web or application servers have no copy elsewhere, and the data they work on does. */
function halfAway(c: Ctx, bare: Partition[]): { x: Protection; p: Partition } | undefined {
  const ws = c.workloadsOf(bare), seats = ws.flatMap((w) => w.members), holds = new Set(seats.filter((m) => m.tier === 'db' || m.tier === 'all').map((m) => m.partitionId))
  if (!ws.length || bare.some((p) => holds.has(p.id))) return undefined
  const live = ws.map((w) => w.members.map((m) => c.partitions.get(m.partitionId)).flatMap((p) => (p && holds.has(p.id) ? c.liveAway(p).map((x) => ({ x, p })) : []))[0])
  return live.every(Boolean) ? live[0] : undefined
}
function halfThere(c: Ctx, site: Site, bare: Partition[]): Draft[] {
  const { x, p } = halfAway(c, bare)!, there = c.targetSite(x, p)!, ws = c.workloadsOf(bare), names = bare.map((b) => b.name), saved = bare.every((b) => c.outside(b).length)
  return [{
    id: `site-loss:${site.id}`, area: 'recovery', explain: 'ha-vs-dr-vs-backup', impact: c.ids(ws), severity: 'medium', confidence: 'likely',
    title: `If ${site.name} is lost, the data of ${brief(ws.map((w) => w.name), 'applications')} is safe at ${there.name}, but ${brief(names, 'systems')} ${verb(names, 'is', 'are')} not there to use it`,
    question: `What would run ${list(names)} at ${there.name}, and how would ${verb(names, 'it', 'they')} get there?`,
    consequence: `The database copy alone serves nobody. ${list(names)} would have to be ${saved ? 'restored from a backup' : 'built again'} at ${there.name} first, and that takes far longer than starting the database.`,
    evidence: [c.ev('site', site.id, `${site.name} runs ${list(names)}`), c.ev('protection', x.id, `${x.name} keeps the data of ${p.name} at ${there.name}`), ...bare.map((b) => c.ev('partition', b.id, `No current copy of ${b.name} is recorded elsewhere`))],
  }]
}

/** Data may arrive at the second site and still have nothing able to run it. */
export function recoveryServer(c: Ctx): Draft[] {
  const out: Draft[] = []
  for (const site of c.env.sites.filter((s) => (s.role === 'dr' || s.role === 'ha') && s.kind !== 'cloud' && !c.homeSites.includes(s))) {
    for (const arch of ['power', 'x86', 'z'] as const) {
      const need = c.important.filter((p) => c.arch(c.hostOf(p)) === arch && c.isVital(c.workloadsOf([p])))
      const copied = need.filter((p) => c.liveAway(p).some((x) => c.targetSite(x, p)?.id === site.id))
      const servers = c.env.devices.filter((d) => d.siteId === site.id && c.isServer(d) && c.arch(d) === arch)
      if (!need.length || (!servers.length && !copied.length)) continue
      const ws = c.workloadsOf(need), ids = c.ids(ws), names = list(need.map((p) => p.name))
      if (!servers.length) {
        const elsewhere = copied.some((p) => c.liveAway(p).some((x) => c.sites.get(c.targetSite(x, p)?.id ?? '')?.kind === 'cloud'))
        if (!elsewhere) out.push({
          id: `recovery-server:${site.id}:${arch}`, area: 'recovery', severity: 'high', confidence: 'likely', impact: ids, explain: 'ha-vs-dr-vs-backup',
          title: `The data for ${c.called(need)} reaches ${site.name}, but we see no server there to run it`,
          question: `What would run ${names} at ${site.name}?`,
          consequence: `The data alone is not enough. Until a suitable server is found, delivered and set up, ${list(ws.map((w) => w.name))} ${verb(ids, 'stays', 'stay')} down even though the data is safe.`,
          evidence: [c.ev('site', site.id, `${site.name} has no ${arch === 'x86' ? 'x86' : arch === 'z' ? 'IBM Z' : 'Power'} server on the list`), ...copied.map((p) => c.ev('partition', p.id, `${p.name} is replicated to ${site.name}`))],
        })
        continue
      }
      const sum = (xs: (number | undefined)[]) => xs.reduce<number>((a, b) => a + (b ?? 0), 0)
      const known = servers.every((d) => d.config.memoryGB) && need.some((p) => p.memoryGB)
      const have = { gb: sum(servers.map((d) => d.config.memoryGB)), cores: sum(servers.map((d) => d.config.coresActive ?? d.config.coresInstalled)) }
      const want = { gb: sum(need.map((p) => p.memoryGB)), cores: sum(need.map((p) => p.cores)) }
      const shortMemory = known && want.gb > have.gb, shortCores = have.cores > 0 && want.cores > have.cores
      if (!shortMemory && !shortCores) continue
      const box = list(servers.map((d) => d.name))
      out.push({
        id: `recovery-server:${site.id}:${arch}`, area: 'recovery', severity: copied.length ? 'high' : 'medium', confidence: 'certain', impact: ids, explain: 'ha-vs-dr-vs-backup',
        title: `${brief(servers.map((d) => d.name))} at ${site.name} ${verb(servers.map((d) => d.name), 'is', 'are')} too small to run ${brief(need.map((p) => p.name), 'systems')}`,
        consequence: `${names} ${verb(need.map((p) => p.name), 'uses', 'use')} ${[want.gb ? `${num(want.gb)} GB of memory` : '', want.cores ? `${num(want.cores)} cores` : ''].filter(Boolean).join(' and ')} today. ${box} ${verb(servers.map((d) => d.name), 'has', 'have')} ${[have.gb ? `${num(have.gb)} GB` : '', have.cores ? `${num(have.cores)} cores` : ''].filter(Boolean).join(' and ')}. Even with the data in place, ${list(ws.map((w) => w.name))} would start short of ${shortMemory ? 'memory' : 'processors'}, run slowly for everyone, or not start.`,
        evidence: [...servers.map((d) => c.ev('device', d.id, `${d.name} has ${num(d.config.memoryGB ?? 0)} GB of memory`)), ...need.map((p) => c.ev('partition', p.id, `${p.name}${p.memoryGB ? ` uses ${num(p.memoryGB)} GB` : ''}${p.cores ? `, ${num(p.cores)} cores` : ''}`))],
      })
    }
  }
  return out
}

/** The three hardware losses every recovery plan is judged by, for one application. */
export function hardDays(c: Ctx, w: Workload): { fault: Fault; name: string; what: 'server' | 'storage' | 'site' }[] {
  const parts = w.members.map((m) => ({ m, p: c.partitions.get(m.partitionId) })).filter((x) => x.p)
  const data = (parts.find((x) => x.m.tier === 'db') ?? parts.find((x) => x.m.tier === 'all') ?? parts[0])?.p
  if (!data) return []
  const host = c.hostOf(data), array = c.storageOf(data)[0], site = c.siteOf(data)
  return [
    ...(host ? [{ fault: { kind: 'device', id: host.id } as Fault, name: host.name, what: 'server' as const }] : []),
    ...(array ? [{ fault: { kind: 'device', id: array.id } as Fault, name: array.name, what: 'storage' as const }] : []),
    ...(site ? [{ fault: { kind: 'site', id: site.id } as Fault, name: site.name, what: 'site' as const }] : []),
  ]
}

/**
 * The server a recovery lands on, when it is too small only because lesser systems land on it as well. The important ones
 * go first, so their targets hold, and the client has to say who waits.
 */
function crowded(c: Ctx, w: Workload, fault: Fault): Device | undefined {
  const all = c.drill(fault).workloads, r = all.find((x) => x.workloadId === w.id)?.recovery, d = r?.fits === false ? c.devices.get(r.targetDeviceId ?? '') : undefined
  if (!d || !r!.complete || !r!.rtoMin || r!.rtoMin.min > (w.rtoTargetMin ?? Infinity)) return undefined
  const first = c.env.workloads.filter((x) => weightOf(x) >= weightOf(w)).map((x) => x.id)
  const parts = [...new Set(all.filter((x) => first.includes(x.workloadId)).flatMap((x) => x.stopped))].map((id) => c.partitions.get(id)).filter((p): p is Partition => !!p && c.arch(c.hostOf(p)) === c.arch(d))
  return parts.length && carries(c, d, parts) ? d : undefined
}
export function recoveryOrder(c: Ctx): Draft[] {
  const out = new Map<string, { d: Device; ws: Workload[]; name: string }>()
  const lesser = Math.min(...c.env.workloads.map(weightOf)) // with nobody to wait, there is no order to agree
  for (const w of c.env.workloads.filter((x) => x.rtoTargetMin !== undefined && weightOf(x) > lesser)) for (const day of hardDays(c, w)) { const d = crowded(c, w, day.fault), x = d && (out.get(d.id) ?? { d, ws: [], name: day.name }); if (d && x) { x.ws = [...new Set([...x.ws, w])]; out.set(d.id, x) } }
  return [...out.values()].map(({ d, ws, name }) => ({
    id: `recovery-order:${d.id}`, area: 'recovery', severity: 'medium', confidence: 'ask', explain: 'dr-runbook-test', impact: c.ids(ws), title: `We do not know which systems may wait if ${name} is lost`,
    question: `${d.name} can carry ${list(ws.map((w) => w.name))}, but not everything at once. Which systems may stay off, and who decides?`, consequence: `If everything is started together, ${d.name} runs out of room and nothing runs well. With an agreed order, the important systems meet their targets and the rest follow.`,
    evidence: [c.ev('device', d.id, `${d.name} is too small for everything that would move to it`), ...ws.map((w) => c.ev('workload', w.id, `${w.name} would fit if it goes first`))],
  }))
}

export function targetsMissed(c: Ctx): Draft[] {
  const missed = c.env.workloads.filter((w) => w.rpoTargetMin !== undefined || w.rtoTargetMin !== undefined).flatMap((w) => {
    const days = hardDays(c, w).flatMap((d) => {
      const o = outcome(c.drill(d.fault), w)
      if (!stopped(o)) return []
      const time = w.rtoTargetMin !== undefined && (!o!.recovery || o!.meetsRto === false) && !crowded(c, w, d.fault), data = w.rpoTargetMin !== undefined && (!o!.recovery || o!.meetsRpo === false)
      const r = o!.recovery, close = !data && !!r?.rtoMin && r.complete && r.fits !== false && r.rtoMin.min <= w.rtoTargetMin!
      return time || data ? [{ ...d, o: o!, time, data, close }] : []
    })
    return days.length ? [{ w, days }] : []
  })
  if (!missed.length) return []
  const ws = missed.map((m) => m.w), first = [...missed].sort((a, b) => weightOf(b.w) - weightOf(a.w))[0]!
  const target = [first.w.rpoTargetMin !== undefined ? (first.w.rpoTargetMin ? `lose at most ${minutes(first.w.rpoTargetMin)} of work` : 'lose no finished work at all') : '', first.w.rtoTargetMin !== undefined ? `be down for at most ${minutes(first.w.rtoTargetMin)}` : ''].filter(Boolean).join(' and ')
  const tell = (d: (typeof first.days)[number]) => {
    const r = d.o.recovery
    if (!r) return 'leaves no recorded way back'
    const small = r.fits === false && r.targetDeviceId ? `, and then only on ${c.devices.get(r.targetDeviceId)?.name ?? 'a server'}, which is too small to carry it` : ''
    return `${r.rtoMin ? `means about ${span(r.rtoMin)} before it is back` : 'means a stop we cannot put a time on'}${r.rpoMin?.max ? `, with up to ${minutes(r.rpoMin.max)} of work gone` : ''}${small}`
  }
  const same = new Map<string, string[]>()
  for (const d of first.days) same.set(tell(d), [...(same.get(tell(d)) ?? []), d.name])
  const days = missed.flatMap((m) => m.days), lost = [...new Set(days.map((d) => d.name))], its = verb(c.ids(ws), 'its', 'their')
  // Three machine names in a title are a list to decode. What they are to the application says more.
  const kinds = [days.some((d) => d.what === 'server') ? `${its} server` : '', days.some((d) => d.what === 'storage') ? `${its} storage` : '', ...new Set(days.filter((d) => d.what === 'site').map((d) => d.name))].filter(Boolean)
  // Missing by the slow end of an estimate is a doubt. Missing in every case, or having nowhere to go, is a fact.
  const doubt = days.every((d) => d.close)
  return [{
    id: 'targets-missed', area: 'recovery', explain: 'rpo-rto', impact: c.ids(ws), confidence: doubt ? 'likely' : 'certain', severity: c.isVital(ws) ? 'high' : 'medium',
    title: `${brief(ws.map((w) => w.name), 'applications')} ${doubt ? 'could' : 'would'} miss ${its} recovery targets if ${either(lost.length < 3 ? lost : kinds)} ${lost.length < 2 ? 'was' : 'were'} lost`,
    consequence: `You told us ${first.w.name} can ${target}. As it stands, losing ${[...same].map(([what, names]) => `${either(names)} ${what}`).join('; losing ')}.${missed.length > 1 ? ` ${list(missed.filter((m) => m !== first).map((m) => m.w.name))} ${verb(missed.filter((m) => m !== first).map((m) => m.w.id), 'falls', 'fall')} short as well.` : ''}`,
    evidence: missed.flatMap((m) => [
      c.ev('workload', m.w.id, `${m.w.name}: ${[m.w.rpoTargetMin !== undefined ? `${m.w.rpoTargetMin ? minutes(m.w.rpoTargetMin) : 'none'} of data loss` : '', m.w.rtoTargetMin !== undefined ? `${minutes(m.w.rtoTargetMin)} of downtime` : ''].filter(Boolean).join(' and ')} allowed`),
      ...m.days.map((d) => c.ev(d.fault.kind === 'site' ? 'site' : 'device', 'id' in d.fault ? d.fault.id : '', `${m.w.name} misses its ${d.time && d.data ? 'time and data' : d.time ? 'time' : 'data'} target if ${d.name} is lost`)),
    ]),
  }]
}

export function noTargets(c: Ctx): Draft[] {
  const ws = c.env.workloads.filter((w) => w.criticality !== 'support' && w.rpoTargetMin === undefined && w.rtoTargetMin === undefined)
  if (!ws.length) return []
  const names = list(ws.map((w) => w.name))
  return [{
    id: 'no-targets', area: 'recovery', severity: 'low', confidence: 'ask', impact: c.ids(ws), explain: 'rpo-rto', title: `Nobody has told us how long ${brief(ws.map((w) => w.name), 'applications')} can be down`,
    question: `If ${names} stopped at the worst moment of the month, after how many hours does it cost real money, and how much entered work could people type in again?`,
    consequence: 'Without those two numbers we can describe what would happen, but not whether it is good enough, or what is worth spending to improve it.',
    evidence: ws.map((w) => c.ev('workload', w.id, `No recovery targets recorded for ${w.name}`)),
  }]
}

export function manualFailover(c: Ctx): Draft[] {
  const xs = c.env.protections.filter((x) => isContinuous(x) && !x.automated && c.important.some((p) => c.liveAway(p).includes(x)))
  const parts = c.important.filter((p) => c.liveAway(p).length && c.liveAway(p).every((x) => !x.automated))
  if (!xs.length || !parts.length || c.hasSoftware((p) => !!p && (p.capabilities ?? []).includes('dr-orchestration') && p.category === 'ha-dr')) return []
  const ws = c.workloadsOf(parts), to = list(xs.map((x) => c.targetSite(x, parts.find((p) => c.protections(p).includes(x))!)?.name ?? 'the second site'))
  return [{
    id: 'manual-failover', area: 'recovery', severity: 'medium', confidence: 'ask', impact: c.ids(ws), explain: 'dr-runbook-test',
    title: `We do not know who would move ${c.called(parts)} to ${to}, or from what steps`,
    question: `Is the move to ${to} scripted, or does it depend on a person who knows the order? Who does it if that person is away?`,
    consequence: `The data is there within ${xs.some((x) => x.rpoMin !== undefined) ? minutes(Math.max(...xs.map((x) => x.rpoMin ?? 0), 1)) : 'minutes'}, but storage, partitions, addresses and applications still have to be brought up in the right order. Done by hand under pressure, that is usually where the hours go.`,
    evidence: xs.map((x) => c.ev('protection', x.id, `${x.name} is not recorded as automated`)),
  }]
}

export const recovery = { siteLoss, targetsMissed, recoveryOrder, noBackupRecord, untested, backupsAtHome, recoveryServer, manualFailover, noTargets }
