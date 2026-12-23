import type { Device } from '@/model/environment'
import { isContinuous, isSynchronous } from '../drills-protection'
import type { Ctx } from '../findings/context'
import { lockAbility, lockedOnline } from '../findings/cyber'
import { hardwareSupport } from '../findings/lifecycle'
import { FULL, fullArrays, roundTrip } from '../findings/surroundings'
import { capital, either, list, num, percent, verb } from '../findings/text'
import type { Raised } from '../findings/types'
import type { Build } from './build'
import { able, arrayModel, keepable, limitOf, roundTB } from './landing'
import { dataOf, ensureArray, lockCopies, lockName, recoverySiteOf, replaceArray } from './place'
import { tooFar } from './recovery'
import type { Proposal } from './types'
import { an, are, few, model, names, what } from './words'
import { byId } from '../by-id'

/** The arrays themselves: replacing, joining, growing and mirroring them. */

const near = (c: Ctx, d: Device) => { const p = c.product(d), s = p && hardwareSupport(p, c.today).state; return s === 'ended' || s === 'within-12' || s === 'within-24' }
/** Arrays with a reason to go, and what the reason is. */
function weary(c: Ctx): { d: Device; why: string }[] {
  const full = new Set(fullArrays(c).map((x) => x.d.id))
  return c.env.devices.filter((d) => c.isStorage(d) && c.usersOf(d.id).length).flatMap((d) => {
    const holds = c.usersOf(d.id).some((p) => c.important.includes(p)), noLock = holds && lockAbility(c, d) === 'cannot' && c.usersOf(d.id).some((p) => c.important.includes(p) && !lockedOnline(c, p).length)
    const why = [near(c, d) && (hardwareSupport(c.product(d)!, c.today).state === 'ended' ? 'its support has ended' : 'its support is ending'), noLock && 'it cannot make copies that nobody can delete', full.has(d.id) && 'it is nearly full'].filter((x): x is string => !!x)
    return near(c, d) || noLock || (full.has(d.id) && c.product(d)?.status !== 'current') ? [{ d, why: list(why) }] : []
  })
}
/** IBM i is particular about storage, so say what the library knows about the pair. */
const attach = (c: Ctx, ds: Device[], to: string) => {
  const oses = [...new Set(ds.flatMap((d) => c.usersOf(d.id).map((p) => p.osId)).filter((x): x is string => x === 'ibm-i' || x === 'ibm-aix' || x === 'ibm-zos'))]
  return oses.map((os) => { const r = (c.catalog.product(to)?.compat ?? []).find((x) => x.with === os); return { text: `${capital(model(c, to))} supports ${model(c, os)}.${r?.note ? ` Our library says: ${r.note.split(/(?<=\.)\s/)[0]}` : ''}`, met: r?.support === 'supported' ? true : r?.support === 'unsupported' ? false : 'unknown' as const } })
}

function replace(c: Ctx): Proposal[] {
  const groups = new Map<string, { d: Device; why: string }[]>()
  for (const x of weary(c)) { const to = arrayModel(c, x.d, 'immutable-copy'); if (to !== c.product(x.d)?.id) { const k = `${x.d.productId ?? x.d.id}|${to}`; groups.set(k, [...(groups.get(k) ?? []), x]) } }
  return [...groups].map(([k, xs]): Proposal => {
    const to = k.split('|')[1]!, ds = xs.map((x) => x.d), mirrors = c.env.protections.filter((x) => isContinuous(x) && ds.some((d) => d.id === x.fromDeviceId || d.id === x.toDeviceId)), parts = ds.flatMap((d) => c.usersOf(d.id)), ibm = /^ibm-/.test(to)
    return {
      id: `replace-storage:${ds[0]!.productId ?? ds[0]!.id}`, area: 'support', effort: 'months', vendorNeutral: !ibm, products: [to], title: `Replace ${few(ds)} with ${ds.length > 1 ? `new ${model(c, to)} arrays` : an(model(c, to))}`,
      pitch: `${names(ds)} ${verb(ds.map((d) => d.id), 'goes', 'go')} because ${ds.length > 1 ? xs[0]!.why.replace(/\bits support/, 'their support').replace(/\bit cannot/, 'they cannot').replace(/\bit is nearly/, 'they are nearly') : xs[0]!.why}. The new array${ds.length > 1 ? 's hold' : ' holds'} the data of ${what(c, parts)}, with about a third free, and make${ds.length > 1 ? '' : 's'} locked copies from the first day.`,
      gains: ['Locked copies every six hours, kept for a month, are part of the change.', `Support starts again for years, on ${are(ds) === 'is' ? 'the box' : 'boxes'} that everything depends on.`, ...(able(c, to, 'inline-compression') ? ['Data is compressed as it is written, so the same work takes less space. How much less depends on your data.'] : [])],
      tradeoffs: ['Every system has to move once. That is weeks of small steps, mostly at night.', `It is one large purchase. The cost follows the capacity, so clean up before sizing it.`, ...(mirrors.length ? [] : [`A new array is still one array. ${what(c, parts)} would still stop if it were lost.`]), ...limitOf(c.catalog, to, /IBM i (attachment|can use)|not available\. Those functions/i)],
      prerequisites: [...attach(c, ds, to), ...(mirrors.length ? [{ text: `${names(mirrors)} is built again with the method the new arrays offer. Until it is finished, there is no second copy.`, met: false as const }] : []), { text: `${list([...new Set(parts.map((p) => c.hostOf(p)?.name ?? ''))].filter(Boolean))} can use it at the driver and software levels in place now.`, met: 'unknown' }],
      disruption: 'Most systems can move while they run, if the operating system or the virtualization layer can mirror to the new array. The rest need a short stop each.',
      alternatives: [{ id: 'consolidate-storage' }, { id: 'extend-hardware-support' }, ...(ibm ? ['Arrays from other makers do this as well. Check their support for your operating systems first, above all IBM i'] : ['Moving to another maker is possible, and means learning new tools'])],
      build(b) { for (const d of ds) { const now = b.device(d.id); if (now && b.c.product(now)?.id !== to) { replaceArray(b, d.id, to); b.attachSan(d.id, false) } if (now) lockCopies(b, d.id, lockName(b.c, b.device(d.id)!)) } },
    }
  })
}

/** Several arrays in one room, at least one with a reason to go: one modern array for all of them. */
function consolidate(c: Ctx): Proposal[] {
  const site = c.homeSites[0], all = c.env.devices.filter((d) => d.siteId === site?.id && c.isStorage(d) && c.usersOf(d.id).length), bad = weary(c).filter((x) => all.includes(x.d))
  if (all.length < 2 || all.length > 6 || !bad.length || all.some((d) => /ds8/.test(d.productId ?? '')) || c.env.protections.some((x) => isContinuous(x) && all.some((d) => d.id === x.fromDeviceId))) return []
  const keep = [...all].sort((a, b) => dataOf(c.usersOf(b.id)) - dataOf(c.usersOf(a.id)))[0]!, to = /^ibm-/.test(arrayModel(c, keep, 'immutable-copy')) ? arrayModel(c, keep, 'immutable-copy') : 'ibm-flashsystem-5600', used = all.reduce((n, d) => n + (d.config.usedTB ?? dataOf(c.usersOf(d.id))), 0), gone = all.filter((d) => d !== keep)
  return [{
    id: 'consolidate-storage', area: 'support', effort: 'months', vendorNeutral: false, products: [to], title: `Move ${few(all)} onto one new ${model(c, to)}`,
    pitch: `Together they hold about ${num(used)} TB. One current array takes all of it with a third free, makes locked copies for everything, and leaves one contract and one set of tools.`,
    gains: ['Locked copies cover every important system in the same way, which none of the present mix can do.', `Less to power, cool and maintain: ${gone.length + 1} boxes become one.`, 'One place to look when something is slow.'],
    tradeoffs: [`Losing it would stop everything on it at once, where today losing ${either(all.map((d) => d.name))} stops only a part. Plan a second copy at another site together with this, not afterwards.`, `${names(gone)} may still have years of support that you have paid for.`, 'Staff who know the old tools have to learn new ones.', ...limitOf(c.catalog, to, /not available\. Those functions/i)],
    prerequisites: [...attach(c, all, to), { text: `The peak load of ${names(all)}, added together, has been measured.`, met: 'unknown' }], disruption: 'Virtual machines move while they run. Power partitions can mirror to the new array and drop the old one, or take a short stop each.', alternatives: bad.map((x) => ({ id: `replace-storage:${x.d.productId ?? x.d.id}` })),
    build(b) {
      if (!b.device(keep.id)) return
      const here = all.map((d) => b.device(d.id)).filter((d): d is Device => !!d), sum = here.reduce((n, d) => n + (d.config.usedTB ?? dataOf(b.c.usersOf(d.id))), 0)
      if (b.c.product(b.device(keep.id))?.id !== to) replaceArray(b, keep.id, to)
      const total = Math.round(sum), room = roundTB(sum / 0.6), k = b.device(keep.id)!
      b.change('devices', keep.id, { config: { ...k.config, usableTB: Math.max(room, k.config.usableTB ?? 0), usedTB: total } }, { usableTB: `Holds the data of ${names(here)} with about a third free, before any compression.` })
      for (const d of here.filter((x) => x.id !== keep.id)) empty(b, d.id, keep.id)
      b.attachSan(keep.id, false); lockCopies(b, keep.id, lockName(b.c, b.device(keep.id)!))
    },
  }]
}
/** Moves everything off one array to another and takes it out, keeping what pointed at it. */
function empty(b: Build, from: string, to: string) {
  const swap = (x: string | undefined) => (x === from ? to : x), hosts = new Set(b.c.usersOf(from).map((p) => p.deviceId))
  for (const p of b.env.partitions.filter((x) => x.storage.some((s) => s.deviceId === from))) {
    const merged = new Map<string, (typeof p.storage)[number]>()
    for (const s of p.storage) { const id = swap(s.deviceId)!, had = merged.get(id); merged.set(id, had ? { ...had, ...(had.usableTB !== undefined || s.usableTB !== undefined ? { usableTB: (had.usableTB ?? 0) + (s.usableTB ?? 0) } : {}) } : { ...s, deviceId: id }) }
    b.change('partitions', p.id, { storage: [...merged.values()] })
  }
  b.replaceWith({
    ...b.env, devices: b.env.devices.filter((d) => d.id !== from), links: b.env.links.filter((l) => l.a !== from && l.b !== from), software: b.env.software.filter((s) => !(s.on.kind === 'device' && s.on.id === from)),
    protections: b.env.protections.map((x) => ({ ...x, scope: { ...x.scope, deviceIds: [...new Set(x.scope.deviceIds.map((d) => swap(d)!))] }, ...(x.fromDeviceId ? { fromDeviceId: swap(x.fromDeviceId) } : {}), ...(x.toDeviceId ? { toDeviceId: swap(x.toDeviceId) } : {}) })),
  })
  for (const h of hosts) if (b.env.links.some((l) => (l.a === to || l.b === to) && l.fabric)) b.attachSan(h, false)
}

function space(c: Ctx): Proposal[] {
  const all = fullArrays(c), ratio = 1.5, shrink = all.filter((x) => c.can(c.product(x.d)?.id, 'inline-compression') === 'built-in'), grow = all.filter((x) => { const p = c.product(x.d); return p && p.status !== 'end-of-support' && !near(c, x.d) }), users = (xs: typeof all) => what(c, xs.flatMap((x) => c.usersOf(x.d.id)))
  return [
    ...(shrink.length ? [{
      id: 'data-reduction', area: 'capacity', effort: 'weeks', vendorNeutral: true, products: [...new Set(shrink.map((x) => c.product(x.d)!.id))], title: `Make room on ${few(shrink.map((x) => x.d))} with compression`, pitch: `${names(shrink.map((x) => x.d))} can compress in hardware. If that is not in use for all volumes yet, business data often shrinks to two thirds or less.`,
      gains: ['Space comes back without buying drives.', 'Smaller data also means shorter copies to a second site.'], tradeoffs: ['Data that is already compressed or encrypted by the application does not shrink at all.', 'Space is no longer a fixed number. Someone has to watch real use, because an array that promises more than it has can fill up suddenly.', 'It buys time, not an end to growth.'],
      prerequisites: [{ text: 'Compression is not already on for these volumes. If it is, this gains nothing.', met: 'unknown' }, { text: 'The maker\'s estimator has been run against your own volumes.', met: 'unknown' }], disruption: 'None. Volumes are converted in the background, best outside month-end.', alternatives: [{ id: 'add-capacity' }, 'Delete or archive first: old test copies are the usual surprise'],
      build(b) { for (const { d } of shrink) { const now = b.device(d.id); if (now?.config.usedTB && now.config.usedTB / (now.config.usableTB ?? 1) >= FULL) b.change('devices', d.id, { config: { ...now.config, usedTB: Math.round((now.config.usedTB / ratio) * 10) / 10 } }, { usedTB: 'Assumes the data shrinks to two thirds. Measure yours first.' }) } },
    } satisfies Proposal] : []),
    ...(grow.length ? [{
      id: 'add-capacity', area: 'capacity', effort: 'weeks', vendorNeutral: true, products: [...new Set(grow.map((x) => c.product(x.d)!.id))], title: `Add capacity to ${few(grow.map((x) => x.d))}`, pitch: `More drives bring ${names(grow.map((x) => x.d))} from ${percent(Math.max(...grow.map((x) => x.share)))} full to about two thirds, which leaves room for a year of growth and for protected copies.`,
      gains: ['The quickest sure way to stop worrying about a full array.', `${users(grow)} ${verb(c.workloadsOf(grow.flatMap((x) => c.usersOf(x.d.id))).map((w) => w.id), 'does', 'do')} not have to move.`], tradeoffs: ['Money spent on an aging array does not come back when it is replaced. Compare it with replacing now.', 'Many arrays need drives of the same type and size as those already inside.', 'Support charges usually rise with capacity.'],
      prerequisites: [{ text: 'There are free drive slots, and drives for this model are still sold.', met: 'unknown' }], disruption: 'None. Drives go in while it runs, and data spreads over them in the background.', alternatives: [{ id: 'data-reduction' }, ...grow.map((x) => ({ id: `replace-storage:${x.d.productId ?? x.d.id}` }))],
      build(b) { for (const { d } of grow) { const now = b.device(d.id); if (now?.config.usedTB && now.config.usedTB / (now.config.usableTB ?? 1) >= FULL) b.change('devices', d.id, { config: { ...now.config, usableTB: roundTB(now.config.usedTB / 0.65) } }, { usableTB: 'Brings it to about two thirds full.' }) } },
    } satisfies Proposal] : []),
  ]
}

function liveMirror(c: Ctx): Proposal[] {
  const parts = c.important.filter((p) => c.storageOf(p).length && !c.protections(p).some((x) => isSynchronous(x) || isContinuous(x))), arrays = [...new Set(parts.flatMap((p) => c.storageOf(p)))], home = c.siteOf(parts[0])
  if (!home || !arrays.length || arrays.length > 3 || arrays.some((d) => !keepable(c, d, 'active-active-storage') || d.siteId !== home.id)) return []
  const other = recoverySiteOf(c, home.id), trip = other && roundTrip(c, home.id, other.id), limit = c.catalog.limit('sync-rtt-max-ms-hyperswap', 1), far = tooFar(c, home.id, other?.id), stretch = !!other && !!trip && !far
  const servers = stretch && [...new Set(parts.map((p) => c.arch(c.hostOf(p))))].every((a) => c.env.devices.some((d) => d.siteId === other!.id && c.isServer(d) && c.arch(d) === a)), where = stretch ? `at ${other!.name}` : `in a second room at ${home.name}`
  return [{
    id: 'active-active-storage', area: 'availability', effort: 'months', vendorNeutral: arrays.every((d) => !/^ibm-/.test(d.productId ?? '')), products: [...new Set(arrays.map((d) => c.product(d)!.id))], title: `Keep the data live on two arrays, the second ${stretch ? `at ${other!.name}` : 'in another room'}`,
    pitch: `A twin of ${names(arrays)} ${where} holds every write before it is confirmed. If one array is lost, the servers carry on with the other within seconds.`, gains: ['No finished work is lost, and nobody has to decide anything.', `Either array can be updated or replaced in working hours.`],
    tradeoffs: [`It doubles the storage: a second array of the same kind, with its own drives, support and power.`, `Every write waits for the second array${trip && stretch ? `, a round trip of about ${Math.max(Math.round(trip.ms * 100) / 100, 0.01)} ms on top of today` : ''}. Batch jobs that write one record at a time feel it most.`, 'A deleted file is deleted on both sides at once. It is not a backup.', 'It needs a third place, however small, to decide which side goes on when the two lose sight of each other.', ...(stretch && !servers ? [`The data would be live at ${other!.name}, but servers are needed there as well before anything can run.`] : [])],
    prerequisites: [{ text: stretch ? `The round trip between ${home.name} and ${other!.name} stays under ${num(limit)} ms on both lines, measured and not worked out from a map.` : 'The second room has its own power, cooling and fire protection.', met: trip?.measured && stretch ? trip.ms <= limit : 'unknown' }, ...arrays.flatMap((d) => (d.config.usableTB ? [] : [{ text: `The size and load of ${d.name} are known.`, met: 'unknown' as const }])), { text: `Both arrays run a software level that includes it, and that level supports ${list([...new Set(parts.map((p) => c.hostOf(p)?.name ?? ''))])}.`, met: 'unknown' }],
    disruption: 'The second copy fills while everything runs. Servers need new paths, which most can take without a stop.', alternatives: [{ id: 'replicate-async', otherwise: 'Copying to a distant site a few minutes behind costs less per write and protects against more, but someone has to switch over' }, ...(far ? [far] : [])],
    build(b) {
      for (const d of arrays) {
        const now = b.device(d.id)
        if (!now) continue
        const users = b.c.usersOf(d.id), at = stretch && b.site(other!.id) ? other!.id : home.id, id = ensureArray(b, at, b.c.product(now)!.id, now.config.usedTB ?? dataOf(users), d.id)
        b.addLink({ a: d.id, b: id, kind: stretch ? 'dark-fibre' : 'fc', purpose: 'replication', count: 2, speedGb: 32, ...(stretch && b.site(at)?.distanceKm ? { distanceKm: b.site(at)!.distanceKm, encrypted: true } : {}), why: { count: 'Two routes that share no duct.' } })
        for (const h of new Set(users.map((p) => p.deviceId))) for (const f of ['A', 'B'] as const) if (stretch) b.addLink({ a: h, b: id, kind: 'fc', purpose: 'san', fabric: f, speedGb: 32, ...(b.site(at)?.distanceKm ? { distanceKm: b.site(at)!.distanceKm } : {}), why: { speedGb: 'Runs through the fabric that joins both sites.' } })
        b.addProtection({ name: b.freeName(`${d.name} live on two arrays`), kind: 'active-active', scope: { deviceIds: [d.id] }, fromDeviceId: d.id, toDeviceId: id, toSiteId: at, rpoMin: 0, automated: true })
      }
    },
  }]
}

function relaxMirror(c: Ctx, found: Raised[]): Proposal[] {
  return found.filter((f) => f.ruleId === 'sync-distance').flatMap((f) => {
    const x = byId(c.env.protections, f.id.slice('sync-distance:'.length)), to = x && (c.sites.get(x.toSiteId ?? '') ?? c.siteOf(c.devices.get(x.toDeviceId ?? '')))
    if (!x || !to) return []
    return [{
      id: `run-behind:${x.id}`, area: 'network', effort: 'weeks', vendorNeutral: true, products: [], title: `Let ${x.name} run a few minutes behind`, pitch: `The application stops waiting for ${to.name}. Changes are sent on right after, over the same line.`,
      gains: ['Writes finish at the speed of the local array again.', 'The distance is no longer outside what the maker supports.', 'A slow or broken line no longer slows the business down.'], tradeoffs: ['If the main site is lost, the last minutes of work are lost with it. The business has to agree to that.', 'Going over to the other site is a decision someone takes. It no longer happens by itself.', 'The switch from one method to the other means building the copy again, and for those days there is no second copy.'],
      prerequisites: [{ text: 'The owners of the applications accept losing up to five minutes of work.', met: (() => { const t = c.workloadsOf(c.guests.filter((p) => c.protections(p).includes(x))).map((w) => w.rpoTargetMin).filter((n): n is number => n !== undefined); return t.length ? Math.min(...t) >= 5 : 'unknown' })() }],
      disruption: 'None for users. The second copy is out of date while it is rebuilt.', alternatives: ['Keep zero loss by placing a third array within reach, and copy on from there to the distant site'],
      build: (b) => b.change('protections', x.id, { kind: x.kind === 'db-replication' || x.kind === 'logical-replication' ? x.kind : 'async-mirror', rpoMin: 5, automated: false, name: x.name.replace(/metro|hyperswap|synchronous|sync/gi, (m) => (m === m.toUpperCase() ? 'ASYNC' : 'asynchronous')) }, { rpoMin: 'A usual result with a line of the right size.' }),
    } satisfies Proposal]
  })
}

export const storage = (c: Ctx, found: Raised[]): Proposal[] => [...consolidate(c), ...replace(c), ...space(c), ...liveMirror(c), ...relaxMirror(c, found)]
