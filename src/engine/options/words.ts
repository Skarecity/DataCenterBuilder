import type { Device, Partition } from '@/model/environment'
import type { Ctx } from '../findings/context'
import { bestLevel, cannotRun, compareVersions, normalVersion } from '../findings/lifecycle'
import { brief, list, shortName, verb } from '../findings/text'
import type { Prerequisite } from './types'

/** Phrases that several proposals share. */

/** The applications, or the systems when no application is known. */
export const what = (c: Ctx, parts: Partition[]) => list(c.workloadsOf(parts).map((w) => w.name)) || list(parts.map((p) => p.name)) || 'your systems'
/** For titles: two by name, the rest as a number. */
export const few = (xs: { name: string }[], noun = 'machines') => brief(xs.map((x) => x.name), noun)
export const names = (xs: { name: string }[]) => list(xs.map((x) => x.name))
export const model = (c: Ctx, id: string | undefined) => shortName(c.catalog.nameOf(id)).replace(/^IBM (?=Power|Flash|DS8)/, '')
export const are = (xs: unknown[]) => (xs.length === 1 ? 'is' : 'are')
/** Said in place of a size that nobody can work out yet. */
export const unsized = (open: { name: string }[]) => `How large it has to be is still open, because we do not know how large ${few(open, 'systems')} ${are(open)}.`
/** "a Power S1122", "an E1180". */
export const an = (s: string) => `${/^[aeio]|^(FS|S|L|E|R|HMC)\d|^HMC|^HPE|^x86/i.test(s) && !/^(one|uni)/i.test(s) && !/^S[a-z]/.test(s) ? 'an' : 'a'} ${s}`

/**
 * Upgrades a machine forces, with what the applications are certified for. `stays`: the systems go on running where they
 * are today as well, so the new level has to suit that machine too.
 */
export function levelsFirst(c: Ctx, parts: Partition[], productId: string, stays = true): Prerequisite[] {
  const out: Prerequisite[] = [], groups = new Map<string, Partition[]>()
  for (const p of parts) if (cannotRun(c.catalog, p.osId, p.osVersion, productId)) { const k = `${p.osId}|${p.osVersion}`; groups.set(k, [...(groups.get(k) ?? []), p]) }
  for (const [k, ps] of groups) {
    const [os, from] = k.split('|') as [string, string], to = (stays ? bestLevel(c.catalog, os, [...ps.map((p) => c.hostOf(p)), productId], c.today, from, true) : bestLevel(c.catalog, os, productId, c.today, from))?.v.version
    if (!to) { out.push({ text: `${names([...new Set(ps.map((p) => c.hostOf(p)!))])} ${are([...new Set(ps.map((p) => p.deviceId))])} replaced too. No level of ${shortName(c.catalog.nameOf(os))} runs on both it and ${an(model(c, productId))}.`, met: false }); continue }
    out.push({ text: `${names(ps)} ${verb(ps.map((p) => p.id), 'moves', 'move')} from ${shortName(c.catalog.nameOf(os))} ${from} to ${to} first, because ${model(c, productId)} does not run ${from}.`, met: false })
    out.push(...certified(c, ps, os, to))
  }
  return out
}
/** A live copy runs its own operating system, which can be newer than the original. */
export function gapOf(c: Ctx, parts: Partition[], productId: string): Prerequisite[] {
  const stuck = parts.filter((p) => cannotRun(c.catalog, p.osId, p.osVersion, productId)), first = stuck[0], to = first && bestLevel(c.catalog, first.osId!, productId, c.today, first.osVersion)?.v.version
  return to ? [{ text: `The copy runs ${shortName(c.catalog.nameOf(first.osId))} ${to}, because ${model(c, productId)} does not run ${first.osVersion}, while ${names(stuck)} ${verb(stuck.map((p) => p.id), 'stays', 'stay')} at today's level. The software that copies has to support that difference.`, met: 'unknown' }] : []
}
/** What the catalog says an application needs from an operating system. */
export function certified(c: Ctx, parts: Partition[], osId: string, to?: string): Prerequisite[] {
  return [...new Map(c.workloadsOf(parts).flatMap((w): [string, Prerequisite][] => {
    const p = c.catalog.product(w.productId), rule = (p?.compat ?? []).find((x) => x.with === osId)
    if (!p) return [[w.name, { text: `The vendor of ${w.name} supports ${shortName(c.catalog.nameOf(osId))}${to ? ` ${to}` : ''}.`, met: 'unknown' }]]
    return [[w.name, { text: `${w.name} is certified for ${shortName(c.catalog.nameOf(osId))}${to ? ` ${to}` : ''}.${rule?.note ? ` Our library says: ${rule.note.split(/(?<=\.)\s/)[0]}` : ''}`, met: rule?.support === 'unsupported' ? false : 'unknown' }]]
  })).values()]
}

/** Free space for copies that cannot be deleted early. */
export function roomForCopies(arrays: Device[]): Prerequisite[] {
  return arrays.filter((d) => d.config.usableTB).map((d) => {
    const free = d.config.usableTB! - (d.config.usedTB ?? 0), need = Math.max(1, Math.round((d.config.usedTB ?? d.config.usableTB! / 2) * 0.15))
    return { text: `The copies need about ${need} TB on ${d.name} for changed data. It has ${Math.round(free)} TB free now.`, met: d.config.usedTB === undefined ? 'unknown' : free >= need }
  })
}
/** The lowest level a product asks for, when some partitions are below it. */
export function tooLow(c: Ctx, parts: Partition[], productId: string): { osId: string; from: string; min: string; parts: Partition[] }[] {
  const out = new Map<string, { osId: string; from: string; min: string; parts: Partition[] }>()
  for (const p of parts) {
    const min = /^\d+(?:\.\d+)?/.exec((c.catalog.product(productId)?.compat ?? []).find((x) => x.with === p.osId)?.minVersion ?? '')?.[0]
    if (!min || !p.osVersion || !/^v?\d/i.test(p.osVersion) || compareVersions(p.osVersion, min) >= 0) continue
    const k = `${p.osId}|${p.osVersion}`, had = out.get(k)
    if (had) had.parts.push(p); else out.set(k, { osId: p.osId!, from: normalVersion(p.osVersion), min, parts: [p] })
  }
  return [...out.values()]
}
export const lowFirst = (c: Ctx, parts: Partition[], productId: string): Prerequisite[] => tooLow(c, parts, productId).flatMap((x) => [
  { text: `${names(x.parts)} ${verb(x.parts.map((p) => p.id), 'moves', 'move')} from ${model(c, x.osId)} ${x.from} to ${x.min} or later first, because ${model(c, productId)} needs it.`, met: false as const }, ...certified(c, x.parts, x.osId),
])
