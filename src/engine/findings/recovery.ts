import type { Device, Partition, Workload } from '@/model/environment'
import type { DrillResult, Fault } from '../drills'
import { isBackup, isComputeHa, isContinuous, isSnapshot } from '../drills-protection'
import { carries, isProposed, WEIGHT, type Ctx } from './context'
import { addMonths } from './lifecycle'
import { either, list, minutes, num, onDay, span, verb } from './text'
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
    const ws = c.workloadsOf(bare), names = ws.length ? ws.map((w) => w.name) : bare.map((p) => p.name), mission = c.isMission(ws)
    const others = c.env.sites.filter((s) => s.id !== site.id && s.role !== 'branch'), other = others.find((s) => s.role === 'dr' || s.role === 'ha') ?? others[0]
    const described = bare.some((p) => c.protections(p).length), backedUpAway = bare.every((p) => c.away(p).some(isBackup))
    const local = c.env.protections.filter((x) => isBackup(x) && bare.some((p) => c.protections(p).includes(x) && !c.away(p).includes(x)))
    const silent = bare.filter((p) => !c.backups(p).length && !c.protections(p).some(isSnapshot))
    const there = other ? c.env.devices.filter((d) => d.siteId === other.id && (c.isServer(d) || c.isStorage(d))) : []

    const say: string[] = []
    if (other) say.push(there.length ? `${other.name} has ${list(there.map((d) => d.name))}, but we see nothing that keeps a current copy of the data there.` : `${other.name} is on the list of sites, but we see no server or copy of the data there.`)
    else say.push('We see no second site and no copy in a cloud.')
    if (local.length) say.push(`The only ${local.length > 1 ? 'copies' : 'copy'} we know of, ${list(local.map((x) => x.name))}, ${local.length > 1 ? 'are' : 'is'} made at ${site.name} itself, so whatever takes the systems could take ${local.length > 1 ? 'them' : 'it'} too.`)
    else if (backedUpAway) say.push('Only backups are kept elsewhere, so the systems have to be rebuilt on other equipment before anything can be restored.')
    if (silent.length && described) say.push(`We have no record of any copy of ${either(silent.map((p) => p.name))}.`)
    const worst = ws.map((w) => outcome(c.drill({ kind: 'site', id: site.id }), w)).filter((o) => o?.recovery).sort((a, b) => (b!.recovery!.rtoMin?.max ?? 0) - (a!.recovery!.rtoMin?.max ?? 0))[0]
    if (worst?.recovery?.rtoMin) say.push(`We estimate ${span(worst.recovery.rtoMin)} before ${ws.find((w) => w.id === worst.workloadId)!.name} is back${worst.recovery.rpoMin ? `, with up to ${minutes(worst.recovery.rpoMin.max)} of work lost` : ''}.`)
    else if (!backedUpAway) say.push(`After a fire or flood, ${list(names)} would stay down until equipment is replaced and data is found.`)
    return [{
      id: `site-loss:${site.id}`, area: 'recovery', explain: 'ha-vs-dr-vs-backup', impact: c.ids(ws),
      title: other ? `If ${site.name} is lost, ${list(names)} ${verb(names, 'has', 'have')} no current copy at ${other.name}` : `If ${site.name} is lost, ${list(names)} ${verb(names, 'has', 'have')} nowhere to run`,
      severity: !mission ? 'medium' : described && !backedUpAway ? 'critical' : 'high',
      confidence: described ? 'likely' : 'ask',
      question: `If ${site.name} could not be used for a week, where would ${list(names)} run, and from which copy of the data?`,
      consequence: say.join(' '),
      evidence: [
        c.ev('site', site.id, `${site.name} runs ${list(bare.map((p) => p.name))}`),
        ...(other ? [c.ev('site', other.id, `${other.name}${other.distanceKm ? ` is ${num(other.distanceKm)} km away and` : ''} receives no replicated data that we know of`)] : []),
        ...local.map((x) => c.ev('protection', x.id, `${x.name} keeps its copies at ${site.name}`)),
        ...ws.map((w) => c.ev('workload', w.id, `${w.name} depends on ${site.name}`)),
      ],
    }]
  })
}

/** Data may arrive at the second site and still have nothing able to run it. */
export function recoveryServer(c: Ctx): Draft[] {
  const out: Draft[] = []
  for (const site of c.env.sites.filter((s) => (s.role === 'dr' || s.role === 'ha') && s.kind !== 'cloud' && !c.homeSites.includes(s))) {
    for (const arch of ['power', 'x86', 'z'] as const) {
      const need = c.important.filter((p) => c.arch(c.hostOf(p)) === arch && c.isMission(c.workloadsOf([p])))
      const copied = need.filter((p) => c.liveAway(p).some((x) => c.targetSite(x, p)?.id === site.id))
      const servers = c.env.devices.filter((d) => d.siteId === site.id && c.isServer(d) && c.arch(d) === arch)
      if (!need.length || (!servers.length && !copied.length)) continue
      const ws = c.workloadsOf(need), ids = c.ids(ws), names = list(need.map((p) => p.name))
      if (!servers.length) {
        const elsewhere = copied.some((p) => c.liveAway(p).some((x) => c.sites.get(c.targetSite(x, p)?.id ?? '')?.kind === 'cloud'))
        if (!elsewhere) out.push({
          id: `recovery-server:${site.id}:${arch}`, area: 'recovery', severity: 'high', confidence: 'likely', impact: ids, explain: 'ha-vs-dr-vs-backup',
          title: `The data for ${list(ws.map((w) => w.name))} reaches ${site.name}, but we see no server there to run it`,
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
        id: `recovery-server:${site.id}:${arch}`, area: 'recovery', severity: 'high', confidence: 'certain', impact: ids, explain: 'ha-vs-dr-vs-backup',
        title: `${box} at ${site.name} ${verb(servers.map((d) => d.name), 'is', 'are')} too small to run ${names}`,
        consequence: `${names} ${verb(need.map((p) => p.name), 'uses', 'use')} ${[want.gb ? `${num(want.gb)} GB of memory` : '', want.cores ? `${num(want.cores)} cores` : ''].filter(Boolean).join(' and ')} today. ${box} ${verb(servers.map((d) => d.name), 'has', 'have')} ${[have.gb ? `${num(have.gb)} GB` : '', have.cores ? `${num(have.cores)} cores` : ''].filter(Boolean).join(' and ')}. Even with the data in place, ${list(ws.map((w) => w.name))} would start short of ${shortMemory ? 'memory' : 'processors'}, run slowly for everyone, or not start.`,
        evidence: [...servers.map((d) => c.ev('device', d.id, `${d.name} has ${num(d.config.memoryGB ?? 0)} GB of memory`)), ...need.map((p) => c.ev('partition', p.id, `${p.name}${p.memoryGB ? ` uses ${num(p.memoryGB)} GB` : ''}${p.cores ? `, ${num(p.cores)} cores` : ''}`))],
      })
    }
  }
  return out
}

/** The three hardware losses every recovery plan is judged by, for one application. */
export function hardDays(c: Ctx, w: Workload): { fault: Fault; name: string }[] {
  const parts = w.members.map((m) => ({ m, p: c.partitions.get(m.partitionId) })).filter((x) => x.p)
  const data = (parts.find((x) => x.m.tier === 'db') ?? parts.find((x) => x.m.tier === 'all') ?? parts[0])?.p
  if (!data) return []
  const host = c.hostOf(data), array = c.storageOf(data)[0], site = c.siteOf(data)
  return [
    ...(host ? [{ fault: { kind: 'device', id: host.id } as Fault, name: host.name }] : []),
    ...(array ? [{ fault: { kind: 'device', id: array.id } as Fault, name: array.name }] : []),
    ...(site ? [{ fault: { kind: 'site', id: site.id } as Fault, name: site.name }] : []),
  ]
}

/**
 * The server a recovery lands on, when it is too small only because lesser systems land on it as well. The important ones
 * go first, so their targets hold, and the client has to say who waits.
 */
function crowded(c: Ctx, w: Workload, fault: Fault): Device | undefined {
  const all = c.drill(fault).workloads, r = all.find((x) => x.workloadId === w.id)?.recovery, d = r?.fits === false ? c.devices.get(r.targetDeviceId ?? '') : undefined
  if (!d || !r!.complete || !r!.rtoMin || r!.rtoMin.min > (w.rtoTargetMin ?? Infinity)) return undefined
  const first = c.env.workloads.filter((x) => WEIGHT[x.criticality] >= WEIGHT[w.criticality]).map((x) => x.id)
  const parts = [...new Set(all.filter((x) => first.includes(x.workloadId)).flatMap((x) => x.stopped))].map((id) => c.partitions.get(id)).filter((p): p is Partition => !!p && c.arch(c.hostOf(p)) === c.arch(d))
  return parts.length && carries(c, d, parts) ? d : undefined
}
export function recoveryOrder(c: Ctx): Draft[] {
  const out = new Map<string, { d: Device; ws: Workload[]; name: string }>()
  const lesser = Math.min(...c.env.workloads.map((w) => WEIGHT[w.criticality])) // with nobody to wait, there is no order to agree
  for (const w of c.env.workloads.filter((x) => x.rtoTargetMin !== undefined && WEIGHT[x.criticality] > lesser)) for (const day of hardDays(c, w)) { const d = crowded(c, w, day.fault), x = d && (out.get(d.id) ?? { d, ws: [], name: day.name }); if (d && x) { x.ws = [...new Set([...x.ws, w])]; out.set(d.id, x) } }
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
      return time || data ? [{ ...d, o: o!, time, data }] : []
    })
    return days.length ? [{ w, days }] : []
  })
  if (!missed.length) return []
  const ws = missed.map((m) => m.w), first = [...missed].sort((a, b) => Number(b.w.criticality === 'mission') - Number(a.w.criticality === 'mission'))[0]!
  const target = [first.w.rpoTargetMin !== undefined ? (first.w.rpoTargetMin ? `lose at most ${minutes(first.w.rpoTargetMin)} of work` : 'lose no finished work at all') : '', first.w.rtoTargetMin !== undefined ? `be down for at most ${minutes(first.w.rtoTargetMin)}` : ''].filter(Boolean).join(' and ')
  const tell = (d: (typeof first.days)[number]) => {
    const r = d.o.recovery
    if (!r) return 'leaves no recorded way back'
    const small = r.fits === false && r.targetDeviceId ? `, and then only on ${c.devices.get(r.targetDeviceId)?.name ?? 'a server'}, which is too small to carry it` : ''
    return `${r.rtoMin ? `means about ${span(r.rtoMin)} before it is back` : 'means a stop we cannot put a time on'}${r.rpoMin?.max ? `, with up to ${minutes(r.rpoMin.max)} of work gone` : ''}${small}`
  }
  const same = new Map<string, string[]>()
  for (const d of first.days) same.set(tell(d), [...(same.get(tell(d)) ?? []), d.name])
  const lost = [...new Set(missed.flatMap((m) => m.days.map((d) => d.name)))]
  return [{
    id: 'targets-missed', area: 'recovery', explain: 'rpo-rto', impact: c.ids(ws), confidence: 'certain', severity: c.isMission(ws) ? 'critical' : 'high',
    title: `${list(ws.map((w) => w.name))} would miss ${verb(c.ids(ws), 'its', 'their')} recovery targets if ${lost.length > 1 ? `${lost.slice(0, -1).join(', ')} or ${lost.at(-1)}` : lost[0]} were lost`,
    consequence: `You told us ${first.w.name} can ${target}. As it stands, losing ${[...same].map(([what, names]) => `${either(names)} ${what}`).join('; losing ')}.${missed.length > 1 ? ` ${list(missed.filter((m) => m !== first).map((m) => m.w.name))} ${verb(missed.filter((m) => m !== first).map((m) => m.w.id), 'falls', 'fall')} short as well.` : ''}`,
    evidence: missed.flatMap((m) => [
      c.ev('workload', m.w.id, `${m.w.name}: ${[m.w.rpoTargetMin !== undefined ? `${m.w.rpoTargetMin ? minutes(m.w.rpoTargetMin) : 'none'} of data loss` : '', m.w.rtoTargetMin !== undefined ? `${minutes(m.w.rtoTargetMin)} of downtime` : ''].filter(Boolean).join(' and ')} allowed`),
      ...m.days.map((d) => c.ev(d.fault.kind === 'site' ? 'site' : 'device', 'id' in d.fault ? d.fault.id : '', `${m.w.name} misses its ${d.time && d.data ? 'time and data' : d.time ? 'time' : 'data'} target if ${d.name} is lost`)),
    ]),
  }]
}

export function untested(c: Ctx): Draft[] {
  // Snapshots and restarts prove themselves in daily use. A recovery from elsewhere does not.
  const paths = c.env.protections.filter((x) => !isSnapshot(x) && x.kind !== 'restart-ha' && c.important.some((p) => c.protections(p).includes(x)))
  const year = addMonths(c.today, -12), of = (x: (typeof paths)[number]) => c.important.filter((p) => c.protections(p).includes(x))
  const make = (id: string, xs: typeof paths, build: (names: string, ws: Workload[], sole: boolean) => Pick<Draft, 'title' | 'consequence' | 'severity' | 'confidence' | 'question'>): Draft[] => {
    if (!xs.length) return []
    const parts = [...new Set(xs.flatMap(of))], ws = c.workloadsOf(parts)
    const sole = parts.some((p) => c.protections(p).filter((x) => paths.includes(x)).every((x) => xs.includes(x)))
    return [{ id, area: 'recovery', explain: 'dr-runbook-test', impact: c.ids(ws), ...build(list(xs.map((x) => x.name)), ws, sole), evidence: xs.map((x) => c.ev('protection', x.id, x.lastTested === 'never' ? `${x.name} has never been used for a recovery test` : x.lastTested ? `${x.name} was last tested ${onDay(x.lastTested)}` : `No test date recorded for ${x.name}`)) }]
  }
  const what = (ws: Workload[]) => list(ws.map((w) => w.name)) || 'these systems'
  return [
    ...make('untested-recovery', paths.filter((x) => x.lastTested === 'never'), (names, ws, sole) => ({
      title: `Nobody has ever recovered ${what(ws)} from ${names}`, severity: sole && c.isMission(ws) ? 'high' : 'medium', confidence: 'certain',
      consequence: `${sole ? `It is the only recorded way back for ${what(ws)}. ` : ''}Until a restore has been done for real, nobody knows whether the copies are complete, how long it takes, or which passwords and licence keys are missing. As things stand, the first real try would be during an outage.`,
    })),
    ...make('stale-test', paths.filter((x) => x.lastTested && x.lastTested !== 'never' && x.lastTested < year), (names, ws) => ({
      title: `The last recovery test of ${names} is more than a year old`, severity: 'medium', confidence: 'certain',
      consequence: `Servers, passwords, networks and people change in a year. A plan for ${what(ws)} that worked then may stop at a step nobody has looked at since.`,
    })),
    ...make('first-test', paths.filter((x) => !x.lastTested && isProposed(x)), (names, ws) => ({
      title: `${names} still ${/,| and /.test(names) ? 'have' : 'has'} to be tested`, severity: 'medium', confidence: 'certain',
      consequence: `The recovery times we show for ${what(ws)} are estimates until a first full test has produced real ones. Plan it as the last step of the project, not as an extra.`,
    })),
    ...make('test-unknown', paths.filter((x) => !x.lastTested && !isProposed(x)), (names, ws) => ({
      title: `We do not know when ${names} ${/,| and /.test(names) ? 'were' : 'was'} last tested`, severity: 'medium', confidence: 'ask',
      question: `When did you last recover ${what(ws)} from ${names}, how long did it take, and what went wrong?`,
      consequence: `The recovery times we show for ${what(ws)} are estimates until a test has produced real ones.`,
    })),
  ]
}

export function backupsAtHome(c: Ctx): Draft[] {
  const parts = c.important.filter((p) => c.backups(p).length && !c.away(p).some(isBackup))
  if (!parts.length) return []
  const xs = [...new Set(parts.flatMap((p) => c.backups(p)))], ws = c.workloadsOf(parts), site = c.siteOf(parts[0])!, bare = parts.some((p) => !c.liveAway(p).length)
  const tape = xs.every((x) => x.offline || x.kind === 'backup-tape'), known = xs.every((x) => c.targetSite(x, parts[0]!))
  return [{
    id: 'backups-at-home', area: 'recovery', explain: 'backup-321', impact: c.ids(ws), severity: bare && c.isMission(ws) ? 'high' : 'medium', confidence: tape || !known ? 'ask' : 'likely',
    title: tape ? `We do not know if the tapes from ${list(xs.map((x) => x.name))} ever leave ${site.name}` : `The backups of ${list(ws.map((w) => w.name)) || list(parts.map((p) => p.name))} sit in the same building as the systems`,
    question: tape ? `Do the tapes leave ${site.name}? How often, where do they go, and who would bring them back at night?` : `Is there any copy of these backups outside ${site.name}?`,
    consequence: tape ? `If they stay beside the systems, one fire or flood takes both, and ${list(ws.map((w) => w.name)) || 'the data'} cannot be restored at all. If they leave once a week, a week of work goes with the building.` : `One fire, flood or burst pipe at ${site.name} takes the systems and the backups together. There would be nothing left to restore ${list(ws.map((w) => w.name)) || 'the data'} from.`,
    evidence: xs.map((x) => c.ev('protection', x.id, `${x.name} writes to ${c.devices.get(x.toDeviceId ?? '')?.name ?? 'a place we do not know'}${known ? ` at ${site.name}` : ''}`)),
  }]
}

export function noBackupRecord(c: Ctx): Draft[] {
  const parts = c.important.filter((p) => !c.backups(p).length)
  if (!c.important.length) {
    if (!c.env.devices.length || c.env.protections.length) return []
    return [{
      id: 'no-backup', area: 'recovery', severity: 'medium', confidence: 'ask', impact: [], explain: 'backup-321', title: 'Nothing we were given says how the data is protected',
      question: 'How is the data on this equipment backed up, where are the copies kept, and when was one last restored?',
      consequence: 'We cannot say what a failure would cost until we know which copies exist and what runs on these machines.',
      evidence: c.env.sites.map((s) => c.ev('site', s.id, `${c.env.devices.filter((d) => d.siteId === s.id).length} machines listed at ${s.name}, no backup mentioned`)),
    }]
  }
  if (!parts.length) return []
  const ws = c.workloadsOf(parts), names = list(parts.map((p) => p.name)), other = [...new Set(parts.flatMap((p) => c.protections(p).filter((x) => isComputeHa(x) || isContinuous(x)).map((x) => x.name)))], snaps = parts.some((p) => c.protections(p).some(isSnapshot))
  return [{
    id: 'no-backup', area: 'recovery', severity: c.isMission(ws) ? 'high' : 'medium', confidence: 'ask', impact: c.ids(ws), explain: 'backup-321',
    title: `We have no record of a backup for ${names}`,
    question: `How ${verb(parts.map((p) => p.id), 'is', 'are')} ${names} backed up, how often, and where do the copies live?`,
    consequence: `${other.length ? `${list(other)} ${verb(other, 'keeps', 'keep')} ${parts.length > 1 ? 'them' : 'it'} running after a hardware failure, but cannot bring back a deleted table or an encrypted disk. ` : ''}${snaps ? 'The snapshots on record sit in the same array as the data, so they go when it goes. ' : ''}If there is no backup, one mistake or one attack could end ${list(ws.map((w) => w.name)) || names} for good.`,
    evidence: parts.map((p) => c.ev('partition', p.id, `No backup recorded for ${p.name}`)),
  }]
}

export function noTargets(c: Ctx): Draft[] {
  const ws = c.env.workloads.filter((w) => w.criticality !== 'support' && w.rpoTargetMin === undefined && w.rtoTargetMin === undefined)
  if (!ws.length) return []
  const names = list(ws.map((w) => w.name))
  return [{
    id: 'no-targets', area: 'recovery', severity: 'low', confidence: 'ask', impact: c.ids(ws), explain: 'rpo-rto', title: `Nobody has told us how long ${names} can be down`,
    question: `If ${names} stopped at the worst moment of the month, after how many hours does it cost real money, and how much entered work could people type in again?`,
    consequence: 'Without those two numbers we can describe what would happen, but not whether it is good enough, or what is worth spending to improve it.',
    evidence: ws.map((w) => c.ev('workload', w.id, `No recovery targets recorded for ${w.name}`)),
  }]
}

export function manualFailover(c: Ctx): Draft[] {
  const xs = c.env.protections.filter((x) => isContinuous(x) && !x.automated && c.important.some((p) => c.liveAway(p).includes(x)))
  const parts = c.important.filter((p) => c.liveAway(p).length && c.liveAway(p).every((x) => !x.automated))
  if (!xs.length || !parts.length || c.hasSoftware((p) => !!p && (p.capabilities ?? []).includes('dr-orchestration') && p.category === 'ha-dr')) return []
  const ws = c.workloadsOf(parts), to = list(xs.map((x) => c.targetSite(x, parts.find((p) => c.protections(p).includes(x))!)?.name ?? 'the second site')), names = list(ws.map((w) => w.name)) || list(parts.map((p) => p.name))
  return [{
    id: 'manual-failover', area: 'recovery', severity: 'medium', confidence: 'ask', impact: c.ids(ws), explain: 'dr-runbook-test',
    title: `We do not know who would move ${names} to ${to}, or from what steps`,
    question: `Is the move to ${to} scripted, or does it depend on a person who knows the order? Who does it if that person is away?`,
    consequence: `The data is there within ${xs.some((x) => x.rpoMin !== undefined) ? minutes(Math.max(...xs.map((x) => x.rpoMin ?? 0), 1)) : 'minutes'}, but storage, partitions, addresses and applications still have to be brought up in the right order. Done by hand under pressure, that is usually where the hours go.`,
    evidence: xs.map((x) => c.ev('protection', x.id, `${x.name} is not recorded as automated`)),
  }]
}

export const recovery = { siteLoss, targetsMissed, recoveryOrder, noBackupRecord, untested, backupsAtHome, recoveryServer, manualFailover, noTargets }
