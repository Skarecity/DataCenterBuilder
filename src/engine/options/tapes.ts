import type { Protection } from '@/model/environment'
import { virtualTape } from '../findings/backups'
import { isCollected, type Ctx } from '../findings/context'
import { lockedReach } from '../findings/cyber'
import { count, list, minutes, often, verb } from '../findings/text'
import { recoverySiteOf, SNAP } from './place'
import type { Proposal } from './types'
import { few, names, what } from './words'

/** Tape, real and virtual: cartridges on their way out of the building, and mainframe backups that need no cartridge. */

/** Tapes that do leave the building, but not every day. */
const seldomSent = (c: Ctx) => c.env.protections.filter((x) => isCollected(x) && x.offsiteEveryMin! > 1440 && c.important.some((p) => c.protections(p).includes(x)))
function sendOften(c: Ctx, xs: Protection[]): Proposal[] {
  const slow = [...xs].sort((a, b) => b.offsiteEveryMin! - a.offsiteEveryMin!)[0]!, every = slow.everyMin ?? 1440, home = c.siteOf(c.important.find((p) => c.protections(p).includes(slow)))?.name ?? 'the building'
  return [{
    id: 'tape-offsite', area: 'recovery', effort: 'days', vendorNeutral: true, products: [], title: `Send the tapes out every working day instead of ${often(slow.offsiteEveryMin!)}`,
    pitch: `The tapes from ${names(xs)} already leave ${home}, so the contract and the routine exist. With a daily collection, the newest set outside is at most ${minutes(every + 1440)} old, where today it can be ${minutes(every + slow.offsiteEveryMin!)}.`,
    gains: ['Nothing to buy and nothing to install.', 'It stays the one copy that no password, no software fault and no attacker can touch.'],
    tradeoffs: ['Couriers charge for each trip, so the cost of collection goes up.', 'A tape that is away has to be fetched before anything on it can be restored. Keep the newest set in the library as well, or write two.', 'More tapes are on the move, so more cartridges are needed, and all of them have to be encrypted.', 'It does not make a restore faster. Up to two days of work is still lost after a fire.'],
    prerequisites: [{ text: 'The vaulting company, or someone on your staff, can collect every working day.', met: 'unknown' }], disruption: 'None.', alternatives: [{ id: 'object-storage-copy' }, { id: 'backup-platform' }],
    build(b) { for (const x of xs) b.change('protections', x.id, { offsiteEveryMin: 1440 }, { offsiteEveryMin: 'One collection each working day.' }) },
  }]
}

/** A mainframe with virtual tape has the place for its backups already. What is missing is knowing, or making sure, that they are there. */
function onVirtualTape(c: Ctx): Proposal[] {
  const parts = c.important.filter((p) => !c.backups(p).length && virtualTape(c, p)), box = parts[0] && virtualTape(c, parts[0])
  if (!box) return []
  const twin = c.env.devices.find((d) => d.siteId !== box.siteId && c.is(d, 'virtual-tape')), there = twin && c.siteOf(twin)!.name, locked = lockedReach(c, parts)
  return [{
    id: 'virtual-tape-backup', area: 'recovery', effort: 'weeks', vendorNeutral: false, products: [...new Set([box.productId, twin?.productId].filter((x): x is string => !!x))], title: `Write a full backup of ${few(parts, 'systems')} to ${box.name} every night`,
    pitch: `Volume dumps and database image copies go to ${box.name}${there ? `, which passes them on to ${there}` : ''}. If this is what happens already, it only has to be written down here.`,
    gains: [locked ? `${what(c, parts)} can go back further than the ${count(locked.days, 'day')} that ${list(locked.names)} ${verb(locked.names, 'keeps', 'keep')}, for a mistake that is found late.` : `${what(c, parts)} can go back to last night after a mistake that the mirror has copied.`, 'It uses equipment you own.', ...(there ? ['The copies are in two buildings without anyone carrying a tape.'] : [])],
    tradeoffs: [...(locked ? [`${list(locked.names)} already ${verb(locked.names, 'covers', 'cover')} what is found within ${count(locked.days, 'day')}, and more recently than a nightly backup does. This is for the rest.`] : []), 'The batch window has to have room for it, or the copies are made from a snapshot, which takes space on the disks.', 'Virtual tape is online. An administrator can delete what is on it, unless retention is enforced there as well.', 'Going back to a nightly copy loses the work since then, unless the database logs are kept and applied.'],
    prerequisites: [{ text: `${box.name} has room for a month of nightly copies.`, met: 'unknown' }], disruption: 'None for users. The first full copies are spread over several nights.', alternatives: ['Physical tape behind the virtual tape system, for a copy that no network can reach'],
    build(b) { b.addProtection({ name: b.freeName('Nightly backup to virtual tape'), kind: 'backup-vtl', scope: { partitionIds: b.parts(parts.map((p) => p.id)).map((p) => p.id) }, toDeviceId: box.id, toSiteId: twin?.siteId ?? box.siteId, everyMin: 1440, retentionDays: SNAP.retentionDays, why: { everyMin: 'Once a night.', retentionDays: 'Longer than most mistakes take to be noticed.' } }) },
  }]
}

function tape(c: Ctx): Proposal[] {
  const seldom = seldomSent(c)
  if (seldom.length) return sendOften(c, seldom)
  const tapes = c.env.protections.filter((x) => (x.kind === 'backup-tape' || x.kind === 'backup-vtl') && !isCollected(x) && c.important.some((p) => c.protections(p).includes(x) && !c.away(p).includes(x))), covered = c.important.filter((p) => tapes.some((x) => c.protections(p).includes(x))), bare = c.important.filter((p) => !c.backups(p).length && !virtualTape(c, p)), parts = tapes.length ? covered : bare, home = c.siteOf(parts[0])
  if (!home || (!tapes.length && c.env.devices.some((d) => c.is(d, 'tape-library') && d.siteId !== home.id))) return []
  const other = recoverySiteOf(c, home.id), library = c.devices.get(tapes[0]?.toDeviceId ?? ''), there = other?.name ?? 'an outside vault', reads = tapes.length && tapes.every((x) => x.kind === 'backup-vtl') ? ['tape-library', 'virtual-tape'] : ['tape-library'], // a cartridge needs a drive
    needs = tapes.length ? !!other && !c.env.devices.some((d) => d.siteId === other.id && c.is(d, ...reads)) : true
  const drive = library && c.is(library, 'tape-library') && library.productId ? library.productId : 'ibm-ts4300'
  return [{
    id: 'tape-offsite', area: 'recovery', effort: tapes.length ? 'days' : 'weeks', vendorNeutral: true, products: [drive], title: tapes.length ? `Send the tapes to ${there} every working day` : `Write ${few(parts, 'systems')} to tape, and keep the tapes at ${there}`,
    pitch: tapes.length ? `${names(tapes)} already ${verb(tapes.map((x) => x.id), 'makes', 'make')} the copies. Taking a second set to ${there} each day means one event cannot take the systems and the tapes together.${needs ? ` A small library there can read them on the day.` : ''}` : `A cartridge on a shelf cannot be reached by any network. Kept at ${there}, it is also out of reach of a fire at ${home.name}.`,
    gains: ['It is the one copy that no password, no software fault and no attacker can touch.', 'Copies can be kept for years at little cost.'],
    tradeoffs: ['It depends on people. A set that was not collected, or cannot be found, is as good as none.', 'Restoring from tape is the slowest way back, and up to a day of work is lost.', 'Tapes leave the building, so they have to be encrypted, and the keys have to be somewhere else.', ...(tapes.length ? ['Writing every tape twice takes drive time each night.'] : []), ...(needs ? ['The library has to stay close in generation to the tapes, and needs a test each year like everything else.'] : [])],
    prerequisites: [{ text: 'The tapes are encrypted, and the keys can be reached without the main site.', met: library?.config.encrypted ?? 'unknown' }, ...(other ? [] : [{ text: 'A vaulting service or a second building is chosen.', met: false as const }])], disruption: 'None.', alternatives: [{ id: 'object-storage-copy' }, { id: 'backup-platform' }],
    build(b) {
      const site = other ? other.id : b.env.sites.find((s) => s.name === 'Off-site tape vault')?.id ?? b.addSite({ name: 'Off-site tape vault', role: 'backup', kind: 'colo' })
      if (!b.site(site)) return
      const add = (at: string) => { const id = b.addDevice({ name: b.freeName(`TAPE-${at === home.id ? 'LIBRARY' : 'DR'}`), siteId: at, productId: drive, category: 'tape-library', config: { drivesInstalled: 2, encrypted: true }, why: { drivesInstalled: 'Two, so that one can fail.' } }); b.attachSan(id, false); return id }
      const reader = () => (other && !b.env.devices.some((d) => d.siteId === other.id && b.c.is(d, ...reads)) ? add(other.id) : undefined)
      if (tapes.length) { // the first set stays in the library, so an everyday restore is as quick as before
        for (const x of tapes) b.addProtection({ name: b.freeName(`${x.name}, second set`), kind: 'backup-tape', ...(x.productId ? { productId: x.productId } : {}), scope: x.scope, ...(x.toDeviceId ? { toDeviceId: x.toDeviceId } : {}), toSiteId: site, everyMin: x.everyMin ?? 1440, retentionDays: Math.max(SNAP.retentionDays, x.retentionDays ?? 0), offline: true, why: { toSiteId: 'A set leaves the building every working day.' } })
        reader(); return
      }
      const at = b.env.devices.find((d) => d.siteId === home.id && b.c.is(d, 'tape-library'))?.id ?? add(home.id)
      reader()
      b.addProtection({ name: b.freeName('Nightly save to tape'), kind: 'backup-tape', scope: { partitionIds: b.parts(parts.map((p) => p.id)).map((p) => p.id) }, toDeviceId: at, toSiteId: site, everyMin: 1440, retentionDays: 90, offline: true, why: { everyMin: 'Once a night.', retentionDays: 'Tapes are cheap to keep, so keep them longer than anything else.' } })
    },
  }]
}

export const tapes = (c: Ctx): Proposal[] => [...tape(c), ...onVirtualTape(c)]
