import type { Device, Partition } from '@/model/environment'
import { isBackup } from '../drills-protection'
import { DWELL_DAYS, type Ctx } from '../findings/context'
import { lockedOnline } from '../findings/cyber'
import { list, verb } from '../findings/text'
import type { Raised } from '../findings/types'
import { able, limitOf } from './landing'
import { dataOf, ensureCloudSite, ensureRecoverySite, lockCopies, lockName, recoverySiteOf, SNAP } from './place'
import { tapes } from './tapes'
import type { Proposal } from './types'
import { few, model, names, roomForCopies, what } from './words'

/** Copies to go back to: ones nobody can delete, ones kept elsewhere, ones out of reach of any network. */

const COS = 'ibm-cloud-object-storage'
export const holders = (c: Ctx, parts: Partition[]) => [...new Set(parts.map((p) => c.storageOf(p)[0]).filter((d): d is Device => !!d))]

function lockedSnapshots(c: Ctx): Proposal[] {
  const open = c.important.filter((p) => !lockedOnline(c, p).length), arrays = holders(c, open).filter((d) => able(c, c.product(d)?.id, 'immutable-copy'))
  if (!arrays.length) return []
  const parts = open.filter((p) => arrays.includes(c.storageOf(p)[0]!)), feature = [...new Set(arrays.map((d) => lockName(c, d)))], extra = arrays.some((d) => c.can(c.product(d)?.id, 'immutable-copy') === 'add-on')
  return [{
    id: 'immutable-snapshots', area: 'cyber', effort: 'days', vendorNeutral: arrays.every((d) => !/^ibm-/.test(d.productId ?? '')), products: [...new Set(arrays.map((d) => c.product(d)!.id))],
    title: `Turn on locked copies on ${few(arrays)}, which you already own`,
    pitch: `${names(arrays)} can take a copy every six hours that no administrator can change or delete for ${SNAP.retentionDays} days. The maker's name for it is ${list(feature)}. Nothing has to be bought before you start${extra ? ', apart from a licence or a setting that the maker has to confirm' : ''}.`,
    gains: [`An intruder with every password could stop ${what(c, parts)}, but could not take away the way back.`, 'Going back takes minutes once the right copy is known, because the data never leaves the array.', 'It also covers honest mistakes: yesterday evening is still there.'],
    tradeoffs: ['The space is really used. If the array fills up, you cannot delete these copies to make room, and neither can the maker\'s support desk in most cases.', `The copies sit in the same box as the data. Losing ${names(arrays)} or the building loses both.`, 'It does not say which copy is clean. Finding that out takes a separate place to open them, and time.', 'Databases need a short pause or a log to roll forward for a copy that opens cleanly. Test that before counting on it.'],
    prerequisites: [...roomForCopies(arrays), { text: `The software level on ${names(arrays)} supports it, and more than one person approves changes to the settings.`, met: 'unknown' }],
    disruption: 'None. It is set up while everything runs.', alternatives: [{ id: 'lock-backups' }, { id: 'object-storage-copy' }, { id: 'backup-platform' }],
    build(b) { for (const d of arrays) if (b.device(d.id)) lockCopies(b, d.id, lockName(b.c, b.device(d.id)!)) },
  }]
}

function longerRetention(c: Ctx): Proposal[] {
  const xs = c.env.protections.filter((x) => (x.immutable || x.kind === 'immutable-snapshot' || x.kind === 'vault') && x.retentionDays !== undefined && x.retentionDays <= DWELL_DAYS && c.important.some((p) => c.protections(p).includes(x))), arrays = [...new Set(xs.map((x) => c.devices.get(x.fromDeviceId ?? '')).filter((d): d is Device => !!d && c.isStorage(d)))]
  if (!xs.length) return []
  return [{
    id: 'extend-retention', area: 'cyber', effort: 'days', vendorNeutral: true, products: [], title: `Keep the locked copies for ${SNAP.retentionDays} days`,
    pitch: `Keeping ${names(xs)} for ${SNAP.retentionDays} days means at least one copy is older than an intruder who went unnoticed for three weeks.`, gains: ['One setting, no new equipment if the space is there.', 'Fewer, older copies cost little: keep every one for a week, then one a day.'],
    tradeoffs: ['Longer retention uses more space, and locked space cannot be taken back early.', `Going back ${SNAP.retentionDays} days also means losing that much work, unless newer data can be checked and brought forward.`],
    prerequisites: roomForCopies(arrays), disruption: 'None.', alternatives: [{ id: 'object-storage-copy' }],
    build(b) {
      for (const x of xs) b.change('protections', x.id, { retentionDays: SNAP.retentionDays }, { retentionDays: 'Longer than intruders usually stay hidden.' })
      for (const d of arrays) { const now = b.device(d.id); if (now?.config.usedTB && now.config.usableTB) b.change('devices', d.id, { config: { ...now.config, usedTB: Math.min(now.config.usableTB, Math.round(now.config.usedTB * 1.08 * 10) / 10) } }, { usedTB: 'Allows 8% for the longer retention.' }) }
    },
  }]
}

const PLATFORMS: [RegExp, string][] = [[/veeam/, 'Veeam'], [/rubrik/, 'Rubrik'], [/cohesity/, 'Cohesity'], [/commvault/, 'Commvault'], [/netbackup|veritas/, 'NetBackup'], [/storage-protect|spectrum-protect|\btsm\b/, 'IBM Storage Protect'], [/data-domain/, 'Data Domain']]
/** Backup software they already run, so that nobody is told to buy a second one. */
export function platformOf(c: Ctx): { name: string; productId?: string } | undefined {
  const used = [...c.env.software, ...c.env.protections, ...c.env.devices].map((x) => ({ id: x.productId, text: `${x.productId ?? ''} ${'label' in x ? x.label ?? '' : ''} ${'name' in x ? x.name : ''}`.toLowerCase() }))
  for (const [re, name] of PLATFORMS) { const hit = used.find((x) => re.test(x.text)); if (hit) return { name, ...(hit.id ? { productId: hit.id } : {}) } }
  return undefined
}
/** Important systems with no backup we know of, or none outside the building. Mainframes keep theirs on virtual tape. */
const lacking = (c: Ctx) => c.important.filter((p) => p.osId !== 'ibm-zos' && (!c.backups(p).length || !c.outside(p).length || !lockedOnline(c, p).length))

function backupPlatform(c: Ctx): Proposal[] {
  const parts = lacking(c), home = c.siteOf(parts[0]), had = platformOf(c)
  if (!parts.length || !home) return []
  const other = recoverySiteOf(c, home.id), there = other?.name ?? 'a second place', name = had?.name ?? 'the backup system'
  // Most backup products leave IBM i out. Its own tool can write to the same store, as if it were tape.
  const own = parts.filter((p) => p.osId === 'ibm-i'), rest = parts.filter((p) => !own.includes(p)), aix = rest.some((p) => p.osId === 'ibm-aix')
  const running = !!had && rest.length > 0 && rest.every((p) => c.backups(p).some((x) => x.productId === had.productId))
  return [{
    id: 'backup-platform', area: 'recovery', effort: 'weeks', vendorNeutral: true, products: [...(had?.productId ? [had.productId] : rest.length ? ['ibm-storage-protect', 'veeam', 'rubrik', 'cohesity'] : []), ...(own.length ? ['ibm-brms', 'generic-vtl'] : [])],
    title: running && !own.length ? `Keep a second, locked copy of the ${had!.name} backups at ${there}` : had && rest.length ? `Extend ${had.name} to ${few(parts, 'systems')}, with a locked store at ${there}` : `Back up ${few(parts, 'systems')} to a locked store at ${there}`,
    pitch: `${had && rest.length && !running ? `${had.name} is in the house already. ` : ''}Every important system is copied each night and kept at ${there} for ${SNAP.retentionDays} days, on storage that refuses to delete it earlier.${own.length ? ` ${names(own)} ${verb(own.map((p) => p.id), 'uses', 'use')} BRMS, which writes to the store as if it were tape${rest.length ? `, and ${names(rest)} ${verb(rest.map((p) => p.id), 'uses', 'use')} ${name}` : ''}.` : ''}`,
    gains: ['Single files and tables can be brought back, not only whole systems.', 'One place shows whether last night\'s backups worked.', had && rest.length ? 'Your people know the tool, so little has to be learned.' : 'It works with whatever servers and storage you have now or buy later.'],
    tradeoffs: ['A night\'s work can still be lost. This is protection against damage and attack, not a way to keep running.', 'Restoring everything at once takes many hours. Work out the time for your largest system before relying on it.', 'It is licensed by capacity or by system, so the cost grows with your data.', ...(own.length ? limitOf(c.catalog, 'generic-vtl', /tested list for IBM i/i) : []), ...(aix && had ? limitOf(c.catalog, had.productId, /AIX/) : [])],
    prerequisites: [{ text: 'The backup system has its own administrators and passwords, not the ones used for the servers.', met: 'unknown' }, { text: other ? `${other.name} has rack space for the store.` : 'A second building or a rented room is available for the store.', met: other ? 'unknown' : false }],
    disruption: 'None for users. The first full backup is heavy, so it is spread over several nights.', alternatives: [{ id: 'object-storage-copy' }, { id: 'tape-offsite' }, ...(had || !rest.length ? [] : ['Veeam, Rubrik, Cohesity, IBM Storage Protect and others all do this. The choice depends on what you run'])],
    build(b) {
      const site = ensureRecoverySite(b, home.id), now = b.parts(parts.map((p) => p.id)), tb = dataOf(now)
      const store = b.addDevice({ name: b.freeName('BACKUP-STORE'), siteId: site, category: 'backup-appliance', productId: 'generic-vtl', label: 'Backup store with locked retention', config: { ...(tb ? { usableTB: Math.ceil((tb * 1.5) / 10) * 10, usedTB: Math.round(tb) } : {}), encrypted: true }, why: { usableTB: tb ? 'A month of nightly changes on top of one full copy, after compression.' : { value: 'still to be sized', why: `We do not know how much data ${names(now)} ${verb(now.map((p) => p.id), 'holds', 'hold')}. Allow for one full copy and a month of nightly changes.` } } })
      b.joinSites(home.id, site); b.attachLan(store)
      const why = { everyMin: 'Once a night.', retentionDays: 'Longer than intruders usually stay hidden.' }, to = b.site(site)!.name, add = (label: string, kind: 'backup-disk' | 'backup-vtl', productId: string | undefined, ids: string[]) => { if (ids.length) b.addProtection({ name: b.freeName(label), kind, ...(productId ? { productId } : {}), scope: { partitionIds: ids }, toDeviceId: store, toSiteId: site, everyMin: 1440, retentionDays: SNAP.retentionDays, immutable: true, why }) }
      const ids = (xs: Partition[]) => b.parts(xs.map((p) => p.id)).map((p) => p.id)
      add(`Nightly backup to ${to}`, 'backup-disk', had?.productId, ids(rest)); add(`${rest.length ? 'IBM i nightly' : 'Nightly'} save to ${to}`, 'backup-vtl', 'ibm-brms', ids(own))
    },
  }]
}

/** Backups that go to something able to lock them, and are not locked: the cheapest gap there is to close. */
function lockBackups(c: Ctx): Proposal[] {
  const able1 = (id: string | undefined) => able(c, id, 'immutable-copy'), xs = c.env.protections.filter((x) => isBackup(x) && !x.immutable && !x.offline && x.kind !== 'backup-tape' && c.important.some((p) => c.protections(p).includes(x) && !lockedOnline(c, p).length) && (able1(c.product(c.devices.get(x.toDeviceId ?? ''))?.id) || able1(x.productId)))
  if (!xs.length) return []
  const by = [...new Set(xs.map((x) => (able1(c.product(c.devices.get(x.toDeviceId ?? ''))?.id) ? c.product(c.devices.get(x.toDeviceId!))!.id : x.productId!)))], feature = [...new Set(by.map((id) => (c.catalog.product(id)?.addOns ?? []).find((a) => (a.unlocks ?? []).includes('immutable-copy'))?.name).filter((x): x is string => !!x))], parts = c.important.filter((p) => xs.some((x) => c.protections(p).includes(x))), home = xs.filter((x) => parts.some((p) => c.protections(p).includes(x) && c.targetSite(x, p)?.id === c.siteOf(p)?.id))
  return [{
    id: 'lock-backups', area: 'cyber', effort: 'days', vendorNeutral: true, products: by, title: `Lock the backups you already make: ${few(xs, 'backups')}`, pitch: `${list(by.map((id) => model(c, id)))} can refuse to delete a backup before its time is up${feature.length ? `, through ${list(feature)}` : ''}. Turning it on for ${SNAP.retentionDays} days leaves a way back that a stolen password cannot take away.`,
    gains: ['You own the product already, so the work is in settings and disk space.', `It covers ${what(c, parts)} with one change.`], tradeoffs: ['Locked space cannot be taken back early, even when the disk is full.', 'It has to be built with its own passwords. A lock that the same administrator can remove is no lock.', 'Going back means losing the work since the last clean backup, often a day or more.', ...(home.length ? ['The backups stay in the same building. A copy elsewhere is still needed.'] : [])],
    prerequisites: [{ text: 'The store has room to keep every backup for the full time.', met: 'unknown' }, { text: 'The edition and version in use include the lock.', met: 'unknown' }], disruption: 'None. The next backup is the first locked one.', alternatives: [{ id: 'immutable-snapshots' }, { id: 'object-storage-copy' }],
    build(b) { for (const x of xs) b.change('protections', x.id, { immutable: true, retentionDays: Math.max(SNAP.retentionDays, x.retentionDays ?? 0) }, { retentionDays: 'Longer than intruders usually stay hidden.' }) },
  }]
}

function objectStorage(c: Ctx): Proposal[] {
  const parts = lacking(c), home = c.siteOf(parts[0])
  if (!parts.length || !home || home.kind === 'cloud') return []
  const ibmi = parts.filter((p) => p.osId === 'ibm-i')
  return [{
    id: 'object-storage-copy', area: 'cyber', effort: 'weeks', vendorNeutral: true, products: [COS, ...(ibmi.length ? ['ibm-icc-cloud-storage'] : [])], title: `Send a nightly copy of ${few(parts, 'systems')} to cloud storage that refuses to delete it`,
    pitch: `Each night's backup also goes to object storage in a cloud, with a retention lock of ${SNAP.retentionDays} days. It is outside the building and outside your own administrators' reach.`,
    gains: ['It settles three things with one copy: it is off site, it is locked, and it needs no second building.', 'You pay for what is stored, with nothing to buy first.'],
    tradeoffs: ['Bringing everything back is slow. At one gigabit a second, 10 TB takes about a day before any work can start.', 'Taking data out again usually costs money, and most when you need it most.', ...(ibmi.length ? limitOf(c.catalog, 'ibm-icc-cloud-storage', /one volume at a time/i) : []), 'Someone else holds your data. Keys that you hold yourself, and a region that fits your rules, matter.', 'It is a copy, not a place to run. You still need servers to restore onto.'],
    prerequisites: [{ text: 'The internet line has room at night for the changed data.', met: 'unknown' }, ...(recoverySiteOf(c, home.id) ? [{ text: `${recoverySiteOf(c, home.id)!.name} has an internet line of its own, to read the copy back when ${home.name} is gone.`, met: 'unknown' as const }] : []), { text: 'The lock is set to its strictest mode, so that even the account owner cannot shorten it.', met: 'unknown' }, ...(ibmi.length ? [{ text: `BRMS or a similar tool on ${names(ibmi)} can write to cloud storage.`, met: 'unknown' as const }] : [])],
    disruption: 'None. The first full copy can take a week or more over a normal line.', alternatives: [{ id: 'backup-platform' }, { id: 'tape-offsite' }, 'Object storage from any large provider, or from a second building of your own, does the same job'],
    build(b) {
      const site = ensureCloudSite(b, 'IBM Cloud', 'ibm-cloud'), now = b.parts(parts.map((p) => p.id)), store = b.env.devices.find((d) => d.siteId === site && d.productId === COS)?.id ?? b.addDevice({ name: b.freeName('Object storage'), siteId: site, productId: COS, category: 'cloud-storage', config: { encrypted: true } }), away = recoverySiteOf(c, home.id)
      // The copy is read back where the systems come up again, which is not the building that was lost
      for (const at of [home, ...(away && away.kind !== 'cloud' ? [away] : [])]) { const edge = b.networkEdge(at.id, at === home); if (edge) b.addLink({ a: edge, b: store, kind: 'internet', purpose: 'cloud', speedGb: 1, encrypted: true, why: { speedGb: 'A common size for a business line. Yours may differ.' } }) }
      b.addProtection({ name: b.freeName('Nightly copy to locked cloud storage'), kind: 'backup-cloud', productId: COS, scope: { partitionIds: now.map((p) => p.id) }, toDeviceId: store, toSiteId: site, everyMin: 1440, retentionDays: SNAP.retentionDays, immutable: true, why: { everyMin: 'Once a night.', retentionDays: 'Longer than intruders usually stay hidden.' } })
    },
  }]
}

export const copies = (c: Ctx, found: Raised[]): Proposal[] => {
  const has = (rule: string) => found.some((f) => f.ruleId === rule)
  return [
    ...lockedSnapshots(c), ...lockBackups(c), ...(has('no-backup') || has('no-locked-copy') || has('backups-at-home') ? [...objectStorage(c), ...backupPlatform(c), ...tapes(c)] : []), ...(has('short-retention') ? longerRetention(c) : []),
  ]
}
