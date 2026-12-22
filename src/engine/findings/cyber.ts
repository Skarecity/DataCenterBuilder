import type { Device, Partition } from '@/model/environment'
import { isBackup, isProtectedFromAdmin, isSnapshot, isUnsureTape } from '../drills-protection'
import { CLEAN_ROOM, DETECTION, DWELL_DAYS, type Ctx } from './context'
import { brief, count, either, list } from './text'
import type { Draft } from './types'

/** What an intruder with an administrator password could destroy, and what would be left. */

/** Locked copies taken often enough to go back to. A weekly tape is locked too, but it is a last resort. */
export const lockedOnline = (c: Ctx, p: Partition) => c.locked(p).filter((x) => x.immutable || x.kind === 'immutable-snapshot' || x.kind === 'vault')
const byStorage = (c: Ctx, p: Partition) => c.storageOf(p)[0]

export type LockAbility = 'can' | 'cannot' | 'unknown'
/** Could the array a partition lives on lock its own copies? */
export function lockAbility(c: Ctx, d: Device | undefined): LockAbility {
  const can = d && c.isStorage(d) ? c.can(d.productId, 'immutable-copy') : undefined
  return can === undefined ? 'unknown' : can === 'no' ? 'cannot' : 'can'
}

export function noLockedCopy(c: Ctx): Draft[] {
  const bare = c.important.filter((p) => !lockedOnline(c, p).length)
  return (['cannot', 'can', 'unknown'] as const).flatMap((group) => {
    const parts = bare.filter((p) => lockAbility(c, byStorage(c, p)) === group)
    if (!parts.length) return []
    const ws = c.workloadsOf(parts), called = (l: Partition[]) => list(c.workloadsOf(l).map((w) => w.name)) || list(l.map((p) => p.name)), what = called(parts), arrays = [...new Set(parts.map((p) => byStorage(c, p)).filter((d): d is Device => !!d))]
    const of = (p: Partition) => c.protections(p).filter((x) => isBackup(x) || isSnapshot(x)), copies = [...new Set(parts.flatMap(of))], safe = copies.filter(isProtectedFromAdmin), unsure = copies.filter((x) => isUnsureTape(x, c.category(c.env.devices.find((d) => d.id === x.toDeviceId)))), open = copies.filter((x) => !safe.includes(x) && !unsure.includes(x))
    const silent = parts.filter((p) => !of(p).length), wiped = parts.filter((p) => of(p).length && !c.locked(p).length), taped = wiped.filter((p) => of(p).some((x) => unsure.includes(x))), exposed = wiped.filter((p) => !taped.includes(p))
    // Name only what an administrator can reach. Saying that an offline tape can be deleted would be wrong, and would frighten for nothing.
    const last = [
      open.length ? `${list(open.map((x) => x.name))} can be deleted with the same rights${!exposed.length ? '' : safe.length ? `, and with ${open.length > 1 ? 'them' : 'it'} the only copies of ${list(exposed.map((p) => p.name))}` : `, so nothing would be left to restore ${called(exposed)} from`}.` : '',
      taped.length ? `${called(taped)} would depend on an older cartridge from ${list(unsure.map((x) => x.name))}. A tape inside the drive or library can be overwritten with the same rights, one on a shelf cannot, and nobody has told us which they are.` : '',
      safe.length ? `The offline copy made by ${list(safe.map((x) => x.name))} would survive, and everything entered since it was made would not. Restoring from it takes hours or days, where a locked copy on the array itself is minutes away.` : '',
      silent.length ? `We have no record of any ${copies.length ? 'copy' : 'other copy'} of ${either(silent.map((p) => p.name))}.` : '',
    ].filter(Boolean).join(' ')
    return [{
      id: `no-locked-copy:${group}`, area: 'cyber', explain: 'safeguarded-copy', impact: c.ids(ws), severity: c.vitalData(wiped).length ? 'high' : 'medium',
      confidence: silent.length === parts.length ? 'ask' : 'likely',
      title: group === 'can' ? `${brief(arrays.map((d) => d.name))} can keep copies that nobody can delete, and we see no sign that ${arrays.length > 1 ? 'they do' : 'it does'}`
        : group === 'cannot' ? `${brief(arrays.map((d) => d.name))} cannot make copies that an administrator is unable to delete` : `We do not know of any copy of ${c.called(parts)} that an attacker could not delete`,
      question: `Is there a copy of ${what} that even your own administrators cannot delete, and how old would it be on a bad day?`,
      consequence: `Attackers who get in usually go for the backups first, using an administrator's password. ${last}`,
      evidence: [
        ...arrays.map((d) => c.ev('device', d.id, group === 'can' ? `${d.name} (${c.model(d)}) offers locked copies` : group === 'cannot' ? `${d.name} (${c.model(d)}) has no such feature in our library` : `We do not know what ${d.name} can do`)),
        ...parts.map((p) => c.ev('partition', p.id, `No locked copy recorded for ${p.name}`)),
        ...copies.map((x) => c.ev('protection', x.id, x.offline ? `${x.name} is offline, so an attacker cannot reach it` : unsure.includes(x) ? `Nobody has told us where the older cartridges of ${x.name} are kept` : `${x.name} is not recorded as locked`)),
      ],
    }]
  })
}

/** How many days back the locked copies of these systems reach, when every one of them has some and says so. */
export function lockedReach(c: Ctx, parts: Partition[]): { names: string[]; days: number } | undefined {
  const each = parts.map((p) => lockedOnline(c, p).filter((x) => x.retentionDays !== undefined))
  if (!each.length || each.some((l) => !l.length)) return undefined
  return { names: [...new Set(each.flat().map((x) => x.name))], days: Math.min(...each.map((l) => Math.max(...l.map((x) => x.retentionDays!)))) }
}

export function shortRetention(c: Ctx): Draft[] {
  const parts = c.important.filter((p) => { const l = c.locked(p); return lockedOnline(c, p).length > 0 && l.every((x) => x.retentionDays !== undefined && x.retentionDays <= DWELL_DAYS) })
  const xs = [...new Set(parts.flatMap((p) => c.locked(p)))]
  if (!xs.length) return []
  const ws = c.workloadsOf(parts), longest = Math.max(...xs.map((x) => x.retentionDays!))
  return [{
    id: 'short-retention', area: 'cyber', explain: 'ransomware-timeline', impact: c.ids(ws), severity: c.isVital(ws) ? 'medium' : 'low', confidence: 'certain',
    title: `The oldest locked copy of ${c.called(parts)} is ${count(longest, 'day')} old`,
    consequence: `Intruders often wait days or weeks before they strike. If they were inside for ${DWELL_DAYS} days, every locked copy would have been made after they arrived, and none could be trusted as it is.`,
    evidence: xs.map((x) => c.ev('protection', x.id, `${x.name} keeps copies for ${count(x.retentionDays!, 'day')}`)),
  }]
}

const MFA = /\bmfa\b|multi.?factor|two.?factor|\b2fa\b|\bduo\b|\bokta\b|ping.?id|authenticator|ibm-verify|entra|securid/i
export const hasMfa = (c: Ctx) => c.hasSoftware((p, text) => MFA.test(text) || (p?.category === 'security' && (p.capabilities ?? []).includes('mfa')))
export const hasDetection = (c: Ctx) => c.hasSoftware((p, text) => text.includes(DETECTION) || !!p && (p.capabilities ?? []).includes('ransomware-detection'))

export function mfaUnknown(c: Ctx): Draft[] {
  if (hasMfa(c) || !c.env.devices.length) return []
  const doors = [...c.env.devices.filter((d) => c.is(d, 'management-console')), ...c.env.devices.filter((d) => c.isStorage(d)), ...c.env.devices.filter((d) => c.isServer(d) && c.workloadsOn(d).length)].slice(0, 4), names = either(doors.map((d) => d.name))
  return [{
    id: 'mfa-unknown', area: 'cyber', severity: 'medium', confidence: 'ask', explain: 'zero-trust-segmentation', impact: c.ids(c.env.workloads),
    title: 'We do not know whether administrators need a second factor to sign in',
    question: `When an administrator signs in to ${names || 'a server'}, is a password enough?`,
    consequence: doors.length ? `If they do not, one stolen password for ${names} is enough to stop servers or delete volumes. Insurers now ask about this as well.` : 'If a password is enough, one stolen password opens everything. Insurers now ask about this as well.',
    evidence: doors.map((d) => c.ev('device', d.id, `Sign-in to ${d.name} was not described`)),
  }]
}

export function detectionUnknown(c: Ctx): Draft[] {
  if (hasDetection(c) || !c.important.length) return []
  const arrays = [...new Set(c.important.map((p) => byStorage(c, p)).filter((d): d is Device => !!d))]
  return [{
    id: 'detection-unknown', area: 'cyber', severity: 'low', confidence: 'ask', explain: 'inline-corruption-detection', impact: c.ids(c.workloadsOf(c.important)),
    title: 'We do not know what would raise the alarm while files are being encrypted',
    question: 'If something started encrypting data tonight, which system would notice, and whom would it call?',
    consequence: 'The earlier it is noticed, the less has to be restored and the newer the clean copy is.',
    evidence: arrays.map((d) => c.ev('device', d.id, `No detection recorded for the data on ${d.name}`)),
  }]
}

/** Owning software that can work with an isolated area is not the same as having one, so only a named one counts. */
export const hasCleanRoom = (c: Ctx) => c.hasSoftware((_, text) => text.includes(CLEAN_ROOM) || /clean.?room|cyber.?vault/i.test(text))

export function cleanRoom(c: Ctx): Draft[] {
  const parts = c.important.filter((p) => lockedOnline(c, p).length)
  if (!parts.length || hasCleanRoom(c)) return []
  const ws = c.workloadsOf(parts), xs = [...new Set(parts.flatMap((p) => lockedOnline(c, p)))]
  return [{
    id: 'clean-room', area: 'cyber', severity: c.isVital(ws) ? 'medium' : 'low', confidence: 'ask', explain: 'clean-room-recovery', impact: c.ids(ws),
    title: 'There are locked copies, but we know of no isolated place to open them',
    question: `Where would you open a copy of ${list(ws.map((w) => w.name)) || list(parts.map((p) => p.name))} to check that it is clean, without connecting it to the network the attacker is on?`,
    consequence: 'After an attack the hard part is knowing which copy is clean. Without a separate place to test, each check waits for equipment, or risks infecting the systems again.',
    evidence: xs.map((x) => c.ev('protection', x.id, `${x.name} is locked and could be opened in an isolated area`)),
  }]
}

export function notEncrypted(c: Ctx): Draft[] {
  const ds = c.env.devices.filter((d) => d.config.encrypted === false && (c.isStorage(d) || c.is(d, 'tape-library', 'virtual-tape', 'backup-appliance')))
  if (!ds.length) return []
  const names = ds.map((d) => d.name), ws = c.workloadsOf(ds.flatMap((d) => c.usersOf(d.id)))
  return [{
    id: 'not-encrypted', area: 'cyber', severity: 'medium', confidence: 'certain', impact: c.ids(ws), title: `Data on ${brief(names)} is not encrypted`,
    consequence: `A failed drive sent back to the manufacturer, or a lost cartridge, takes readable data with it. If personal or card data is on ${names.length > 1 ? 'them' : 'it'}, that can become a reportable breach.`,
    evidence: ds.map((d) => c.ev('device', d.id, `Encryption is recorded as off on ${d.name}`)),
  }]
}

export const cyber = { noLockedCopy, shortRetention, mfaUnknown, cleanRoom, notEncrypted, detectionUnknown }
