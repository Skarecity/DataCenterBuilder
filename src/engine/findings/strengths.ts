import type { Partition, Protection } from '@/model/environment'
import { isComputeHa, isContinuous, isSynchronous } from '../drills-protection'
import { headroom, reaches } from './availability'
import { isCollected, isGuess, type Ctx } from './context'
import { lockedOnline } from './cyber'
import { addMonths, hardwareSupport, versionOf, versionSupport } from './lifecycle'
import { uncovered } from './recovery'
import { brief, day, either, exact, list, minutes, often, onDay, verb } from './text'
import type { Draft } from './types'

/** What the client already does well. Said first in many meetings, and only when the record supports it. */

export function strengths(c: Ctx): Draft[] {
  const out: Draft[] = [], say = (x: Omit<Draft, 'severity' | 'confidence'>) => out.push({ ...x, severity: 'strength', confidence: 'certain' })
  const names = (parts: typeof c.important) => list(c.workloadsOf(parts).map((w) => w.name)) || list(parts.map((p) => p.name)), ids = (parts: typeof c.important) => c.ids(c.workloadsOf(parts))
  const year = addMonths(c.today, -12)

  const live = c.important.filter((p) => c.liveAway(p).length)
  if (live.length) {
    const xs = [...new Set(live.flatMap((p) => c.liveAway(p)))], siteName = (id: string | undefined) => c.sites.get(c.devices.get(id ?? '')?.siteId ?? '')?.name
    // Members of one cluster can run at either site, so the two arrays have to be apart, not the array and the partition.
    const exact = live.map((p) => c.protections(p).find((x) => isContinuous(x) && isSynchronous(x) && !x.rpoMin && (c.liveAway(p).includes(x) || (!!siteName(x.fromDeviceId) && !!siteName(x.toDeviceId) && siteName(x.fromDeviceId) !== siteName(x.toDeviceId)))))
    const near = list([...new Set(exact.flatMap((x, i) => (x ? [siteName(x.toDeviceId) ?? c.targetSite(x, live[i]!)?.name ?? 'the second site'] : [])))]), sites = list(xs.map((x) => c.targetSite(x, live.find((p) => c.protections(p).includes(x))!)!.name)), known = xs.filter((x) => x.rpoMin !== undefined)
    // Praise for an application that is only half there would contradict what we say about the other half.
    const bare = new Set(c.homeSites.flatMap((s) => uncovered(c, s.id))), half = c.workloadsOf(live).some((w) => w.members.some((m) => bare.has(c.partitions.get(m.partitionId)!)))
    say({
      id: 'second-site', area: 'recovery', explain: 'sync-vs-async', impact: ids(live), title: `${half ? brief(live.map((p) => p.name), 'systems') : c.called(live)} ${verb(half || !c.workloadsOf(live).length ? live.map((p) => p.id) : c.ids(c.workloadsOf(live)), 'has', 'have')} a current copy at ${sites}`,
      consequence: `${exact.every(Boolean) ? `Every write is confirmed at ${near} as well before it counts as done, so losing the main site should lose no finished work.` : `Losing the main site would cost ${known.length === xs.length ? `about ${minutes(Math.max(...known.map((x) => x.rpoMin!)))} of work` : 'minutes of work'}, not a day.`} Many companies of this kind cannot say that.`, evidence: xs.map((x) => c.ev('protection', x.id, x.name)),
    })
  }
  const tested = c.env.protections.filter((x) => (isContinuous(x) || x.kind.startsWith('backup') || x.kind === 'vault') && x.lastTested && x.lastTested !== 'never' && x.lastTested >= year && c.important.some((p) => c.protections(p).includes(x)))
  if (tested.length) {
    const took = Math.max(0, ...tested.map((x) => x.testTookMin ?? 0)), latest = tested.map((x) => x.lastTested!).sort().at(-1)!, parts = c.important.filter((p) => tested.some((x) => c.protections(p).includes(x)))
    say({ id: 'tested-recovery', area: 'recovery', explain: 'dr-runbook-test', impact: ids(parts), title: `Recovery of ${c.called(parts)} was tested ${onDay(latest)}`, consequence: `You know it works, ${took ? `that it takes ${exact(took)}` : 'how long it takes'} and who does what. Most plans have never been tried from start to finish.`, evidence: tested.map((x) => c.ev('protection', x.id, `${c.copyName(x)}, last tested ${day(x.lastTested!)}`)) })
  }
  const locked = c.important.filter((p) => lockedOnline(c, p).length)
  if (locked.length) say({
    id: 'locked-copies', area: 'cyber', explain: 'safeguarded-copy', impact: ids(locked), title: `${c.called(locked)} ${verb(c.workloadsOf(locked).map((w) => w.id), 'has', 'have')} copies that nobody can delete`,
    consequence: 'An attacker with an administrator password can stop the systems, but cannot take away the way back.', evidence: [...new Set(locked.flatMap((p) => lockedOnline(c, p)))].map((x) => c.ev('protection', x.id, `${x.name}${x.retentionDays ? `, kept for ${x.retentionDays} days` : ''}`)),
  })
  const offline = c.env.protections.filter((x) => x.offline && c.important.some((p) => c.protections(p).includes(x)))
  if (offline.length) {
    const parts = c.important.filter((p) => offline.some((x) => c.protections(p).includes(x)))
    say({ id: 'offline-copy', area: 'cyber', explain: 'tape-air-gap', impact: ids(parts), title: `${brief(offline.map((x) => x.name), 'backups')} ${verb(offline.map((x) => x.id), 'keeps', 'keep')} a copy of ${brief(parts.map((p) => p.name), 'systems')} that no network can reach`, consequence: 'Whatever happens on the network, that copy stays as it was written. Keep it, even if newer methods are added.', evidence: offline.map((x) => c.ev('protection', x.id, `${x.name} is offline${x.retentionDays ? ` and kept for ${x.retentionDays} days` : ''}`)) })
  }
  const daily = c.env.protections.filter((x) => isCollected(x) && x.offsiteEveryMin! <= 1440 && c.important.some((p) => c.protections(p).includes(x) && c.targetSite(x, p)?.id === c.siteOf(p)?.id))
  if (daily.length) {
    const parts = c.important.filter((p) => daily.some((x) => c.protections(p).includes(x))), home = c.siteOf(parts[0])!.name, old = daily.every((x) => x.everyMin) ? Math.max(...daily.map((x) => x.everyMin! + x.offsiteEveryMin!)) : undefined
    say({ id: 'tapes-collected', area: 'recovery', explain: 'backup-321', impact: ids(parts), title: `The tapes from ${brief(daily.map((x) => x.name), 'backups')} leave ${home} every day`, consequence: `Whatever happens to the building, there is a copy outside it${old ? ` that is never more than ${minutes(old)} old` : ''}. Few companies keep that up year after year.`, evidence: daily.map((x) => c.ev('protection', x.id, `${x.name}: cartridges are collected ${often(x.offsiteEveryMin!)}`)) })
  }
  const short = new Set(headroom(c).map((f) => f.id.slice('headroom:'.length))), covers = (p: Partition) => (x: Protection) => (isComputeHa(x) || x.kind === 'db-active-active') && !short.has(x.id) && reaches(c, x, p), covered = c.important.filter((p) => c.protections(p).some(covers(p)))
  if (covered.length) {
    const xs = [...new Set(covered.flatMap((p) => c.protections(p).filter(covers(p))))]
    say({ id: 'restart', area: 'availability', explain: 'vsphere-ha-drs', impact: ids(covered), title: `${brief(covered.map((p) => p.name), 'systems')} ${verb(covered.map((p) => p.id), 'survives', 'survive')} the loss of a server`, consequence: `${list(xs.map((x) => x.name))} ${verb(xs.map((x) => x.id), 'moves', 'move')} the work to another machine, usually within minutes and without anyone being called.`, evidence: xs.map((x) => c.ev('protection', x.id, x.name)) })
  }
  // Members that share one machine do not survive it. What they do cover is one of them stopping, and only a drill can say so.
  for (const x of c.env.protections.filter((q) => q.kind === 'cluster-ha' && !covered.some((p) => c.protections(p).includes(q)))) {
    const parts = c.important.filter((p) => c.protections(p).includes(x)), host = parts[0] && c.hostOf(parts[0]), ws = c.workloadsOf(parts)
    if (parts.length < 2 || !host || !ws.length || !parts.every((p) => p.deviceId === host.id && c.drill({ kind: 'partition', id: p.id }).workloads.every((w) => w.status !== 'down' && w.status !== 'interrupted'))) continue
    say({ id: 'restart:image', area: 'availability', explain: 'parallel-sysplex', impact: c.ids(ws), title: `${either(parts.map((p) => p.name))} can stop without stopping ${brief(ws.map((w) => w.name), 'applications')}`, consequence: `The work goes on in the other one, so an update or a failed system does not have to be noticed. ${verb(parts.map((p) => p.id), 'It runs', 'They run')} on ${host.name}, so ${x.name} does not help when the machine itself fails.`, evidence: parts.map((p) => c.ev('partition', p.id, `${p.name} is a member of ${x.name}`)) })
  }
  const wired = c.env.devices.filter((d) => c.isServer(d) && c.important.some((p) => p.deviceId === d.id && c.storageOf(p).length) && c.important.filter((p) => p.deviceId === d.id).every((p) => c.storageOf(p).every((s) => c.storageRoutes(d.id, s.id).length > 1)))
  if (wired.length) {
    const parts = c.important.filter((p) => wired.some((d) => d.id === p.deviceId)), boxes = c.env.devices.filter((d) => c.is(d, 'san-switch', 'san-director'))
    const guessed = [...new Set(wired.flatMap((d) => [...new Set(c.important.filter((p) => p.deviceId === d.id).flatMap((p) => c.storageOf(p)))].flatMap((s) => c.storageRoutes(d.id, s.id).flat())))].filter(isGuess)
    const theirs = new Set(wired.map((d) => d.id)), beside = new Set(c.env.links.flatMap((l) => [...(theirs.has(l.a) ? [l.b] : []), ...(theirs.has(l.b) ? [l.a] : [])]))
    say({ id: 'dual-fabric', guessed, area: 'availability', explain: 'dual-fabric', impact: ids(parts), title: `${brief(wired.map((d) => d.name))} ${verb(wired.map((d) => d.id), 'reaches', 'reach')} storage by two separate routes`, consequence: `Either ${boxes.length ? 'storage switch' : 'route'} can fail, or be updated in working hours, and ${names(parts)} ${verb(c.workloadsOf(parts).map((w) => w.id), 'keeps', 'keep')} running.`, evidence: [...wired, ...boxes.filter((b) => beside.has(b.id))].map((d) => c.ev('device', d.id, c.isServer(d) ? `${d.name} is connected to both fabrics` : `${d.name} carries one of the two routes`)) })
  }
  const pairs = c.env.devices.filter((d) => c.on(d.id).filter((p) => p.kind === 'vios').length > 1 && c.homeSites.some((s) => s.id === d.siteId))
  if (pairs.length) say({ id: 'dual-vios', area: 'availability', explain: 'dual-vios', impact: ids(pairs.flatMap((d) => c.on(d.id))), title: `${brief(pairs.map((d) => d.name))} ${verb(pairs.map((d) => d.id), 'has', 'each have')} two Virtual I/O Servers`, consequence: 'One can be patched or can fail while the other carries the disks and network, so updates do not need a weekend.', evidence: pairs.flatMap((d) => c.on(d.id).filter((p) => p.kind === 'vios').map((p) => c.ev('partition', p.id, `${p.name} on ${d.name}`))) })

  // Worth saying only when there is something to check and nothing we checked is running out.
  const hw = c.env.devices.map((d) => ({ d, s: c.product(d) && hardwareSupport(c.product(d)!, c.today) })), os = c.env.partitions.map((p) => ({ p, v: versionOf(c.catalog.product(p.osId), p.osVersion) }))
  const sound = (s: string | undefined) => s === 'later' || s === 'unknown'
  if (os.filter((x) => x.v).length > 1 && c.important.every((p) => os.find((x) => x.p === p)?.v) && hw.every((x) => !x.s || sound(x.s.state)) && os.every((x) => !x.v || sound(versionSupport(x.v.v, c.today).state))) {
    say({ id: 'in-support', area: 'support', explain: 'hardware-lifecycle', impact: c.ids(c.env.workloads), title: 'Every machine and operating system we could check has at least two years of support left, or no end date announced', consequence: 'You can plan replacements when they suit the business, not when a date forces them.', evidence: c.homeSites.map((s) => c.ev('site', s.id, `Hardware and operating systems at ${s.name}`)) })
  }
  return out
}
