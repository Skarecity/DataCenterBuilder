import type { Device, Partition } from '@/model/environment'
import { isBackup, isComputeHa, isSnapshot } from '../drills-protection'
import { carries, CLEAN_ROOM, DETECTION, DWELL_DAYS, type Ctx } from '../findings/context'
import { lockedOnline } from '../findings/cyber'
import { list, num, verb } from '../findings/text'
import type { Raised } from '../findings/types'
import { able, limitOf } from './landing'
import { dataOf, ensureCloudSite, ensureRecoverySite, lockCopies, lockName, recoverySiteOf, SNAP } from './place'
import type { Proposal } from './types'
import { model, names, roomForCopies, what } from './words'

/** Copies to go back to: ones nobody can delete, ones kept elsewhere, ones out of reach of any network. */

const COS = 'ibm-cloud-object-storage'
const holders = (c: Ctx, parts: Partition[]) => [...new Set(parts.map((p) => c.storageOf(p)[0]).filter((d): d is Device => !!d))]

function lockedSnapshots(c: Ctx): Proposal[] {
  const open = c.important.filter((p) => !lockedOnline(c, p).length), arrays = holders(c, open).filter((d) => able(c, c.product(d)?.id, 'immutable-copy'))
  if (!arrays.length) return []
  const parts = open.filter((p) => arrays.includes(c.storageOf(p)[0]!)), feature = [...new Set(arrays.map((d) => lockName(c, d)))], extra = arrays.some((d) => c.can(c.product(d)?.id, 'immutable-copy') === 'add-on')
  return [{
    id: 'immutable-snapshots', area: 'cyber', effort: 'days', vendorNeutral: arrays.every((d) => !/^ibm-/.test(d.productId ?? '')), products: [...new Set(arrays.map((d) => c.product(d)!.id))],
    title: `Turn on locked copies on ${names(arrays)}, which you already own`,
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
const lacking = (c: Ctx) => c.important.filter((p) => p.osId !== 'ibm-zos' && (!c.backups(p).length || !c.away(p).some(isBackup) || !lockedOnline(c, p).length))

function backupPlatform(c: Ctx): Proposal[] {
  const parts = lacking(c), home = c.siteOf(parts[0]), had = platformOf(c)
  if (!parts.length || !home) return []
  const other = recoverySiteOf(c, home.id), there = other?.name ?? 'a second place', name = had?.name ?? 'the backup system'
  // Most backup products leave IBM i out. Its own tool can write to the same store, as if it were tape.
  const own = parts.filter((p) => p.osId === 'ibm-i'), rest = parts.filter((p) => !own.includes(p)), aix = rest.some((p) => p.osId === 'ibm-aix')
  const running = !!had && rest.length > 0 && rest.every((p) => c.backups(p).some((x) => x.productId === had.productId))
  return [{
    id: 'backup-platform', area: 'recovery', effort: 'weeks', vendorNeutral: true, products: [...(had?.productId ? [had.productId] : rest.length ? ['ibm-storage-protect', 'veeam', 'rubrik', 'cohesity'] : []), ...(own.length ? ['ibm-brms', 'generic-vtl'] : [])],
    title: running && !own.length ? `Keep a second, locked copy of the ${had!.name} backups at ${there}` : had && rest.length ? `Extend ${had.name} to ${names(parts)}, with a locked store at ${there}` : `Back up ${names(parts)} to a locked store at ${there}`,
    pitch: `${had && rest.length && !running ? `${had.name} is in the house already. ` : ''}Every important system is copied each night and kept at ${there} for ${SNAP.retentionDays} days, on storage that refuses to delete it earlier.${own.length ? ` ${names(own)} ${verb(own.map((p) => p.id), 'uses', 'use')} BRMS, which writes to the store as if it were tape${rest.length ? `, and ${names(rest)} ${verb(rest.map((p) => p.id), 'uses', 'use')} ${name}` : ''}.` : ''}`,
    gains: ['Single files and tables can be brought back, not only whole systems.', 'One place shows whether last night\'s backups worked.', had && rest.length ? 'Your people know the tool, so little has to be learned.' : 'It works with whatever servers and storage you have now or buy later.'],
    tradeoffs: ['A night\'s work can still be lost. This is protection against damage and attack, not a way to keep running.', 'Restoring everything at once takes many hours. Work out the time for your largest system before relying on it.', 'It is licensed by capacity or by system, so the cost grows with your data.', ...(own.length ? limitOf(c.catalog, 'generic-vtl', /tested list for IBM i/i) : []), ...(aix && had ? limitOf(c.catalog, had.productId, /AIX/) : [])],
    prerequisites: [{ text: 'The backup system has its own administrators and passwords, not the ones used for the servers.', met: 'unknown' }, { text: other ? `${other.name} has rack space for the store.` : 'A second building or a rented room is available for the store.', met: other ? 'unknown' : false }],
    disruption: 'None for users. The first full backup is heavy, so it is spread over several nights.', alternatives: [{ id: 'object-storage-copy' }, { id: 'tape-offsite' }, ...(had || !rest.length ? [] : ['Veeam, Rubrik, Cohesity, IBM Storage Protect and others all do this. The choice depends on what you run'])],
    build(b) {
      const site = ensureRecoverySite(b, home.id), now = b.parts(parts.map((p) => p.id)), tb = dataOf(now)
      const store = b.addDevice({ name: b.freeName('BACKUP-STORE'), siteId: site, category: 'backup-appliance', productId: 'generic-vtl', label: 'Backup store with locked retention', config: { ...(tb ? { usableTB: Math.ceil((tb * 1.5) / 10) * 10, usedTB: Math.round(tb) } : {}), encrypted: true }, why: { usableTB: 'A month of nightly changes on top of one full copy, after compression.' } })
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
    id: 'lock-backups', area: 'cyber', effort: 'days', vendorNeutral: true, products: by, title: `Lock the backups you already make: ${names(xs)}`, pitch: `${list(by.map((id) => model(c, id)))} can refuse to delete a backup before its time is up${feature.length ? `, through ${list(feature)}` : ''}. Turning it on for ${SNAP.retentionDays} days leaves a way back that a stolen password cannot take away.`,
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
    id: 'object-storage-copy', area: 'cyber', effort: 'weeks', vendorNeutral: true, products: [COS, ...(ibmi.length ? ['ibm-icc-cloud-storage'] : [])], title: `Send a nightly copy of ${names(parts)} to cloud storage that refuses to delete it`,
    pitch: `Each night's backup also goes to object storage in a cloud, with a retention lock of ${SNAP.retentionDays} days. It is outside the building and outside your own administrators' reach.`,
    gains: ['It settles three things with one copy: it is off site, it is locked, and it needs no second building.', 'You pay for what is stored, with nothing to buy first.'],
    tradeoffs: ['Bringing everything back is slow. At one gigabit a second, 10 TB takes about a day before any work can start.', 'Taking data out again usually costs money, and most when you need it most.', ...(ibmi.length ? limitOf(c.catalog, 'ibm-icc-cloud-storage', /one volume at a time/i) : []), 'Someone else holds your data. Keys that you hold yourself, and a region that fits your rules, matter.', 'It is a copy, not a place to run. You still need servers to restore onto.'],
    prerequisites: [{ text: 'The internet line has room at night for the changed data.', met: 'unknown' }, { text: 'The lock is set to its strictest mode, so that even the account owner cannot shorten it.', met: 'unknown' }, ...(ibmi.length ? [{ text: `BRMS or a similar tool on ${names(ibmi)} can write to cloud storage.`, met: 'unknown' as const }] : [])],
    disruption: 'None. The first full copy can take a week or more over a normal line.', alternatives: [{ id: 'backup-platform' }, { id: 'tape-offsite' }, 'Object storage from any large provider, or from a second building of your own, does the same job'],
    build(b) {
      const site = ensureCloudSite(b, 'IBM Cloud', 'ibm-cloud'), now = b.parts(parts.map((p) => p.id)), store = b.env.devices.find((d) => d.siteId === site && d.productId === COS)?.id ?? b.addDevice({ name: b.freeName('Object storage'), siteId: site, productId: COS, category: 'cloud-storage', config: { encrypted: true } }), edge = b.networkEdge(home.id)
      if (edge) b.addLink({ a: edge, b: store, kind: 'internet', purpose: 'cloud', speedGb: 1, encrypted: true, why: { speedGb: 'A common size for a business line. Yours may differ.' } })
      b.addProtection({ name: b.freeName('Nightly copy to locked cloud storage'), kind: 'backup-cloud', productId: COS, scope: { partitionIds: now.map((p) => p.id) }, toDeviceId: store, toSiteId: site, everyMin: 1440, retentionDays: SNAP.retentionDays, immutable: true, why: { everyMin: 'Once a night.', retentionDays: 'Longer than intruders usually stay hidden.' } })
    },
  }]
}

function tape(c: Ctx): Proposal[] {
  const tapes = c.env.protections.filter((x) => (x.kind === 'backup-tape' || x.kind === 'backup-vtl') && c.important.some((p) => c.protections(p).includes(x) && !c.away(p).includes(x))), covered = c.important.filter((p) => tapes.some((x) => c.protections(p).includes(x))), bare = c.important.filter((p) => !c.backups(p).length), parts = tapes.length ? covered : bare, home = c.siteOf(parts[0])
  if (!home || (!tapes.length && c.env.devices.some((d) => c.is(d, 'tape-library') && d.siteId !== home.id))) return []
  const other = recoverySiteOf(c, home.id), library = c.devices.get(tapes[0]?.toDeviceId ?? ''), there = other?.name ?? 'an outside vault', needs = tapes.length ? !!other && !c.env.devices.some((d) => d.siteId === other.id && c.is(d, 'tape-library', 'virtual-tape')) : true
  const drive = library && c.is(library, 'tape-library') && library.productId ? library.productId : 'ibm-ts4300'
  return [{
    id: 'tape-offsite', area: 'recovery', effort: tapes.length ? 'days' : 'weeks', vendorNeutral: true, products: [drive], title: tapes.length ? `Send the tapes to ${there} every working day` : `Write ${names(parts)} to tape, and keep the tapes at ${there}`,
    pitch: tapes.length ? `${names(tapes)} already ${verb(tapes.map((x) => x.id), 'makes', 'make')} the copies. Taking a second set to ${there} each day means one event cannot take the systems and the tapes together.${needs ? ` A small library there can read them on the day.` : ''}` : `A cartridge on a shelf cannot be reached by any network. Kept at ${there}, it is also out of reach of a fire at ${home.name}.`,
    gains: ['It is the one copy that no password, no software fault and no attacker can touch.', 'Copies can be kept for years at little cost.'],
    tradeoffs: ['It depends on people. A set that was not collected, or cannot be found, is as good as none.', 'Restoring from tape is the slowest way back, and up to a day of work is lost.', 'Tapes leave the building, so they have to be encrypted, and the keys have to be somewhere else.', ...(tapes.length ? ['Writing every tape twice takes drive time each night.'] : []), ...(needs ? ['The library has to stay close in generation to the tapes, and needs a test each year like everything else.'] : [])],
    prerequisites: [{ text: 'The tapes are encrypted, and the keys can be reached without the main site.', met: library?.config.encrypted ?? 'unknown' }, ...(other ? [] : [{ text: 'A vaulting service or a second building is chosen.', met: false as const }])], disruption: 'None.', alternatives: [{ id: 'object-storage-copy' }, { id: 'backup-platform' }],
    build(b) {
      const site = other ? other.id : b.env.sites.find((s) => s.name === 'Off-site tape vault')?.id ?? b.addSite({ name: 'Off-site tape vault', role: 'backup', kind: 'colo' })
      if (!b.site(site)) return
      const add = (at: string) => { const id = b.addDevice({ name: b.freeName(`TAPE-${at === home.id ? 'LIBRARY' : 'DR'}`), siteId: at, productId: drive, category: 'tape-library', config: { drivesInstalled: 2, encrypted: true }, why: { drivesInstalled: 'Two, so that one can fail.' } }); b.attachSan(id, false); return id }
      const reader = () => (other && !b.env.devices.some((d) => d.siteId === other.id && b.c.is(d, 'tape-library', 'virtual-tape')) ? add(other.id) : undefined)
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

function cleanArea(c: Ctx): Proposal[] {
  const parts = c.important.filter((p) => lockedOnline(c, p).length), home = c.siteOf(parts[0])
  if (!parts.length || !home) return []
  const biggest = [...parts].sort((a, b) => (b.memoryGB ?? 0) - (a.memoryGB ?? 0))[0]!, host = c.hostOf(biggest)!, room = c.env.devices.find((d) => d.id !== host.id && c.isServer(d) && c.arch(d) === c.arch(host) && c.sites.get(d.siteId)?.kind !== 'cloud' && carries(c, d, [biggest]))
  const at = room ?? host, defender = c.catalog.product('ibm-storage-defender') ? ['ibm-storage-defender'] : []
  return [{
    id: 'clean-room', area: 'cyber', effort: 'weeks', vendorNeutral: true, products: defender, title: 'Set up a closed area where copies can be opened and checked',
    pitch: `A partition on ${at.name} with its own network, its own passwords and no route to production. Locked copies of ${what(c, parts)} are opened there every week and scanned, so you know which one is clean before you ever need it.`,
    gains: ['After an attack, the search for a clean copy takes hours instead of days, because most have been checked already.', 'It doubles as the place to practise recovery without touching production.'],
    tradeoffs: [`It needs ${biggest.memoryGB ? `${num(biggest.memoryGB)} GB of` : 'enough'} memory whenever a full copy is opened. On a shared server, that comes from somewhere else.`, 'Weekly checks are real work. An area that nobody uses is only a drawing.', 'A scan finds known patterns and strange changes. It does not prove that a copy is clean.', ...(parts.some((p) => p.kind !== 'vm') ? limitOf(c.catalog, 'ibm-storage-defender', /clean room automation/i) : [])],
    prerequisites: [{ text: `${at.name} has room to open the largest copy, ${biggest.name}.`, met: room ? (room.config.memoryGB ? true : 'unknown') : false }, { text: 'The network team can build a segment with no route to anything else.', met: 'unknown' }], disruption: 'None.', alternatives: ['A recovery area rented from a provider, opened only for tests and emergencies'],
    build(b) {
      if (!b.device(at.id)) return
      b.addSoftware({ label: CLEAN_ROOM, on: { kind: 'device', id: at.id } })
      b.addPartition({ name: b.freeName('CLEANROOM'), deviceId: at.id, kind: biggest.kind === 'vm' ? 'vm' : 'lpar', ...(biggest.osId ? { osId: biggest.osId } : {}), ...(biggest.osVersion ? { osVersion: biggest.osVersion } : {}), purpose: 'test', cores: 1, memoryGB: 16, why: { memoryGB: 'Small while idle. It grows for the hours when a copy is opened.' } })
    },
  }]
}

function detection(c: Ctx): Proposal[] {
  if (!c.important.length) return []
  const home = c.homeSites[0]!, arrays = holders(c, c.important)
  if (arrays.length && arrays.every((d) => able(c, c.product(d)?.id, 'ransomware-detection'))) return [{ // the arrays they own can do it, so nothing else has to be bought
    id: 'attack-detection', area: 'cyber', effort: 'days', vendorNeutral: arrays.every((d) => !/^ibm-/.test(c.product(d)!.id)), products: [...new Set(arrays.map((d) => c.product(d)!.id))], title: `Turn on the watch for encryption that ${names(arrays)} ${arrays.length > 1 ? 'offer' : 'offers'}`,
    pitch: `${names(arrays)} can look for data that suddenly starts to look encrypted, while it is written, and raise the alarm within minutes. It covers ${what(c, c.important)} without anything installed on the servers.`,
    gains: ['An attack that is noticed in an hour costs an hour of data. One that is noticed by users on Monday morning costs a weekend or more.', 'It marks the last copy that looked healthy, which saves time in the search for a clean one.'],
    tradeoffs: ['It will raise false alarms at year end or during a migration, and someone has to look at each one.', 'It sees damage that has started. It does not keep intruders out.', 'It sees blocks of data, not files or users, so finding the source takes other tools.'],
    prerequisites: [{ text: `The licence and software level on ${names(arrays)} include it.`, met: 'unknown' }, { text: 'Someone is on call to answer the alarm at night.', met: 'unknown' }], disruption: 'None.', alternatives: [{ id: 'immutable-snapshots' }, 'The security software you run on servers may already cover part of this'],
    build(b) { for (const d of arrays) if (b.device(d.id)) b.addSoftware({ label: DETECTION, on: { kind: 'device', id: d.id } }) },
  }]
  return [{
    id: 'attack-detection', area: 'cyber', effort: 'weeks', vendorNeutral: false, products: ['ibm-storage-defender'], title: 'Watch the backups and copies for signs of encryption',
    pitch: `Software compares each new copy of ${what(c, c.important)} with the last and raises the alarm when far more has changed than usual, or when files start to look like random data.`, gains: ['An attack that is noticed in an hour costs an hour of data. One that is noticed by users on Monday morning costs a weekend or more.', 'It marks the last copy that looked healthy, which saves time in the search for a clean one.'],
    tradeoffs: ['It will raise false alarms at year end or during a migration, and someone has to look at each one.', 'It sees damage that has started. It does not keep intruders out.', ...(c.important.some((p) => p.kind !== 'vm') ? limitOf(c.catalog, 'ibm-storage-defender', /no sensors for/i) : []), 'It is one more subscription and one more console.'],
    prerequisites: [{ text: 'Someone is on call to answer the alarm at night.', met: 'unknown' }], disruption: 'None.', alternatives: [{ id: 'immutable-snapshots' }, ...(arrays.some((d) => !able(c, c.product(d)?.id, 'ransomware-detection')) ? ['Newer arrays from several makers do this themselves, so it can come with the next storage replacement'] : []), 'The security software you run on servers may already cover part of this'],
    build: (b) => void b.addSoftware({ productId: 'ibm-storage-defender', label: 'Detection of unusual changes in copies', on: { kind: 'site', id: home.id } }),
  }]
}

function secondFactor(c: Ctx): Proposal[] {
  const power = c.env.devices.some((d) => c.arch(d) === 'power'), doors = names(c.env.devices.filter((d) => c.is(d, 'management-console') || c.isStorage(d)))
  return [{
    id: 'mfa', area: 'cyber', effort: 'weeks', vendorNeutral: true, products: power ? ['ibm-powersc', 'ibm-verify'] : ['ibm-verify'], title: 'Ask administrators for a second factor',
    pitch: `Sign-in to ${doors || 'servers, storage and consoles'} asks for a code or a key as well as a password, ideally through the same service your staff use for mail.`, gains: ['A stolen password alone no longer opens the consoles that can delete servers and storage.', 'Most cyber insurers and auditors now ask for exactly this.'],
    tradeoffs: ['If the sign-in service is down, nobody gets in. Keep two sealed emergency accounts, and test them.', 'Old consoles and scripts that sign in by themselves will break until each one is dealt with.', 'It protects the front door. A person who is already signed in, or a hole in the software, is another matter.'],
    prerequisites: [{ text: 'Consoles and arrays run levels that can use an outside sign-in service.', met: 'unknown' }, { text: 'Every administrator has a personal account. Shared ones cannot be protected this way.', met: 'unknown' }],
    disruption: 'None for users. Administrators sign in differently from the day it starts.', alternatives: ['A separate, locked-down computer as the only way to reach the consoles, as a first step', ...limitOf(c.catalog, 'ibm-i', /multi-factor|MFA/i).map((x) => x.replace(/\.$/, ''))],
    build: (b) => void b.addSoftware({ label: 'Multi-factor sign-in for administrators', on: { kind: 'environment' } }),
  }]
}

function encryptData(c: Ctx): Proposal[] {
  const ds = c.env.devices.filter((d) => d.config.encrypted === false && (c.isStorage(d) || c.is(d, 'tape-library', 'virtual-tape', 'backup-appliance')))
  if (!ds.length) return []
  return [{
    id: 'encrypt-storage', area: 'cyber', effort: 'days', vendorNeutral: true, products: [...new Set(ds.map((d) => d.productId).filter((x): x is string => !!x))], title: `Turn on encryption for ${names(ds)}`, pitch: `Data on ${names(ds)} becomes unreadable without the key, so a drive or tape that leaves the building gives nothing away.`,
    gains: ['Failed drives can go back to the maker without a worry.', 'It is an item you can tick off for most audits.'], tradeoffs: ['Lose the keys and you lose the data. They need a safe home, away from the machine itself.', 'It does nothing against someone who is signed in. To them, the data looks normal.', 'Some machines can only encrypt what is written after it is switched on, so existing data has to be moved once.'],
    prerequisites: ds.map((d) => ({ text: `${d.name} has the licence and hardware for encryption.`, met: able(c, c.product(d)?.id, 'encryption-at-rest') ? (c.can(c.product(d)?.id, 'encryption-at-rest') === 'built-in' ? true : 'unknown') : 'unknown' })), disruption: 'None while it runs, or a slow night if data has to be rewritten.', alternatives: ['Encrypt in the operating system or database instead, at the cost of processor time and compression'],
    build(b) { for (const d of ds) { const now = b.device(d.id); if (now) b.change('devices', d.id, { config: { ...now.config, encrypted: true } }) } },
  }]
}

function recoveryTest(c: Ctx): Proposal[] {
  const xs = c.env.protections.filter((x) => !isSnapshot(x) && x.kind !== 'restart-ha' && c.important.some((p) => c.protections(p).includes(x))), parts = c.important.filter((p) => xs.some((x) => c.protections(p).includes(x)))
  if (!xs.length) return []
  return [{
    id: 'recovery-test', area: 'recovery', effort: 'days', vendorNeutral: true, products: [], title: `Recover ${what(c, parts)} for real, once, on a quiet weekend`, pitch: `Restore ${names(parts)} from ${names(xs)} onto separate equipment, let users check the result, and write down every step and how long it took. Repeat it twice a year.`,
    gains: ['Estimates become facts: you will know the hours, the gaps and the missing passwords.', 'The people who would do it at three in the morning will have done it before.', 'Auditors and insurers accept a dated test report. They do not accept a plan.'],
    tradeoffs: ['It takes a weekend from several people, and the first try often fails. That is the point.', 'It needs somewhere to restore to. Without a spare server, rent one for the week.', 'A test proves that day\'s setup. It has to be repeated after every larger change.'],
    prerequisites: [{ text: `A server with room for ${names(parts)} is free or rented for the test, on a network that cannot reach production.`, met: 'unknown' }], disruption: 'None for users if it is done on separate equipment.', alternatives: ['Start with a single library, table or virtual machine this month, and do the full test later'],
    build(b) { for (const x of b.env.protections) if (!isSnapshot(x) && !(isComputeHa(x) && x.kind === 'restart-ha') && b.c.important.some((p) => b.c.protections(p).includes(x))) b.change('protections', x.id, { lastTested: b.today }, { lastTested: 'Counts on the test having been done, and having worked.' }) },
  }]
}

export const copies = (c: Ctx, found: Raised[]): Proposal[] => {
  const has = (rule: string) => found.some((f) => f.ruleId === rule)
  return [
    ...lockedSnapshots(c), ...lockBackups(c), ...(has('no-backup') || has('no-locked-copy') || has('backups-at-home') ? [...objectStorage(c), ...backupPlatform(c), ...tape(c)] : []), ...(has('short-retention') ? longerRetention(c) : []), ...(has('clean-room') ? cleanArea(c) : []),
    ...(['untested-recovery', 'stale-test', 'test-unknown', 'first-test'].some(has) ? recoveryTest(c) : []), ...(has('detection-unknown') ? detection(c) : []), ...(has('mfa-unknown') ? secondFactor(c) : []), ...(has('not-encrypted') ? encryptData(c) : []),
  ]
}
