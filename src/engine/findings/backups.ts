import type { Partition, Protection, Workload } from '@/model/environment'
import { isBackup, isComputeHa, isContinuous, isSnapshot } from '../drills-protection'
import { isCollected, isProposed, type Ctx } from './context'
import { lockedReach } from './cyber'
import { addMonths } from './lifecycle'
import { brief, count, list, minutes, often, onDay, verb } from './text'
import type { Draft } from './types'

/** The copies people fall back on: do they exist, are they out of the building, and has anyone tried them? */

export function untested(c: Ctx): Draft[] {
  // Snapshots and restarts prove themselves in daily use. A recovery from elsewhere does not.
  const paths = c.env.protections.filter((x) => !isSnapshot(x) && x.kind !== 'restart-ha' && c.important.some((p) => c.protections(p).includes(x)))
  const year = addMonths(c.today, -12), of = (x: (typeof paths)[number]) => c.important.filter((p) => c.protections(p).includes(x))
  const make = (id: string, xs: typeof paths, build: (names: string, ws: Workload[], sole: boolean, short: string, called: string) => Pick<Draft, 'title' | 'consequence' | 'severity' | 'confidence' | 'question'>): Draft[] => {
    if (!xs.length) return []
    const parts = [...new Set(xs.flatMap(of))], ws = c.workloadsOf(parts)
    const sole = parts.some((p) => c.protections(p).filter((x) => paths.includes(x)).every((x) => xs.includes(x)))
    return [{ id, area: 'recovery', explain: 'dr-runbook-test', impact: c.ids(ws), ...build(list(xs.map((x) => c.copyName(x))), ws, sole, brief(xs.map((x) => c.copyName(x)), 'copies'), c.called(parts)), evidence: xs.map((x) => c.ev('protection', x.id, x.lastTested === 'never' ? `${c.copyName(x)} has never been used for a recovery test` : x.lastTested ? `${c.copyName(x)} was last tested ${onDay(x.lastTested)}` : `No test date recorded for ${c.copyName(x)}`)) }]
  }
  const what = (ws: Workload[]) => list(ws.map((w) => w.name)) || 'these systems'
  return [
    ...make('untested-recovery', paths.filter((x) => x.lastTested === 'never'), (_, ws, sole, short, called) => ({
      title: `Nobody has ever recovered ${called} from ${short}`, severity: 'medium', confidence: 'certain',
      consequence: `${sole ? `It is the only recorded way back for ${what(ws)}. ` : ''}Until a restore has been done for real, nobody knows whether the copies are complete, how long it takes, or which passwords and licence keys are missing. As things stand, the first real try would be during an outage.`,
    })),
    ...make('stale-test', paths.filter((x) => x.lastTested && x.lastTested !== 'never' && x.lastTested < year), (_, ws, __, short) => ({
      title: `The last recovery test of ${short} is more than a year old`, severity: 'medium', confidence: 'certain',
      consequence: `Servers, passwords, networks and people change in a year. A plan for ${what(ws)} that worked then may stop at a step nobody has looked at since.`,
    })),
    ...make('first-test', paths.filter((x) => !x.lastTested && isProposed(x)), (_, ws, __, short) => ({
      title: `${short} still ${/,| and /.test(short) ? 'have' : 'has'} to be tested`, severity: 'medium', confidence: 'certain',
      consequence: `The recovery times we show for ${what(ws)} are estimates until a first full test has produced real ones. Plan it as the last step of the project, not as an extra.`,
    })),
    ...make('test-unknown', paths.filter((x) => !x.lastTested && !isProposed(x)), (names, ws, _, short) => ({
      title: `We do not know when ${short} ${/,| and /.test(short) ? 'were' : 'was'} last tested`, severity: 'medium', confidence: 'ask',
      question: `When did you last recover ${what(ws)} from ${names}, how long did it take, and what went wrong?`,
      consequence: `The recovery times we show for ${what(ws)} are estimates until a test has produced real ones.`,
    })),
  ]
}

export function backupsAtHome(c: Ctx): Draft[] {
  const all = c.important.filter((p) => c.backups(p).length && !c.away(p).some(isBackup)), tapesOf = (p: Partition) => c.backups(p).filter(isCollected)
  return [...stayHome(c, all.filter((p) => !tapesOf(p).length)), ...seldomCollected(c, all.filter((p) => tapesOf(p).length && tapesOf(p).every((x) => x.offsiteEveryMin! > 1440)))]
}
/** Tapes with no word on where they are kept: perhaps safe, perhaps in the same fire. */
export const isLoose = (x: Protection) => (x.offline || x.kind === 'backup-tape') && !isCollected(x)
function stayHome(c: Ctx, parts: Partition[]): Draft[] {
  if (!parts.length) return []
  const xs = [...new Set(parts.flatMap((p) => c.backups(p)))], ws = c.workloadsOf(parts), site = c.siteOf(parts[0])!, what = list(ws.map((w) => w.name)) || 'the data', known = xs.every((x) => c.targetSite(x, parts[0]!))
  const loose = xs.filter(isLoose), fixed = xs.filter((x) => !loose.includes(x)), tapes = list(loose.map((x) => x.name))
  const doomed = c.vitalData(parts.filter((p) => !c.liveAway(p).length && c.backups(p).every((x) => fixed.includes(x))))
  // When other tapes are known to go out, the question is only whether these go with them.
  const others = c.env.protections.filter((x) => isCollected(x) && c.coveredBy(x).some((p) => c.siteOf(p)?.id === site.id))
  if (!fixed.length && others.length) return [{
    id: 'backups-at-home', area: 'recovery', explain: 'backup-321', impact: c.ids(ws), severity: c.vitalData(parts).length ? 'medium' : 'low', confidence: 'ask',
    title: `We do not know if the tapes from ${brief(loose.map((x) => x.name), 'backups')} go out with the others`, question: `When the tapes from ${list(others.map((x) => x.name))} are collected, do the ones from ${tapes} go with them?`,
    consequence: `If they stay in the library, a fire at ${site.name} takes ${list(parts.map((p) => p.name))} and every backup of ${parts.length > 1 ? 'them' : 'it'}, and ${parts.length > 1 ? 'they have' : 'it has'} to be built again before ${what} can be used.`,
    evidence: xs.map((x) => c.ev('protection', x.id, `Nothing was said about where the tapes of ${x.name} are kept`)),
  }]
  return [{
    id: 'backups-at-home', area: 'recovery', explain: 'backup-321', impact: c.ids(ws), severity: doomed.length ? 'high' : 'medium', confidence: loose.length || !known ? 'ask' : 'likely',
    title: !fixed.length ? `We do not know if the tapes from ${brief(loose.map((x) => x.name), 'backups')} ever leave ${site.name}` : loose.length ? `We know of no backup of ${c.called(parts)} outside ${site.name}` : `The backups of ${c.called(parts)} sit in the same building as the systems`,
    question: loose.length ? `Do the tapes leave ${site.name}? How often, where do they go, and who would bring them back at night?` : `Is there any copy of these backups outside ${site.name}?`,
    consequence: !fixed.length ? `If they stay beside the systems, one fire or flood takes both, and ${what} cannot be restored at all. If they leave once a week, a week of work goes with the building.`
      : `One fire, flood or burst pipe at ${site.name} takes the systems and ${list(fixed.map((x) => x.name))} together. ${loose.length ? `What is left then are the tapes from ${tapes}, if they were somewhere else that day.` : `There would be nothing left to restore ${what} from.`}`,
    evidence: xs.map((x) => c.ev('protection', x.id, `${x.name} writes to ${c.devices.get(x.toDeviceId ?? '')?.name ?? 'a place we do not know'}${known ? ` at ${site.name}` : ''}`)),
  }]
}
/** The tapes do leave, but the newest set outside can be a week old, plus the time since the save before it. */
function seldomCollected(c: Ctx, parts: Partition[]): Draft[] {
  if (!parts.length) return []
  const xs = [...new Set(parts.flatMap((p) => c.backups(p).filter(isCollected)))].sort((a, b) => b.offsiteEveryMin! - a.offsiteEveryMin!), slow = xs[0]!, site = c.siteOf(parts[0])!, bare = parts.filter((p) => !c.liveAway(p).length), every = slow.everyMin ?? slow.rpoMin
  const cost = every ? `up to ${minutes(slow.offsiteEveryMin! + every)}` : `more than ${minutes(slow.offsiteEveryMin!)}`, ws = c.workloadsOf(parts), which = (l: Partition[]) => list(c.workloadsOf(l).map((w) => w.name)) || list(l.map((p) => p.name)), safe = parts.filter((p) => !bare.includes(p))
  return [{
    id: 'backups-at-home:collected', area: 'recovery', explain: 'backup-321', impact: c.ids(bare.length ? c.workloadsOf(bare) : ws), severity: bare.length ? 'medium' : 'low', confidence: 'certain',
    title: `The tapes leave ${site.name} ${often(slow.offsiteEveryMin!)}${bare.length ? `, so a fire there could cost ${cost} of work` : ', and the newest ones wait in the building until then'}`,
    consequence: bare.length ? `The newest cartridges are in the library when it happens. ${which(bare)} would start again from the last set that was collected, and everything entered since then has to be typed in again or is gone.${safe.length ? ` ${which(safe)} ${verb(c.workloadsOf(safe).map((w) => w.id), 'has', 'have')} a live copy elsewhere and would lose less.` : ''}`
      : `${which(parts)} ${verb(c.ids(ws), 'has', 'have')} a live copy elsewhere, so a fire alone costs little. If that copy is damaged as well, the way back is a tape that can be ${cost.replace('up to ', '')} old.`,
    evidence: xs.map((x) => c.ev('protection', x.id, `${x.name}: cartridges are collected ${often(x.offsiteEveryMin!)}`)),
  }]
}

export function noBackupRecord(c: Ctx): Draft[] {
  const none = c.important.filter((p) => !c.backups(p).length), host = none.filter((p) => virtualTape(c, p)), parts = none.filter((p) => !host.includes(p))
  if (!c.important.length) {
    if (!c.env.devices.length || c.env.protections.length) return []
    return [{
      id: 'no-backup', area: 'recovery', severity: 'medium', confidence: 'ask', impact: [], explain: 'backup-321', title: 'Nothing we were given says how the data is protected',
      question: 'How is the data on this equipment backed up, where are the copies kept, and when was one last restored?',
      consequence: 'We cannot say what a failure would cost until we know which copies exist and what runs on these machines.',
      evidence: c.env.sites.map((s) => c.ev('site', s.id, `${c.env.devices.filter((d) => d.siteId === s.id).length} machines listed at ${s.name}, no backup mentioned`)),
    }]
  }
  return [...unrecorded(c, parts), ...onVirtualTape(c, host)]
}
function unrecorded(c: Ctx, parts: Partition[]): Draft[] {
  if (!parts.length) return []
  const ws = c.workloadsOf(parts), names = list(parts.map((p) => p.name)), other = [...new Set(parts.flatMap((p) => c.protections(p).filter((x) => isComputeHa(x) || isContinuous(x)).map((x) => x.name)))], snaps = parts.some((p) => c.protections(p).some(isSnapshot))
  return [{
    id: 'no-backup', area: 'recovery', severity: c.vitalData(parts).length ? 'high' : 'medium', confidence: 'ask', impact: c.ids(ws), explain: 'backup-321',
    title: `We have no record of a backup for ${brief(parts.map((p) => p.name), 'systems')}`,
    question: `How ${verb(parts.map((p) => p.id), 'is', 'are')} ${names} backed up, how often, and where do the copies live?`,
    consequence: `${other.length ? `${list(other)} ${verb(other, 'keeps', 'keep')} ${parts.length > 1 ? 'them' : 'it'} running after a hardware failure, but cannot bring back a deleted table or an encrypted disk. ` : ''}${snaps ? 'The snapshots on record sit in the same array as the data, so they go when it goes. ' : ''}If there is no backup, one mistake or one attack could end ${list(ws.map((w) => w.name)) || names} for good.`,
    evidence: parts.map((p) => c.ev('partition', p.id, `No backup recorded for ${p.name}`)),
  }]
}

/** Where a mainframe keeps its backups: a virtual tape system, at the same site if there is one. */
export function virtualTape(c: Ctx, p: Partition) {
  const all = p.osId === 'ibm-zos' ? c.env.devices.filter((d) => c.is(d, 'virtual-tape')) : []
  return all.find((d) => d.siteId === c.siteOf(p)?.id) ?? all[0]
}
function onVirtualTape(c: Ctx, parts: Partition[]): Draft[] {
  if (!parts.length) return []
  const ws = c.workloadsOf(parts), names = list(parts.map((p) => p.name)), box = virtualTape(c, parts[0]!)!, locked = lockedReach(c, parts)
  return [{
    id: 'no-backup:mainframe', area: 'recovery', severity: 'medium', confidence: 'ask', impact: c.ids(ws), explain: 'backup-321', title: `We do not know what ${brief(parts.map((p) => p.name), 'systems')} ${verb(parts.map((p) => p.id), 'writes', 'write')} to ${box.name}`,
    question: `Which backups of ${names} are on ${box.name}: full volumes, database image copies, logs? How often are they written, and how long are they kept?`,
    consequence: `${box.name} can hold everything needed to go back to last night, or only reports and archives. Mirrors repeat a mistake or an attack within seconds. ${locked ? `${list(locked.names)} ${verb(locked.names, 'reaches', 'reach')} back ${count(locked.days, 'day')}, and for anything found later` : `For ${list(ws.map((w) => w.name)) || names}`} the backups on it are the way back.`,
    evidence: [c.ev('device', box.id, `${box.name} is a ${c.model(box)}`), ...parts.map((p) => c.ev('partition', p.id, `No backup recorded for ${p.name}`))],
  }]
}
