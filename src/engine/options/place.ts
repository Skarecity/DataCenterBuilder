import type { Device, Partition, Site } from '@/model/environment'
import { isSnapshot } from '../drills-protection'
import { carries, EXTENDED_SUPPORT, type Ctx } from '../findings/context'
import { lockedOnline } from '../findings/cyber'
import { bestLevel, cannotRun } from '../findings/lifecycle'
import { shortName } from '../findings/text'
import type { Build, Reasons } from './build'
import { able, limitOf, needOf, otherModel, powerModel, renamed, roundMemory, roundTB } from './landing'
import { are, few } from './words'

/** Puts equipment in place: reuses what is there and good enough, replaces what is too small or too old, and adds the rest. */

type Arch = 'power' | 'x86' | 'z'
export const archOfPart = (c: Ctx, p: Partition): Arch => c.arch(c.hostOf(p)) ?? 'x86'
export const byArch = (c: Ctx, parts: Partition[]) => { const m = new Map<Arch, Partition[]>(); for (const p of parts) m.set(archOfPart(c, p), [...(m.get(archOfPart(c, p)) ?? []), p]); return m }
export const dataOf = (parts: Partition[]) => parts.reduce((n, p) => n + p.storage.reduce((m, s) => m + (s.usableTB ?? 0), 0), 0)

/** Where this client would recover: a site meant for it first, then any other building that is not a branch. */
export function recoverySiteOf(c: Ctx, homeId: string): Site | undefined {
  const others = c.env.sites.filter((s) => s.id !== homeId && s.kind !== 'cloud' && s.role !== 'cloud' && s.role !== 'branch')
  return others.find((s) => s.role === 'dr') ?? others.find((s) => s.role === 'ha') ?? others.find((s) => s.role === 'production') ?? others[0]
}
export function ensureRecoverySite(b: Build, homeId: string): string {
  return recoverySiteOf(b.c, homeId)?.id ?? b.addSite({
    name: b.freeName('Recovery site'), role: 'dr', kind: 'colo', distanceKm: 60, powerFeeds: 2, ups: true, generator: true,
    why: { distanceKm: 'Far enough that one event rarely takes both, near enough to drive to. Choose the real place with your own risks in mind.', kind: 'Rented space is the usual choice for a first recovery site.' },
  })
}
export function ensureCloudSite(b: Build, name: string, providerId: string): string {
  return b.env.sites.find((s) => s.kind === 'cloud' && s.providerId === providerId)?.id ?? b.addSite({ name: b.freeName(name), role: 'cloud', kind: 'cloud', providerId })
}

const dated = (c: Ctx, d: Device) => { const p = c.product(d); return p?.status === 'end-of-support' || (!!p?.lifecycle?.endOfSupport && p.lifecycle.endOfSupport < c.today) }

/** The server at a site that would carry these partitions, if there is one that is large enough, still supported, and able to start the `images` that are copied as they are. */
export const goodServer = (c: Ctx, siteId: string, arch: Arch, parts: Partition[], images = parts) => c.env.devices.find((d) => d.siteId === siteId && c.isServer(d) && c.arch(d) === arch && !parts.some((p) => p.deviceId === d.id) && !dated(c, d) && carries(c, d, parts) && !images.some((p) => cannotRun(c.catalog, p.osId, p.osVersion, d)))
/** One that is there but too small, too old, or unable to run the level, and that nothing in production needs. */
export const weakServer = (c: Ctx, siteId: string, arch: Arch) => c.env.devices.find((d) => d.siteId === siteId && c.isServer(d) && c.arch(d) === arch && !c.on(d.id).some((p) => p.purpose === 'production'))

/** Everything is in the box already, and only some of the processors are switched off. */
export const sleeper = (c: Ctx, siteId: string, arch: Arch, parts: Partition[], images = parts) => c.env.devices.find((d) => d.siteId === siteId && c.arch(d) === arch && c.isServer(d) && (d.config.coresActive ?? Infinity) < (d.config.coresInstalled ?? 0) && !parts.some((p) => p.deviceId === d.id) && !dated(c, d)
  && !carries(c, d, parts) && carries(c, { ...d, config: { ...d.config, coresActive: undefined } }, parts) && !images.some((p) => cannotRun(c.catalog, p.osId, p.osVersion, d)))
/** Switches on what these partitions need beside the work that stays. */
export function wake(b: Build, id: string, parts: Partition[]) {
  const d = b.device(id)
  if (!d) return
  const need = Math.ceil(b.c.on(id).filter((p) => !parts.includes(p) && (p.purpose === 'production' || p.kind === 'vios')).concat(parts).reduce((n, p) => n + (p.cores ?? 0), 0))
  if (need > (d.config.coresActive ?? d.config.coresInstalled ?? Infinity)) b.change('devices', id, { config: { ...d.config, coresActive: Math.min(need, d.config.coresInstalled ?? need) } }, { coresActive: `What ${parts.map((p) => p.name).slice(0, 4).join(', ')} use today, beside the work that is already there.` })
}

/** The model and size a new server for these partitions should have. */
export function serverFor(c: Ctx, arch: Arch, parts: Partition[], old?: string, standIn: Partition[] = []) {
  const need = needOf(c, parts, arch === 'power'), like = old ?? c.product(c.hostOf(parts[0]!))?.id
  if (arch === 'power') { const m = powerModel(c, like, [...parts, ...standIn], need); return { productId: m.id, coresInstalled: m.coresInstalled, coresActive: need.cores, memoryGB: need.memoryGB, guessed: need.guessed, open: need.open } }
  return { productId: otherModel(c, arch, like), coresInstalled: need.cores, coresActive: undefined, memoryGB: need.memoryGB, guessed: need.guessed, open: need.open }
}
type Size = Partial<Pick<Device['config'], 'coresInstalled' | 'coresActive' | 'memoryGB'>>
/** The size to write down for a new server. Where nobody told us how large its systems are, a number would pass for a plan, so the size stays open and says so. */
export function sized(open: Partition[], config: Size, why: Reasons): { config: Size; why: Reasons } {
  if (!open.length) return { config, why }
  const note = { value: 'still to be sized', why: `We do not know how large ${few(open, 'systems')} ${are(open)}.` }
  return { config: {}, why: { memoryGB: note, ...(config.coresActive ? { coresActive: note } : {}) } }
}

/** `images` are the partitions that arrive as they are. The others get a partition of their own there, at any level that suits. */
export function ensureServer(b: Build, siteId: string, arch: Arch, partIds: string[], name: string, imageIds = partIds): string {
  const parts = b.parts(partIds), images = b.parts(imageIds), good = goodServer(b.c, siteId, arch, parts, images)
  if (good) { wire(b, good.id); return good.id }
  const asleep = sleeper(b.c, siteId, arch, parts, images)
  if (asleep) { wake(b, asleep.id, parts); wire(b, asleep.id); return asleep.id }
  const old = weakServer(b.c, siteId, arch), m = serverFor(b.c, arch, parts), site = b.site(siteId)!, names = parts.map((p) => p.name).slice(0, 4).join(', ')
  b.liftFor(imageIds, m.productId)
  const { config, why } = sized(m.open, { coresInstalled: m.coresInstalled, ...(m.coresActive ? { coresActive: m.coresActive } : {}), memoryGB: m.memoryGB }, { memoryGB: m.guessed ? 'Sized from the machine it stands in for, because the systems on it are not fully described.' : `Enough for ${names} at today's size, with a little over.`, ...(m.coresActive ? { coresActive: 'The cores in use today. Newer cores do more, so a proper sizing may need fewer.' } : {}) })
  let id: string
  if (old) { replaceServer(b, old.id, m.productId, config, why); id = old.id } else id = b.addDevice({ name: b.freeName(name), siteId, productId: m.productId, category: arch === 'z' ? 'mainframe' : 'server', role: site.role === 'production' ? 'Second server' : 'Recovery server', config, why })
  const hosts = new Set(parts.map((p) => p.deviceId)), virtual = arch === 'power' && [...hosts].some((h) => b.c.on(h).some((p) => p.kind === 'vios')) && !b.c.on(id).some((p) => p.kind === 'vios')
  if (virtual) for (const n of [1, 2]) addVios(b, id, `VIOS${n}-${b.device(id)!.name}`)
  wire(b, id)
  return id
}
/** Storage network when the site has storage to reach, and the user network in any case. */
function wire(b: Build, id: string) {
  const d = b.device(id)!
  if (b.env.devices.some((x) => x.siteId === d.siteId && b.c.isStorage(x)) && !b.env.links.some((l) => (l.a === id || l.b === id) && l.kind === 'fc')) b.attachSan(id)
  if (!b.env.links.some((l) => (l.a === id || l.b === id) && l.purpose === 'lan')) b.attachLan(id)
}
export function addVios(b: Build, deviceId: string, name: string, like?: Partition) {
  const to = like?.osVersion ?? bestLevel(b.catalog, 'ibm-vios', b.device(deviceId)?.productId, b.today)?.v.version
  return b.addPartition({ name: b.freeName(name), deviceId, kind: 'vios', osId: 'ibm-vios', ...(to ? { osVersion: to } : {}), cores: like?.cores ?? 0.5, memoryGB: like?.memoryGB ?? 8, purpose: 'infrastructure', why: { cores: like?.cores ? 'The same size as the first one.' : 'A usual starting size. Heavy network traffic needs more.' } })
}

export function replaceServer(b: Build, id: string, productId: string, config: Partial<Device['config']>, why: Reasons) {
  const d = b.device(id)!, { machineType: _m, serial: _s, firmware: _f, coresActive: _c, coresInstalled, memoryGB, ...keep } = d.config, on = b.c.on(id)
  const other = renamed(b.catalog, d.name, b.c.product(d)?.id ?? d.productId, productId)
  // What the old box had says nothing about a new one that is still to be sized.
  const was = typeof why.memoryGB === 'object' ? {} : { ...(coresInstalled ? { coresInstalled } : {}), ...(memoryGB ? { memoryGB } : {}) }
  b.change('devices', id, { productId, name: other === d.name ? other : b.freeName(other), label: undefined, u: undefined, config: { ...keep, ...was, ...config } }, { productId: `Takes the place of ${b.c.model(d)}.`, ...why })
  dropContract(b, id)
  b.liftFor(on.map((p) => p.id), productId)
  // A new server gets a fresh Virtual I/O Server installation, so there is no reason to carry an old level across.
  const io = bestLevel(b.catalog, 'ibm-vios', productId, b.today)?.v.version
  if (io && b.c.arch(b.device(id)) === 'power') b.liftTo(on.filter((p) => p.kind === 'vios' && p.osVersion !== io).map((p) => p.id), io, 'Installed new with the server.')
}
/** Large enough for what is on the machine today, and never smaller than what it replaces. */
export function sizeLike(c: Ctx, d: Device, parts: Partition[]) {
  const arch = c.arch(d) ?? 'x86', idle = !parts.length && arch === 'power' && c.env.partitions.some((p) => p.osId === 'ibm-i') && !c.env.partitions.some((p) => p.osId === 'ibm-aix' || p.osId === 'red-hat-enterprise-linux')
  // An empty Power server beside IBM i systems is there to take them over, so its successor has to be able to.
  const standIn: Partition[] = idle ? [{ id: `${d.id}:idle`, name: d.name, deviceId: d.id, kind: 'lpar', osId: 'ibm-i', storage: [], purpose: 'production', assumed: [], cores: d.config.coresActive ?? d.config.coresInstalled, memoryGB: d.config.memoryGB } as Partition] : []
  const m = serverFor(c, arch, parts, c.product(d)?.id, standIn)
  const active = arch === 'power' ? Math.max(d.config.coresActive ?? 0, m.coresActive ?? 0) : undefined
  return { productId: m.productId, open: m.open, config: { coresInstalled: Math.max(m.coresInstalled, active ?? d.config.coresInstalled ?? 0), ...(active ? { coresActive: active } : {}), memoryGB: Math.max(m.memoryGB, d.config.memoryGB ? roundMemory(d.config.memoryGB) : 0) } }
}

export function replaceArray(b: Build, id: string, productId: string) {
  const d = b.device(id)!, used = d.config.usedTB ?? dataOf(b.c.usersOf(id)), size = roundTB(Math.max(d.config.usableTB ?? 0, used / 0.6))
  b.change('devices', id, { productId, name: renamed(b.catalog, d.name, b.c.product(d)?.id ?? d.productId, productId), label: undefined, u: undefined, config: { usableTB: size, ...(used ? { usedTB: used } : {}), ...(d.config.powerFeeds ? { powerFeeds: d.config.powerFeeds } : {}), ...(able(b.c, productId, 'encryption-at-rest') ? { encrypted: true } : d.config.encrypted !== undefined ? { encrypted: d.config.encrypted } : {}) } }, { productId: `Takes the place of ${b.c.model(d)}.`, usableTB: 'Leaves about a third free for growth and locked copies, before any compression.' })
  dropContract(b, id)
  // Some new arrays mirror without data loss by another method than the one they replace. The last test proved the old one.
  if (!able(b.c, productId, 'active-active-storage') || limitOf(b.catalog, productId, /metro mirror.*not available/i).length === 0) return
  for (const x of b.env.protections.filter((p) => p.kind === 'sync-mirror' && (p.fromDeviceId === id || p.toDeviceId === id))) b.change('protections', x.id, { kind: 'active-active', name: x.name.replace(/metro mirror/i, 'Policy-based high availability'), lastTested: undefined, testTookMin: undefined }, { kind: `${b.catalog.nameOf(productId)} no longer offers the old way of mirroring.` })
}
/** Extended support on a machine that has left is money wasted. */
function dropContract(b: Build, id: string) { if (b.c.onExtension(id)) b.replaceWith({ ...b.env, software: b.env.software.filter((s) => !(s.on.id === id && s.label === EXTENDED_SUPPORT)) }) }

/** An array of this model at a site with room for the data. */
export function ensureArray(b: Build, siteId: string, productId: string, tb: number, not?: string): string {
  const free = (d: Device) => (d.config.usableTB === undefined ? Infinity : d.config.usableTB - (d.config.usedTB ?? 0))
  const had = b.env.devices.find((d) => d.siteId === siteId && d.id !== not && b.c.product(d)?.id === productId && free(d) >= tb)
  if (had) { if (had.config.usedTB !== undefined && tb) b.change('devices', had.id, { config: { ...had.config, usedTB: had.config.usedTB + tb } }); return had.id }
  const code = productId.split('-').at(-1)!, base = /flashsystem/.test(productId) ? `FS${code.toUpperCase()}` : /\d/.test(code) ? code.toUpperCase() : shortName(b.catalog.nameOf(productId)).split(' ').at(-1)!.toUpperCase()
  const id = b.addDevice({ name: b.freeName(`${base}-${b.site(siteId)!.role === 'production' ? 'B' : 'DR'}`), siteId, productId, category: 'storage-array', config: { usableTB: roundTB(tb / 0.65), usedTB: tb, ...(able(b.c, productId, 'encryption-at-rest') ? { encrypted: true } : {}) }, why: { usableTB: 'The data it receives, with about a third free.', productId: 'Both ends of a copy have to be able to work together, so this follows the array at the other end.' } })
  b.attachSan(id)
  return id
}

export const SNAP = { everyMin: 360, retentionDays: 30 }
/**
 * Turns on copies that nobody can delete, on an array that offers them. Does nothing when the array already keeps some for
 * everything that matters on it. Locked backups elsewhere do not count: going back from those takes days, not minutes.
 */
export function lockCopies(b: Build, arrayId: string, feature: string) {
  const d = b.device(arrayId), users = d ? b.c.usersOf(arrayId).filter((p) => b.c.important.includes(p)) : []
  if (!d || !able(b.c, b.c.product(d)?.id, 'immutable-copy') || users.every((p) => lockedOnline(b.c, p).some(isSnapshot))) return
  const { usedTB, usableTB } = d.config
  if (usedTB && usableTB) b.change('devices', arrayId, { config: { ...d.config, usedTB: Math.min(usableTB, Math.round(usedTB * 1.15 * 10) / 10) } }, { usedTB: 'Allows 15% for the changed data that a month of copies holds on to. Measure your own rate of change.' })
  b.addProtection({ name: b.freeName(`${feature} on ${d.name}`), kind: 'immutable-snapshot', scope: { deviceIds: [arrayId] }, fromDeviceId: arrayId, ...SNAP, immutable: true, why: { everyMin: 'Every six hours. More often costs little until the space runs out.', retentionDays: 'Longer than intruders usually stay hidden.' } })
}
/** What the maker calls its locked copies. */
export function lockName(c: Ctx, d: Device): string {
  const p = c.product(d), add = (p?.addOns ?? []).find((a) => (a.unlocks ?? []).includes('immutable-copy'))
  const inner = /licen[cs]e/i.test(add?.name ?? '') && /\(([^)]+)\)/.exec(add!.name)?.[1] // "Resilience licence (Safeguarded Copy)"
  return inner ? inner : add ? shortName(add.name) : /^ibm-/.test(p?.id ?? '') ? 'Safeguarded copies' : 'Locked copies'
}

/** A partition kept ready to take over. It is small until the day it is needed. */
export function ensureStandby(b: Build, part: Partition, hostId: string, purpose: 'ha' | 'dr'): string {
  const had = b.c.on(hostId).find((p) => p.osId === part.osId && p.purpose === purpose && p.name.startsWith(part.name))
  if (had) return had.id
  const host = b.device(hostId), cloud = b.site(host?.siteId)?.kind === 'cloud', stuck = cannotRun(b.catalog, part.osId, part.osVersion, host)
  const level = (stuck && bestLevel(b.catalog, part.osId!, host, b.today, part.osVersion)?.v.version) || part.osVersion
  return b.addPartition({
    name: b.freeName(`${part.name}-${purpose.toUpperCase()}`), deviceId: hostId, kind: cloud ? 'cloud-instance' : part.kind, ...(part.osId ? { osId: part.osId } : {}), ...(level ? { osVersion: level } : {}),
    cores: part.cores ? Math.max(0.25, Math.round(part.cores) / 4) : undefined, memoryGB: part.memoryGB, purpose, storage: [{ deviceId: hostId, via: cloud ? 'cloud' : 'internal', ...(dataOf([part]) ? { usableTB: dataOf([part]) } : {}) }],
    why: { ...(stuck && level ? { osVersion: `${b.catalog.nameOf(b.c.product(host)?.id)} does not run ${part.osVersion}.` } : {}), cores: part.cores ? `A quarter of ${part.name}, enough to keep up with changes. It is raised to full size on the day it takes over.` : { value: 'still to be sized', why: `We do not know how many cores ${part.name} uses. A quarter of them is usually enough to keep up with changes.` } },
  })
}
