import type { Device, Protection } from '@/model/environment'
import type { Answer, Case } from './drills-plan'
import { hosts, roomFor, type Room } from './drills-place'
import { isProtectedFromAdmin, isSnapshot, isUnsureTape, targetOf } from './drills-protection'
import { STEPS } from './drills-steps'
import type { RecoveryStep } from './drills-types'
import type { World } from './drills-world'
import { transfer } from './flows-rates'
import { list } from './flows-text'
import type { Range } from './flows-types'
import { siteDistanceKm } from './graph'

/** Going back to an earlier copy: whether it survived, whether it is clean, and what it takes to use it. */

const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`

type Verdict = { no: string } | { gaps: string[]; assumptions: string[]; needs: string[] }

/** Is there a copy that still exists and can be trusted? */
function survives(c: Case, p: Protection): Verdict {
  const { w, part } = c, t = targetOf(w.env, p, part, w.catalog), gaps: string[] = [], assumptions: string[] = []
  const at = t.device, tape = p.kind === 'backup-tape', offsite = p.toSiteId && p.toSiteId !== c.host?.siteId ? w.site(p.toSiteId) : undefined
  if (tape) {
    // Cartridges outlive the library. What matters is the building they are in.
    const home = at ? w.site(at.siteId) : w.site(c.host?.siteId)
    if (offsite) { if (w.lostSites.has(offsite.id)) return { no: `The cartridges are at ${offsite.name}, which is lost.` } }
    else if (home && w.lostSites.has(home.id)) {
      if (p.offsiteEveryMin) assumptions.push(`Goes back to the last cartridges that left ${home.name}. The newer ones were in the building.`)
      else if (!p.offline) return { no: `As far as we know the cartridges were at ${home.name}, and are lost with it.` }
      else assumptions.push(`Assumes that recent cartridges are kept away from ${home.name}. That is not recorded, and if they were in the building there is nothing to restore.`)
    }
  } else if (at && w.broken(at.id)) return { no: `The copy is on ${at.name}, which ${w.fate(at.id)}.` }
  else if (t.site && w.lostSites.has(t.site.id)) return { no: `The copy is at ${t.site.name}, which is lost.` }
  else if (!at && !t.site && p.kind !== 'backup-cloud' && w.lostSites.size) return { no: 'Where the copy is kept is not recorded, so it cannot be counted on after losing a building.' }

  if (w.dwellDays !== undefined) {
    if (isUnsureTape(p, w.category(at?.id ?? ''))) return { no: 'A tape inside the drive or library can be overwritten by an attacker with administrator rights. One on a shelf cannot, but nobody has told us whether there is one, or how old it is.' }
    if (!isProtectedFromAdmin(p)) return { no: 'It is online and not locked, so an attacker with administrator rights can delete it.' }
    if (p.retentionDays !== undefined && p.retentionDays <= w.dwellDays) return { no: `Copies are kept for ${days(p.retentionDays)}, and the attacker was inside for ${w.dwellDays}. Every copy still held may already be infected.` }
    if (p.retentionDays === undefined) gaps.push(`How long ${w.label(p)} keeps its copies is not recorded. A clean one exists only if they are kept for more than ${days(w.dwellDays)}.`)
    assumptions.push('Treats only copies made before the attacker got in as clean. Newer ones may hold usable data, but each has to be examined first.')
  }
  return { gaps, assumptions, needs: [] }
}

/** Work lost by going back to the copy. */
function loss(w: World, p: Protection, home?: string): { rpo: Range | null; needs: string[] } {
  // After losing the building, the newest copy left is the one that was collected last, and it was already a cycle old.
  const collected = p.kind === 'backup-tape' && !p.toSiteId && home && w.lostSites.has(home) ? p.offsiteEveryMin ?? 0 : 0
  const every = p.everyMin ?? p.rpoMin, window = every === undefined ? undefined : every + collected, back = (w.dwellDays ?? 0) * 1440
  return window === undefined ? { rpo: null, needs: [`How often ${w.label(p)} runs`] } : { rpo: { min: 0, max: back + window }, needs: [] } // a newer copy may turn out to be clean
}

export function planCopy(c: Case, p: Protection): Answer {
  const { w, part, host } = c, ok = survives(c, p)
  if ('no' in ok) return ok
  const attack = w.dwellDays !== undefined, first = attack ? [STEPS.investigate(), STEPS.rebuild()] : c.corrupt ? [STEPS.findCopy()] : [STEPS.decide(p.automated)]
  // Going back in time throws work away, so it only makes sense when the live data is gone or damaged, or the server is.
  if (!c.corrupt && c.h.why !== 'host' && c.h.why !== 'storage') return { no: 'The live data is intact, so going back to an older copy would lose work for nothing.' }
  if (!c.corrupt && c.h.why === 'host' && w.dead.get(part.deviceId) === 'power' && c.stores.every((d) => w.dead.get(w.broken(d.id)?.id ?? d.id) !== 'failed')) return { no: 'Nothing is destroyed. The data is back when the power is, so an older copy would lose work for nothing.' }
  const lost = loss(w, p, host?.siteId), base = { part, protection: p, quick: false, rpo: lost.rpo, assumptions: ok.assumptions }

  if (isSnapshot(p)) {
    if (!c.corrupt && c.storesUp) return { no: 'It is a copy of data that is still intact. What is missing is a server.' }
    const holder = targetOf(w.env, p, part, w.catalog).device
    const on = c.hostUp && host ? { device: host, fit: { fits: true as const, gaps: [] } } : hosts(w, part, { siteId: holder?.siteId })[0]
    if (!on) return { no: `No working server on record can run ${part.name}.` }
    return { plan: { ...base, via: w.label(p), target: on.device, placed: true, timeKnown: true, fits: on.fit.fits, gaps: [...ok.gaps, ...on.fit.gaps], needs: lost.needs, steps: [...first, STEPS.snapBack(), STEPS.testRestored()] } }
  }

  // Backups have to be moved onto something: the same server if it works, otherwise another.
  const tb = part.storage.length && part.storage.every((s) => s.usableTB !== undefined) ? part.storage.reduce((n, s) => n + s.usableTB!, 0) : null
  const target = targetOf(w.env, p, part, w.catalog), near = hosts(w, part, { siteId: w.alive(target.device?.id) ? target.device!.siteId : undefined })
  // Nobody at a cloud provider loads a client's cartridges.
  const others = p.kind === 'backup-tape' ? near.filter((x) => !inCloud(w, x.device)) : near
  if (!others.length && near.length && !c.hostUp) return { no: `The only server left to restore onto is ${near[0]!.device.name}, in the cloud. Cartridges cannot be loaded there. That takes a copy in cloud or object storage.` }
  const options = [...(c.hostUp && host ? [{ device: host, fit: { fits: true as const, gaps: [] as string[] } }] : []), ...others].map((x) => { let room: Room | undefined; return { ...x, get room() { return (room ??= roomFor(w, x.device, tb, part)) } } }) // looked at in order, and most are never needed
  // The client's own server without an array is a better start than one that is too small.
  const big = options.filter((x) => x.fit.fits !== false), at = (state: string) => big.find((x) => x.room.state === state)
  const best = at('ok') ?? at('unknown') ?? big[0] ?? options.find((x) => x.room.state === 'ok') ?? options.find((x) => x.room.state === 'unknown') ?? options[0]
  const known = { via: w.label(p), gaps: [...ok.gaps], needs: [...lost.needs] }
  if (!best) {
    return { plan: { ...base, ...known, placed: false, timeKnown: false, fits: false, gaps: [...known.gaps, `No working server on record can run ${part.name}, so there is nothing to restore onto.`], needs: [...known.needs, 'How soon a replacement server could be in place'], steps: first } }
  }
  const on = best.device, moved = on.id !== part.deviceId, steps: RecoveryStep[] = [...first]
  const gaps = [...known.gaps, ...best.fit.gaps, ...best.room.gaps]
  const reader = p.kind === 'backup-tape' ? tapeAt(w, p, on, target.device, steps, gaps) : target.device
  if (moved) steps.push(STEPS.prepare(part, on.name))
  const place = best.room.device?.id ?? on.id, landing = part.storage.length && !part.storage.some((s) => s.deviceId === place) ? { ...part, storage: [{ deviceId: place, via: 'internal' as const, ...(tb === null ? {} : { usableTB: tb }) }] } : part
  const t = transfer(w.env, w.catalog, w.after, reader === target.device ? p : { ...p, toDeviceId: reader?.id }, [landing], on.id, target.device), needs = [...known.needs, ...t.needs]
  const unread = p.kind === 'backup-tape' && !reader
  if (t.minutes) steps.push({ title: `Data is restored from ${p.kind === 'backup-tape' ? 'tape' : p.kind === 'backup-cloud' ? 'cloud' : 'backup'}`, minutes: t.minutes, basis: t.slowest!.basis, detail: `Set by ${t.slowest!.name}.${t.unknown.length && !unread ? ` The speed of ${list(t.unknown)} is not recorded, so it may take longer.` : ''}` })
  steps.push(STEPS.testRestored())
  if (moved && on.siteId !== host?.siteId) steps.push(STEPS.redirect(w.site(on.siteId)?.name ?? on.name, p.automated))
  if (best.room.state === 'none') needs.push(`How soon storage with enough room could be in place for ${on.name}`)
  return { plan: { ...base, ...known, target: on, placed: best.room.state !== 'none', timeKnown: !!t.minutes && best.room.state !== 'none', atLeast: unread || !!t.unknown.length, fits: best.room.state === 'none' ? false : best.fit.fits === true && best.room.state === 'unknown' ? 'unknown' : best.fit.fits, gaps, needs, assumptions: [...ok.assumptions, ...(unread ? t.notes.filter((x) => !/^The speed of/.test(x)) : t.notes)], steps } }
}

const inCloud = (w: World, d: Device) => w.siteOf(d.id)?.kind === 'cloud' || w.category(d.id) === 'cloud-compute'

/** Cartridges need a drive where the restore happens. Returns the library that would read them. */
function tapeAt(w: World, p: Protection, on: Device, library: Device | undefined, steps: RecoveryStep[], gaps: string[]): Device | undefined {
  const from = w.site(p.toSiteId) ?? w.site(library?.siteId), to = w.site(on.siteId)
  // Virtual tape has no drive that takes a cartridge. It only helps when the save was written to virtual tape.
  const kinds = w.category(library?.id ?? '') === 'virtual-tape' ? ['tape-library', 'virtual-tape'] : ['tape-library']
  const drives = w.env.devices.filter((d) => w.alive(d.id) && d.siteId === on.siteId && kinds.includes(w.category(d.id) ?? ''))
  if (from && to && from.id !== to.id) steps.push(STEPS.media(siteDistanceKm(from, to), to.name))
  if (!drives.length) gaps.push(`No working tape drive is recorded at ${to?.name ?? on.name}. One that can read these cartridges is needed first, and the time to get it is not included.`)
  else if (library && !w.alive(library.id)) gaps.push(`${library.name} is out, so the cartridges would be read by ${list(drives.map((d) => d.name))}. Check that it can read them.`)
  return library && drives.includes(library) ? library : drives[0]
}
