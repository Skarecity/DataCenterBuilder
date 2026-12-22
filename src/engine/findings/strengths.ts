import type { Protection } from '@/model/environment'
import { isComputeHa, isContinuous, isSynchronous } from '../drills-protection'
import { headroom } from './availability'
import type { Ctx } from './context'
import { lockedOnline } from './cyber'
import { addMonths, hardwareSupport, versionOf, versionSupport } from './lifecycle'
import { day, list, minutes, onDay, verb } from './text'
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
    say({
      id: 'second-site', area: 'recovery', explain: 'sync-vs-async', impact: ids(live), title: `${names(live)} ${verb(c.workloadsOf(live).map((w) => w.id), 'has', 'have')} a current copy at ${sites}`,
      consequence: `${exact.every(Boolean) ? `Every write is confirmed at ${near} as well before it counts as done, so losing the main site should lose no finished work.` : `Losing the main site would cost ${known.length === xs.length ? `about ${minutes(Math.max(...known.map((x) => x.rpoMin!)))} of work` : 'minutes of work'}, not a day.`} Many companies of this kind cannot say that.`, evidence: xs.map((x) => c.ev('protection', x.id, x.name)),
    })
  }
  const tested = c.env.protections.filter((x) => (isContinuous(x) || x.kind.startsWith('backup') || x.kind === 'vault') && x.lastTested && x.lastTested !== 'never' && x.lastTested >= year && c.important.some((p) => c.protections(p).includes(x)))
  if (tested.length) {
    const latest = tested.map((x) => x.lastTested!).sort().at(-1)!, parts = c.important.filter((p) => tested.some((x) => c.protections(p).includes(x)))
    say({ id: 'tested-recovery', area: 'recovery', explain: 'dr-runbook-test', impact: ids(parts), title: `Recovery of ${names(parts)} was tested ${onDay(latest)}`, consequence: 'You know it works, how long it takes and who does what. Most plans have never been tried from start to finish.', evidence: tested.map((x) => c.ev('protection', x.id, `${x.name}, last tested ${day(x.lastTested!)}`)) })
  }
  const locked = c.important.filter((p) => lockedOnline(c, p).length)
  if (locked.length) say({
    id: 'locked-copies', area: 'cyber', explain: 'safeguarded-copy', impact: ids(locked), title: `${names(locked)} ${verb(c.workloadsOf(locked).map((w) => w.id), 'has', 'have')} copies that nobody can delete`,
    consequence: 'An attacker with an administrator password can stop the systems, but cannot take away the way back.', evidence: [...new Set(locked.flatMap((p) => lockedOnline(c, p)))].map((x) => c.ev('protection', x.id, `${x.name}${x.retentionDays ? `, kept for ${x.retentionDays} days` : ''}`)),
  })
  const offline = c.env.protections.filter((x) => x.offline && c.important.some((p) => c.protections(p).includes(x)))
  if (offline.length) {
    const parts = c.important.filter((p) => offline.some((x) => c.protections(p).includes(x)))
    say({ id: 'offline-copy', area: 'cyber', explain: 'tape-air-gap', impact: ids(parts), title: `${list(offline.map((x) => x.name))} ${verb(offline.map((x) => x.id), 'keeps', 'keep')} a copy of ${list(parts.map((p) => p.name))} that no network can reach`, consequence: 'Whatever happens on the network, that copy stays as it was written. Keep it, even if newer methods are added.', evidence: offline.map((x) => c.ev('protection', x.id, `${x.name} is offline${x.retentionDays ? ` and kept for ${x.retentionDays} days` : ''}`)) })
  }
  const short = new Set(headroom(c).map((f) => f.id.slice('headroom:'.length))), covers = (x: Protection) => (isComputeHa(x) || x.kind === 'db-active-active') && !short.has(x.id), covered = c.important.filter((p) => c.protections(p).some(covers))
  if (covered.length) {
    const xs = [...new Set(covered.flatMap((p) => c.protections(p).filter(covers)))]
    say({ id: 'restart', area: 'availability', explain: 'vsphere-ha-drs', impact: ids(covered), title: `${list(covered.map((p) => p.name))} ${verb(covered.map((p) => p.id), 'survives', 'survive')} the loss of a server`, consequence: `${list(xs.map((x) => x.name))} ${verb(xs.map((x) => x.id), 'moves', 'move')} the work to another machine, usually within minutes and without anyone being called.`, evidence: xs.map((x) => c.ev('protection', x.id, x.name)) })
  }
  const wired = c.env.devices.filter((d) => c.isServer(d) && c.important.some((p) => p.deviceId === d.id && c.storageOf(p).length) && c.important.filter((p) => p.deviceId === d.id).every((p) => c.storageOf(p).every((s) => c.graph.routes(d.id, s.id, ['san', 'isl']).length > 1)))
  if (wired.length) {
    const parts = c.important.filter((p) => wired.some((d) => d.id === p.deviceId)), boxes = c.env.devices.filter((d) => c.is(d, 'san-switch', 'san-director'))
    say({ id: 'dual-fabric', area: 'availability', explain: 'dual-fabric', impact: ids(parts), title: `${list(wired.map((d) => d.name))} ${verb(wired.map((d) => d.id), 'reaches', 'reach')} storage by two separate routes`, consequence: `Either ${boxes.length ? 'storage switch' : 'route'} can fail, or be updated in working hours, and ${names(parts)} ${verb(c.workloadsOf(parts).map((w) => w.id), 'keeps', 'keep')} running.`, evidence: [...wired, ...boxes.filter((b) => wired.some((d) => c.env.links.some((l) => [l.a, l.b].includes(b.id) && [l.a, l.b].includes(d.id))))].map((d) => c.ev('device', d.id, c.isServer(d) ? `${d.name} is connected to both fabrics` : `${d.name} carries one of the two routes`)) })
  }
  const pairs = c.env.devices.filter((d) => c.on(d.id).filter((p) => p.kind === 'vios').length > 1 && c.homeSites.some((s) => s.id === d.siteId))
  if (pairs.length) say({ id: 'dual-vios', area: 'availability', explain: 'dual-vios', impact: ids(pairs.flatMap((d) => c.on(d.id))), title: `${list(pairs.map((d) => d.name))} ${verb(pairs.map((d) => d.id), 'has', 'each have')} two Virtual I/O Servers`, consequence: 'One can be patched or can fail while the other carries the disks and network, so updates do not need a weekend.', evidence: pairs.flatMap((d) => c.on(d.id).filter((p) => p.kind === 'vios').map((p) => c.ev('partition', p.id, `${p.name} on ${d.name}`))) })

  // Worth saying only when there is something to check and nothing we checked is running out.
  const hw = c.env.devices.map((d) => ({ d, s: c.product(d) && hardwareSupport(c.product(d)!, c.today) })), os = c.env.partitions.map((p) => ({ p, v: versionOf(c.catalog.product(p.osId), p.osVersion) }))
  const sound = (s: string | undefined) => s === 'later' || s === 'unknown'
  if (os.filter((x) => x.v).length > 1 && c.important.every((p) => os.find((x) => x.p === p)?.v) && hw.every((x) => !x.s || sound(x.s.state)) && os.every((x) => !x.v || sound(versionSupport(x.v.v, c.today).state))) {
    say({ id: 'in-support', area: 'support', explain: 'hardware-lifecycle', impact: c.ids(c.env.workloads), title: 'Every machine and operating system we could check has at least two years of support left, or no end date announced', consequence: 'You can plan replacements when they suit the business, not when a date forces them.', evidence: c.homeSites.map((s) => c.ev('site', s.id, `Hardware and operating systems at ${s.name}`)) })
  }
  return out
}
