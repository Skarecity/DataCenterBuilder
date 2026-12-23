import type { Device, Partition, Protection, Site, StorageAttach } from '@/model/environment'
import { targetOf } from './drills-protection'
import { arrayWrite, destage, writeHops, type Second } from './flows-array'
import { Ctx, travel, waitOf } from './flows-context'
import { hostSide, hypervisor } from './flows-host'
import { readingNeeds, receiver, techniqueOf, type Technique } from './flows-technique'
import { capital, minutes } from './flows-text'
import type { Hop } from './flows-types'
import { archOf, isServer, isStorage, LAN, SAN, type Purpose } from './graph'

/** Writes that end up in two places: which copy the application waits for, and which it does not. */

interface Ends { technique: Technique; from: string; to?: Device; site?: Site; store?: string; any?: boolean }

/** Who sends and who receives, as far as the environment says. */
function ends(ctx: Ctx, p: Protection, part: Partition, attach: StorageAttach): Ends {
  const technique = techniqueOf(p, part, ctx.catalog), t = targetOf(ctx.env, p, part, ctx.catalog), from = technique === 'array' ? p.fromDeviceId ?? attach.deviceId : part.deviceId
  let to = t.device, any = false
  const store = technique === 'machine' && to && isStorage(to, ctx.catalog) ? to.id : undefined
  if (to && technique !== 'array' && technique !== 'disks' && isStorage(to, ctx.catalog)) {
    // The record names an array, but servers copy to servers: the one that uses this array, if only one does.
    const users = new Set(ctx.env.partitions.filter((x) => x.kind !== 'vios' && x.deviceId !== from && x.storage.some((s) => s.deviceId === to!.id)).map((x) => x.deviceId))
    const arch = archOf(ctx.dev(from)!, ctx.env, ctx.catalog), site = to.siteId
    // Any server at the other end can take in a copy that a hypervisor makes, so one of them stands for all.
    const able = technique === 'machine' ? ctx.env.devices.filter((d) => d.siteId === site && d.id !== from && isServer(d, ctx.catalog) && archOf(d, ctx.env, ctx.catalog) === arch) : []
    any = able.length > 1
    to = users.size === 1 ? ctx.dev([...users][0]) : able[0]
  }
  return { technique, from, ...(to && to.id !== from ? { to } : {}), ...(t.site ? { site: t.site } : {}), ...(store ? { store } : {}), ...(any ? { any } : {}) }
}

/** True, false, or undefined when the other end is not recorded. */
function twoSites(ctx: Ctx, e: Ends): boolean | undefined {
  const there = e.to?.siteId ?? e.site?.id
  return there === undefined ? undefined : there !== ctx.dev(e.from)?.siteId
}

/** What a copy that runs behind is called, which depends on where it goes. */
export function copyTitle(ctx: Ctx, p: Protection, part: Partition, attach: StorageAttach): string {
  const e = ends(ctx, p, part, attach), apart = twoSites(ctx, e)
  return apart ? 'Copy to second site' : apart === undefined ? 'Copy that runs behind' : e.technique === 'array' ? 'Copy to second array' : 'Copy to second server'
}

function unknownTarget(ctx: Ctx, p: Protection, e: Ends, waiting: boolean): Hop[] {
  const place = twoSites(ctx, e) ? ` at ${e.site!.name}` : ''
  ctx.caveats.add(`${place ? 'Which machine' : 'Where'} ${p.name} keeps its second copy${place ? ` on${place}` : ''} is not recorded, so that part of the path is not shown.`)
  return [{ deviceId: e.from, component: 'controller', waiting, basis: 'typical', title: 'Second copy is made', what: `${p.name} sends the write to a second copy${place}. The environment does not say ${place ? 'which machine holds it' : 'where that is'}.`, why: waiting ? 'The application waits for it, so its distance matters to every write.' : 'The application does not wait for it, so the copy runs slightly behind.' }]
}

/** Array to array, over the replication links. */
function arrayTrip(ctx: Ctx, p: Protection, from: string, to: Device, via: StorageAttach['via'], waiting: boolean): Hop[] {
  const route = (...more: Purpose[]) => ctx.g.path(from, to.id, ['replication', ...more])
  const path = route() ?? route(...SAN) ?? route(...SAN, 'wan', 'lan'), [a, b] = [ctx.name(from), to.name], place = ctx.siteName(from) === ctx.siteName(to.id) ? '' : ` at ${ctx.siteName(to.id)}`
  const why = p.kind === 'active-active'
    ? `Both arrays present the same volumes. If ${a} is lost, servers carry on with ${b}.`
    : waiting ? 'If the first array is destroyed a moment later, no confirmed work is lost.' : 'Sending later keeps distance from slowing the application. Whatever has not yet been sent when a disaster strikes is lost.'
  return [
    ...travel(ctx, from, to.id, path, {
      waiting, cargo: 'the write',
      first: { component: 'controller', title: waiting ? 'Array sends second copy' : 'Array sends copy later', what: waiting ? `While it stores the write itself, ${a} also sends it to ${b}${place}. It confirms nothing until both arrays hold the data.` : `${a} sends the change to ${b}${place} after the application has already been answered.`, why },
    }),
    ...arrayWrite(ctx, to.id, via, waiting),
    ...travel(ctx, to.id, from, path && [...path].reverse(), {
      waiting, back: true, cargo: 'the confirmation',
      first: { component: 'controller', title: 'Second array confirms', what: `${b} tells ${a} that it holds the write safely.`, why: waiting ? 'The application is still waiting. This trip back is the other half of what distance costs.' : 'The first array keeps track of what has arrived, so it can catch up after a break in the link.' },
    }),
  ]
}

type Words = Pick<Hop, 'title' | 'what' | 'why'>
interface Story { send: Words; receive: Words & Pick<Hop, 'us'>; after?: Words }

/** What is sent, what happens to it, and what stands at the other end. */
function story(ctx: Ctx, p: Protection, part: Partition, who: string, technique: Technique, waiting: boolean, safe: string): Story {
  const other = 'Only changes travel, not whole disks, and the storage on each side can be of different makes.', settled = 'Depending on the setting, it answers once they are in memory or once they are on disk.'
  if (technique === 'both') {
    return {
      send: { title: 'Change goes to both', what: `${part.name} sends the same row change to ${who} before it reports success.`, why: 'Both databases are always the same, so applications can use either one.' },
      receive: { title: 'Other database applies it', what: `The database on ${who} makes the same change and holds the same locks.`, why: 'If one database stops, the other already has every confirmed change.', us: { min: 20, max: 200 } },
    }
  }
  if (technique === 'disks') {
    const os = part.osId === 'ibm-i' ? 'IBM i' : part.osId === 'ibm-aix' ? 'AIX' : 'The operating system'
    return {
      send: { title: 'Server sends same write', what: `While its own disks take the write, ${os === 'The operating system' ? 'the operating system' : os} on ${part.name} sends it to ${who} over the network.`, why: 'The server keeps the two sets of disks the same by itself, so the storage on each side can be of different makes.' },
      receive: { title: 'Second server stores it', what: `${who} writes the data to the disks that hold the second copy.`, why: safe, us: { min: 30, max: 500 } },
      after: { title: 'Second copy stays closed', what: `No program on ${who} uses the second copy until that server takes over. Then the disks are opened there and the application is started.`, why: 'It repeats every change to the disks, including damage and deletions, so it does not replace a backup.' },
    }
  }
  if (technique === 'journal') {
    return {
      send: { title: 'Journal entries are sent', what: waiting ? `While ${part.name} writes the change to its own journal, the same journal entries go to ${who} over the network.` : `${p.name} sends the journal entries written on ${part.name} to ${who} over the network.`, why: `The journal lists every change in order. ${other}` },
      receive: { title: 'Second server receives them', what: `${who} takes in the journal entries.${waiting ? ` ${settled}` : ''}`, why: safe, us: waiting ? { min: 20, max: 500 } : { min: 20, max: 200 } },
      after: { title: 'Copy is brought up', what: `${p.name} applies the journal entries to a live copy of the database on ${who}, in the order the changes were made.`, why: 'The copy can be read for reports while it is kept up to date. Objects that are not journaled are copied whole, some time later.' },
    }
  }
  return {
    send: { title: 'Database sends its log', what: waiting ? `While the database on ${part.name} writes the change to its own log, it sends the same log records to ${who} over the network.` : `${p.name} sends the log records of the change from ${part.name} to ${who} over the network.`, why: other },
    receive: { title: 'Second server receives it', what: `${who} takes in the log records.${waiting ? ` ${settled}` : ''}`, why: safe, us: waiting ? { min: 20, max: 500 } : { min: 20, max: 200 } },
    after: { title: 'Standby applies the changes', what: `A standby database is running on ${who}. It applies the log records to its own copy, in the order the changes were made.`, why: `Because it is already running and up to date, it can take over quickly. ${readingNeeds(ctx.env, p, part, ctx.workload.productId)}` },
  }
}

/** Server to server over the network, whatever the servers send each other. */
const overNetwork = (ctx: Ctx, a: string, b: string) => ctx.ip.path(a, b, ['replication']) ?? ctx.ip.path(a, b, ['replication', ...LAN]) ?? ctx.ip.path(a, b, ['replication', ...LAN, ...SAN])

/** What the copy survives depends on where the two ends stand, and on whether they share an array. */
function survives(ctx: Ctx, part: Partition, to: Device, standby?: Partition): string {
  const from = ctx.dev(part.deviceId)!, shared = standby?.storage.map((s) => s.deviceId).find((id) => id !== to.id && part.storage.some((s) => s.deviceId === id))
  if (shared) ctx.caveats.add(`${part.name} and ${standby!.name} both keep their data on ${ctx.name(shared)}. Losing that array loses both copies.`)
  if (from.siteId !== to.siteId) return `Once here, the change survives the loss of ${ctx.siteName(from.id)}.`
  return `Once here, the change survives the loss of ${from.name}. ${shared ? `It does not survive the loss of ${ctx.name(shared)}, because both copies are on it.` : `Both copies are at ${ctx.siteName(from.id)}, so losing the building loses both.`}`
}

function serverTrip(ctx: Ctx, p: Protection, part: Partition, to: Device, technique: Technique, waiting: boolean): Hop[] {
  const from = part.deviceId, path = overNetwork(ctx, from, to.id), found = receiver(ctx.env, p, part, to, technique), standby = found.part, who = standby?.name ?? to.name
  if (!standby) ctx.caveats.add(`Which partition on ${to.name} receives the copy is not recorded.`)
  else if (!found.sure) ctx.caveats.add(`${standby.name} is taken to be the receiving side, because it is the only partition recorded on ${to.name}.`)
  const there = { deviceId: to.id, ...(standby ? { partitionId: standby.id } : {}), waiting, basis: 'typical' as const, component: 'processor' as const }
  const { send, receive, after } = story(ctx, p, part, who, technique, waiting, survives(ctx, part, to, standby))
  return [
    ...travel(ctx, from, to.id, path, { waiting, cargo: 'the change', first: { partitionId: part.id, component: 'adapter', ...send } }),
    { ...there, ...receive },
    ...travel(ctx, to.id, from, path && [...path].reverse(), {
      waiting, back: true, cargo: 'the confirmation',
      first: { component: 'adapter', title: 'Second server confirms', what: `${who} tells ${part.name} that the change has arrived.`, why: waiting ? 'The application is still waiting for this answer.' : 'This is how the lag between the two copies is measured.' },
    }),
    ...(after ? [{ ...there, ...after, waiting: false }] : []),
  ]
}

/** A virtual machine copied by its hypervisor. The guest takes no part, and its copy is switched off. */
function machineTrip(ctx: Ctx, p: Protection, part: Partition, { to, store: kept, any }: Ends & { to: Device }, waiting: boolean): Hop[] {
  const from = part.deviceId, me = ctx.name(from), hv = hypervisor(ctx, part).name, basis = 'typical' as const, apart = ctx.dev(from)?.siteId !== to.siteId, place = apart ? ` at ${ctx.siteName(to.id)}` : ''
  const often = p.rpoMin ? `Often enough to stay within ${minutes({ min: p.rpoMin, max: p.rpoMin })}, ` : waiting ? 'At the same time, ' : 'Shortly afterwards, or on a schedule, '
  const used = (parts: Partition[]) => [...new Set(parts.flatMap((x) => x.storage.map((s) => s.deviceId)))].filter((id) => ctx.dev(id) && id !== to.id), near = used(ctx.env.partitions.filter((x) => x.deviceId === to.id))
  const stores = near.length ? near : used(ctx.env.partitions.filter((x) => ctx.dev(x.deviceId)?.siteId === to.siteId && x.deviceId !== from)), store = kept ?? (stores.length === 1 ? stores[0] : undefined)
  if (any) ctx.caveats.add(`Any of the servers at ${ctx.siteName(to.id)} can receive the copy. ${to.name} stands for all of them here.`)
  return [
    { deviceId: from, component: 'processor', waiting, basis, title: 'Changed blocks are noted', what: `${capital(hv)} on ${me} keeps track of which blocks on the disks of ${part.name} have changed.`, why: `${part.name} takes no part in this, so it works for any operating system and any application.` },
    ...travel(ctx, from, to.id, overNetwork(ctx, from, to.id), {
      waiting, cargo: 'the changed blocks',
      first: { component: 'adapter', title: 'Hypervisor sends changed blocks', what: `${often}${p.name} sends the changed blocks from ${me} to ${to.name}${place} over the network.`, why: 'Only what has changed travels, not whole disks. Whatever has not yet been sent when a disaster strikes is lost.' },
    }),
    { deviceId: to.id, ...(store ? { toDeviceId: store } : {}), component: 'drive', waiting, basis, title: 'Replica disks are updated', what: `${to.name} writes the blocks to a second set of disks${store ? ` on ${ctx.name(store)}` : place}.`, why: 'The replica moves from one complete state to the next, so an update that breaks off halfway does not spoil it.' },
    { deviceId: to.id, component: 'other', waiting: false, basis, title: 'Second machine stays off', what: `The copy of ${part.name} is not running. ${p.automated ? 'A recovery plan starts it once someone decides that' : 'Someone has to start it when'} ${apart ? ctx.siteName(from) : me} is lost.`, why: 'Nothing can read the copy or work on it until then. When it starts, it is like a machine that comes back after a power cut.' },
  ]
}

/** The second copy, and what happens to it once the application has its answer. */
function secondCopy(ctx: Ctx, p: Protection, part: Partition, attach: StorageAttach, waiting: boolean): { second: Second; after: Hop[] } {
  const e = ends(ctx, p, part, attach), { to, from, technique } = e, by = technique === 'array' ? 'array' as const : 'server' as const
  if (!to) return { second: { by, hops: unknownTarget(ctx, p, e, waiting) }, after: [] }
  if (technique === 'array') {
    if (waiting) ctx.caveats.add('Shown as one round trip to the second array for each write. Some products and distances need two, which doubles the cost of distance.')
    return { second: { by, hops: arrayTrip(ctx, p, from, to, attach.via, waiting) }, after: destage(ctx, to.id) }
  }
  if (technique === 'disks' && isStorage(to, ctx.catalog)) {
    const far = hostSide(ctx, part, { ...attach, deviceId: to.id }, 'write')
    return { second: { by, hops: [...far.out, ...arrayWrite(ctx, to.id, attach.via, waiting), ...far.back('the confirmation')] }, after: destage(ctx, to.id, attach.via) }
  }
  const hops = technique === 'machine' ? machineTrip(ctx, p, part, { ...e, to }, waiting) : serverTrip(ctx, p, part, to, technique, waiting)
  return waiting ? { second: { by, hops: hops.filter((h) => h.waiting) }, after: hops.filter((h) => !h.waiting) } : { second: { by, hops }, after: [] }
}

export function replicatedWrite(ctx: Ctx, p: Protection, part: Partition, attach: StorageAttach): Hop[] {
  const { second, after } = secondCopy(ctx, p, part, attach, true), w = writeHops(ctx, part, attach, second)
  if (second.hops.some((h) => h.us)) ctx.caveats.add('Both copies are written at the same time, so only the slower of the two counts in the time shown.')
  return [...w.waiting, ...w.after, ...after]
}

/** `live`: a synchronous copy that the same write also has to wait for. */
export function asyncReplication(ctx: Ctx, p: Protection, part: Partition, attach: StorageAttach, live?: Protection): Hop[] {
  let also: Second | undefined
  if (live) {
    const { by, hops } = secondCopy(new Ctx(ctx.env, ctx.catalog, ctx.workload), live, part, attach, true).second, us = waitOf(hops), to = ends(ctx, live, part, attach).to
    also = { by, hops: [{ deviceId: to?.id ?? part.deviceId, component: 'controller', waiting: true, basis: 'typical', title: 'Other copy confirms too', what: `At the same time, ${live.name} puts the change on ${to?.name ?? 'a second copy'}. The write is confirmed only when that copy has it as well.`, why: 'This copy is the one the application waits for. The flow of a write to two places shows it step by step.', ...(us.max > us.min ? { us } : {}) }] }
  }
  const w = writeHops(ctx, part, attach, also), { second, after } = secondCopy(ctx, p, part, attach, false)
  if (p.rpoMin === undefined) {
    ctx.caveats.add(`How far ${p.name} runs behind is not recorded. That delay is the amount of work lost in a disaster.`)
    if (p.kind === 'db-replication') ctx.caveats.add(`Whether ${part.name} waits for this copy is not recorded, so it is shown as not waiting.`)
  }
  return [...w.waiting, ...w.after, ...second.hops, ...after]
}
