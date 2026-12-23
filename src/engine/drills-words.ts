import type { TimelineEntry, WorkloadResult } from './drills-types'
import type { World } from './drills-world'
import { about, capital, list, minutes } from './flows-text'
import type { Range } from './flows-types'
import { byId } from './by-id'

/** What an executive hears, and what happens when. */

const IMPORTANCE = { mission: 0, business: 1, support: 2 }

const nameOf = (w: World, r: WorkloadResult) => w.env.workloads.find((x) => x.id === r.workloadId)!.name
const names = (w: World, r: WorkloadResult[]) => list(r.map((x) => nameOf(w, x)))
const verb = (n: number, one: string, many: string) => (n === 1 ? one : many)

function event(w: World): string {
  const parts: string[] = []
  if (w.names.length) parts.push(`losing ${list(w.names)}`)
  if (w.dwellDays !== undefined) parts.push(`ransomware that hid for ${w.dwellDays} ${w.dwellDays === 1 ? 'day' : 'days'}`)
  if (w.wrecked.size) parts.push(`data deleted by mistake on ${list([...w.wrecked].map((id) => w.part(id)!.name))}`)
  return capital(parts.join(' together with '))
}

const exact = (n: number) => minutes({ min: n, max: n })
const loses = (r: Range | null) => (!r ? 'loses an amount of work that cannot be told yet' : r.max === 0 ? 'loses no saved work' : r.min === 0 ? `loses up to ${exact(r.max)} of work` : `loses ${minutes(r)} of work`)

/** Mission work first, then whatever takes longest, then whatever has no way back. */
function order(w: World, r: WorkloadResult[]) {
  const rank = (x: WorkloadResult) => IMPORTANCE[w.env.workloads.find((y) => y.id === x.workloadId)!.criticality]
  const time = (x: WorkloadResult) => (x.recovery ? x.recovery.rtoMin?.max ?? 1e8 : -1)
  return [...r].sort((a, b) => rank(a) - rank(b) || time(b) - time(a))
}

/** Machines that people use, but that no recorded partition, workload or copy depends on. */
function idle(w: World): string[] {
  const busy = new Set([...w.env.partitions.flatMap((p) => (p.kind === 'vios' ? [] : [p.deviceId, ...p.storage.map((s) => s.deviceId)])), ...w.env.workloads.flatMap((x) => x.members).flatMap((m) => { const part = w.part(m.partitionId); return part ? w.protections(part).flatMap((p) => [p.fromDeviceId, p.toDeviceId]) : [] })])
  return [...w.dead.keys()].filter((id) => !busy.has(id) && ['server', 'mainframe', 'storage-array', 'storage-virtualizer', 'file-object-storage', 'virtual-tape', 'tape-library', 'backup-appliance'].includes(w.category(id) ?? '')).map((id) => w.name(id))
}

export function headline(w: World, all: WorkloadResult[]): string {
  if (!w.faults.length || (!event(w) && w.unknown.length)) return w.unknown.length ? `Nothing has failed, because ${list(w.unknown)} is not in this environment.` : 'Nothing has failed.'
  const what = event(w)
  if (!w.env.workloads.length) return `No workloads are recorded, so what ${what.charAt(0).toLowerCase()}${what.slice(1)} means for the business cannot be shown.`
  const by = (s: WorkloadResult['status']) => order(w, all.filter((x) => x.status === s)), down = by('down'), pause = by('interrupted'), thin = by('degraded')

  if (down.length) {
    const lost = down.filter((x) => !x.recovery), back = down.filter((x) => x.recovery), lead = back[0], rest = back.slice(1)
    const never = lost.length ? `${names(w, lost)} ${verb(lost.length, 'has', 'have')} no way back on record` : ''
    if (!lead) return `${what} stops ${names(w, down)}, and nothing on record can bring ${verb(down.length, 'it', 'them')} back.`
    const r = lead.recovery!, open = r.needs.find((x) => /^How soon/.test(x)) ?? r.needs.find((x) => !/^How often/.test(x)) ?? r.needs[0], short = open ? `${open.charAt(0).toLowerCase()}${open.slice(1)}` : 'more is known'
    const target = w.env.workloads.find((x) => x.id === lead.workloadId)!.rtoTargetMin
    const swap = r.quicker ? `, or pauses it for under 10 seconds if ${r.quicker.via} is switched on,` : ''
    const test = r.tested ? `, though your own last test of ${r.tested.name} took ${exact(r.tested.minutes)}${r.tested.missesTarget ? ` against a target of ${exact(target!)}` : ''}` : ''
    const guess = lead.cablingAssumed ? ', going by cabling that was assumed' : ''
    const time = r.rtoMin ? `for ${about(r.rtoMin)}${r.complete && r.fits !== false && !r.atLeast ? '' : ' or longer'}` : `for a time that depends on ${short}`
    const tight = r.fits === false ? r.gaps.map((g) => /^(.+?) is too small/.exec(g)?.[1]).find((x) => x) : undefined, small = tight ? `${tight}, where it would run, is too small for it` : ''
    const mended = lead.repair && (r.protectionId || !w.dead.has(r.targetDeviceId ?? '')) && !/^Repair|^Return/.test(r.via) ? `, unless ${w.names.length === 1 ? 'it is' : 'they are'} repaired first,` : ''
    const proof = r.unproven && r.protectionId ? `, going by a recovery that has ${byId(w.env.protections, r.protectionId)?.lastTested === 'never' ? 'never been tested' : 'no test on record'}` : ''
    const tail = [small, rest.length ? `${names(w, rest)} ${verb(rest.length, 'stops', 'stop')} as well` : '', never, pause.length ? `${names(w, pause)} ${verb(pause.length, 'pauses', 'pause')} briefly` : ''].filter(Boolean).join(', and ')
    return `${what} stops ${nameOf(w, lead)} ${time}${swap || mended} and ${loses(r.rpoMin)}${test || proof}${guess}${tail ? `; ${tail}` : ''}.`
  }
  if (pause.length) {
    const longest = pause.map((x) => x.recovery?.rtoMin).filter((x): x is Range => !!x).sort((a, b) => b.max - a.max)[0]
    const untested = pause.some((x) => x.recovery?.unproven) ? ', though no test of this is on record' : ''
    const costs = pause.map((x) => x.recovery?.rpoMin ?? null), safe = costs.every((x) => x?.max === 0), cost = safe ? 'without losing saved work' : `and ${costs.some((x) => !x) ? 'may lose the last changes' : `may lose up to ${exact(Math.max(...costs.map((x) => x!.max)))} of work`}`
    if (longest && longest.max < 5) return `${what} pauses ${names(w, pause)} for ${about(longest)} ${cost}${untested}.`
    return `${what} stops ${names(w, pause)} for ${longest ? about(longest) : 'a short time'}, and ${pause.length === 1 ? 'it starts' : 'they start'} again without help ${safe ? `and ${cost}` : cost}${untested}.`
  }
  const taken = w.fed(true) ? `, assuming that ${w.fed(true)},` : '', end = taken.replace(/,$/, '')
  const maybe = thin.filter((x) => x.mayStop)
  if (maybe.length) return `${what} may stop ${names(w, maybe)}, because ${maybe[0]!.mayStop}.`
  const remote = thin.filter((x) => x.usersCutOff === 'remote')
  if (remote.length) return `${what} stops no server, but users outside the building lose ${names(w, remote)} until it is repaired${remote.every((x) => x.cablingAssumed) ? ', going by cabling that was assumed' : ''}.`
  const none = `${what} stops none of the recorded workloads`
  if (thin.length) return `${none}${taken || ','} but ${names(w, thin)} ${verb(thin.length, 'runs', 'run')} with less protection until it is repaired.`
  const console = [...w.dead.keys()].some((id) => w.category(id) === 'management-console'), rest = idle(w), jobs = w.env.protections.filter((p) => p.toDeviceId && w.dead.has(p.toDeviceId))
  if (console) return `${none}, though partitions cannot be changed, moved or recovered from the console until it is back.`
  if (jobs.length) return `${none}, but ${list(jobs.map((p) => w.label(p)))} cannot run until it is repaired.`
  return rest.length ? `${none}, but what uses ${rest.length === 1 && w.names.length === 1 ? 'it' : list(rest)} is not recorded.` : `${none}${end}.`
}

const mid = (r: Range) => (r.min + r.max) / 2
const tidy = (n: number) => (n < 10 ? Math.round(n * 10) / 10 : Math.round(n))

/** Times are the middle of each range, so entries line up; the text gives the range. */
export function timeline(w: World, all: WorkloadResult[]): TimelineEntry[] {
  const out: TimelineEntry[] = []
  if (!event(w)) return out
  const hit = order(w, all.filter((x) => x.status === 'down' || x.status === 'interrupted')), outside = all.filter((x) => x.status === 'degraded' && x.usersCutOff === 'remote'), thin = all.filter((x) => x.status === 'degraded' && !outside.includes(x))
  const brief = hit.length > 0 && hit.every((x) => x.status === 'interrupted' && (x.recovery?.rtoMin?.max ?? 99) < 5)
  out.push({ atMin: 0, title: event(w), tone: 'bad', detail: hit.length ? `${names(w, hit)} ${brief ? verb(hit.length, 'pauses', 'pause') : verb(hit.length, 'stops', 'stop')}.` : w.env.workloads.length ? (all.some((x) => x.mayStop) ? 'Whether anything stops depends on a fact that is not recorded.' : 'None of the recorded workloads stops.') : 'No workloads are recorded, so their fate cannot be shown.' })
  const dark = w.env.sites.filter((s) => (s.ups || s.generator) && w.env.devices.some((d) => d.siteId === s.id) && w.env.devices.every((d) => d.siteId !== s.id || w.dead.get(d.id) === 'power'))
  for (const s of dark) out.push({ atMin: 0, title: 'Backup power may help', tone: 'warn', detail: s.generator ? `${s.name} has a generator. It carries the load if the supply from outside fails, but not if the fault is in the one path between it and the racks.` : `${s.name} has a UPS. Its batteries last for minutes, which is time to shut down cleanly, and only if the fault is upstream of them.` })
  if (outside.length) out.push({ atMin: 0, title: 'Outside users are cut off', tone: 'bad', detail: `People on the local network can still use ${names(w, outside)}.` })
  if (w.dwellDays !== undefined) out.push({ atMin: 0, title: 'Copies are attacked too', tone: 'bad', detail: 'This drill assumes that the attacker reaches every system and holds administrator rights. Anything online and not locked is gone.' })
  if (thin.length) out.push({ atMin: 0, title: 'Running with less protection', tone: 'warn', detail: `${names(w, thin)} ${verb(thin.length, 'keeps', 'keep')} going, with less to fall back on if something else fails.` })
  const lost = hit.filter((x) => !x.recovery)
  if (lost.length) out.push({ atMin: 0, title: 'No way back on record', tone: 'bad', detail: `Nothing in this environment can recover ${names(w, lost)}.` })

  const lead = hit.find((x) => x.status === 'down' && x.recovery) ?? hit.find((x) => x.recovery)
  let at = 0
  if (lead) {
    const q = lead.recovery!.quicker
    if (q) out.push({ atMin: 0, title: `${q.via} may avoid the stop`, tone: 'warn', detail: `If ${q.when}, ${nameOf(w, lead)} only pauses for under 10 seconds. The steps below are for the case without it.` })
    for (const s of lead.recovery!.steps) {
      out.push({ atMin: tidy(at), title: s.title, tone: 'info', detail: `${capital(minutes(s.minutes))} for ${nameOf(w, lead)}.${s.detail ? ` ${s.detail}` : ''}` })
      at += mid(s.minutes)
    }
    if (!lead.recovery!.rtoMin) out.push({ atMin: tidy(at), title: 'The end cannot be dated', tone: 'warn', detail: `Still to be found out: ${lead.recovery!.needs.join('; ') || 'how long the repair takes'}.` })
  }
  const back = new Map<number, WorkloadResult[]>()
  for (const x of hit) if (x.recovery?.rtoMin) { const t = tidy(mid(x.recovery.rtoMin)); back.set(t, [...(back.get(t) ?? []), x]) }
  for (const [t, group] of back) {
    const r = group[0]!.recovery!, place = w.dev(r.targetDeviceId)?.name
    out.push({ atMin: t, title: `${names(w, group)} ${verb(group.length, 'is', 'are')} back`, tone: r.complete && r.fits !== false ? 'good' : 'warn', detail: `${capital(minutes(r.rtoMin!))} after the start${r.atLeast ? ', or later' : ''}${place ? `, on ${place}` : ''}. ${r.rpoMin?.max === 0 ? 'No saved work is lost' : r.rpoMin ? `Work lost: ${r.rpoMin.min ? minutes(r.rpoMin) : `up to ${minutes({ min: r.rpoMin.max, max: r.rpoMin.max })}`}` : 'How much work is lost cannot be told yet'}.${r.fits === false ? ' The server is too small, so expect it to be slow or incomplete.' : ''}` })
  }
  return out.map((e, i) => ({ e, i })).sort((a, b) => a.e.atMin - b.e.atMin || a.i - b.i).map((x) => x.e)
}
