import type { Device, Partition, Protection, StorageAttach } from '@/model/environment'
import { targetOf } from './drills-protection'
import { arrayWrite, destage, writeHops } from './flows-array'
import { travel, type Ctx } from './flows-context'
import { hostSide, thinking } from './flows-host'
import type { Hop } from './flows-types'
import { isStorage, LAN, SAN, type Purpose } from './graph'

/** Writes that end up in two places: which copy the application waits for, and which it does not. */

function route(ctx: Ctx, a: string, b: string, last: readonly Purpose[]) {
  return ctx.g.path(a, b, ['replication']) ?? ctx.g.path(a, b, ['replication', ...SAN]) ?? ctx.g.path(a, b, ['replication', ...SAN, ...last])
}

function unknownTarget(ctx: Ctx, p: Protection, from: string, waiting: boolean): Hop[] {
  ctx.caveats.add(`Where ${p.name} keeps its second copy is not recorded, so that part of the path is not shown.`)
  return [{ deviceId: from, component: 'controller', waiting, basis: 'typical', title: 'Second copy is made', what: `${p.name} sends the write to a second copy. The environment does not say where that is.`, why: waiting ? 'The application waits for it, so its distance matters to every write.' : 'The application does not wait for it, so the copy runs slightly behind.' }]
}

/** Array to array, over the replication links. */
function arrayTrip(ctx: Ctx, p: Protection, from: string, to: Device, via: StorageAttach['via'], waiting: boolean): Hop[] {
  const path = route(ctx, from, to.id, ['wan', 'lan']), [a, b] = [ctx.name(from), to.name], sites = [ctx.siteName(from), ctx.siteName(to.id)]
  const why = p.kind === 'active-active'
    ? `Both arrays present the same volumes. If ${a} is lost, servers carry on with ${b}.`
    : waiting ? 'If the first array is destroyed a moment later, no confirmed work is lost.' : 'Sending later keeps distance from slowing the application. Whatever has not yet been sent when a disaster strikes is lost.'
  return [
    ...travel(ctx, from, to.id, path, {
      waiting, cargo: 'the write',
      first: { component: 'controller', title: waiting ? 'Array sends second copy' : 'Array sends copy later', what: waiting ? `Before confirming anything, ${a} sends the write to ${b}${sites[0] === sites[1] ? '' : ` at ${sites[1]}`}.` : `${a} sends the change to ${b}${sites[0] === sites[1] ? '' : ` at ${sites[1]}`} after the application has already been answered.`, why },
    }),
    ...arrayWrite(ctx, to.id, via, waiting),
    ...travel(ctx, to.id, from, path && [...path].reverse(), {
      waiting, back: true, cargo: 'the confirmation',
      first: { component: 'controller', title: 'Second array confirms', what: `${b} tells ${a} that it holds the write safely.`, why: waiting ? 'The application is still waiting. This trip back is the other half of what distance costs.' : 'The first array keeps track of what has arrived, so it can catch up after a break in the link.' },
    }),
  ]
}

/** Server to server: the database or its journal, over the network. */
function hostTrip(ctx: Ctx, p: Protection, part: Partition, to: Device, waiting: boolean): Hop[] {
  const from = part.deviceId, path = route(ctx, from, to.id, LAN), log = part.osId === 'ibm-i' ? 'journal entries' : 'log records'
  const standby = ctx.env.partitions.find((x) => x.deviceId === to.id && x.kind !== 'vios' && x.osId === part.osId && x.id !== part.id)
  const there = { deviceId: to.id, ...(standby ? { partitionId: standby.id } : {}), waiting }, who = standby?.name ?? to.name, both = p.kind === 'db-active-active'
  const hops: Hop[] = [
    ...travel(ctx, from, to.id, path, {
      waiting, cargo: 'the change',
      first: { partitionId: part.id, component: 'adapter', title: both ? 'Change goes to both' : 'Database sends its changes', what: both ? `${part.name} sends the same row change to ${who} before it reports success.` : `${p.name} reads the ${log} on ${part.name} and sends them to ${who} over the network.`, why: both ? 'Both databases are always the same, so applications can use either one.' : 'Only changes travel, not whole disks, and the arrays on each side can be of different makes.' },
    }),
    { ...there, component: 'processor', title: both ? 'Other database applies it' : 'Second server receives it', what: both ? `The database on ${who} makes the same change and holds the same locks.` : `${who} stores the ${log} as they arrive.`, why: both ? 'If one database stops, the other already has every confirmed change.' : 'Once here, the change survives the loss of the first site.', us: { min: 20, max: 200 }, basis: 'typical' },
    ...travel(ctx, to.id, from, path && [...path].reverse(), {
      waiting, back: true, cargo: 'the confirmation',
      first: { component: 'adapter', title: 'Second server confirms', what: `${who} tells ${part.name} that the change has arrived.`, why: waiting ? 'The application is still waiting for this answer.' : 'This is how the lag between the two copies is measured.' },
    }),
  ]
  if (!both) hops.push({ ...there, component: 'processor', waiting: false, title: 'Copy is brought up', what: `${who} applies the changes to its own live copy of the database, in the order they were made.`, why: 'The copy can be read for reports while it is kept up to date. Objects that are not journaled or logged have to be copied some other way.', basis: 'typical' })
  return hops
}

const twoTrips = 'Shown as one round trip to the second array for each write. Some products and distances need two, which doubles the cost of distance.'

/** Hops for the second copy. */
function trip(ctx: Ctx, p: Protection, part: Partition, attach: StorageAttach, waiting: boolean): { hops: Hop[]; after: Hop[] } {
  const target = targetOf(ctx.env, p, part, ctx.catalog).device
  const arrays = ['active-active', 'sync-mirror', 'async-mirror'].includes(p.kind)
  const from = arrays ? (p.fromDeviceId ?? attach.deviceId) : part.deviceId
  if (!target || target.id === from) return { hops: unknownTarget(ctx, p, from, waiting), after: [] }
  if (!arrays) return { hops: hostTrip(ctx, p, part, isStorage(target, ctx.catalog) ? ctx.env.devices.find((d) => d.siteId === target.siteId && d.id !== part.deviceId && ctx.is(d.id, 'server', 'mainframe')) ?? target : target, waiting), after: [] }
  if (waiting) ctx.caveats.add(twoTrips)
  return { hops: arrayTrip(ctx, p, from, target, attach.via, waiting), after: destage(ctx, target.id) }
}

export function replicatedWrite(ctx: Ctx, p: Protection, part: Partition, attach: StorageAttach): Hop[] {
  const target = targetOf(ctx.env, p, part, ctx.catalog).device
  if (p.kind === 'host-mirror' && target && isStorage(target, ctx.catalog)) {
    // The server writes to both arrays at once, so only the slower leg, the one farther away, sets the wait.
    const near = hostSide(ctx, part, attach, 'write'), far = hostSide(ctx, part, { ...attach, deviceId: target.id }, 'write')
    ctx.caveats.add(`${part.name} writes to both arrays at the same moment. The wait shown is for ${target.name}, taken to be the slower of the two.`)
    return [
      ...thinking(ctx, part, 'write'),
      ...[...near.out, ...arrayWrite(ctx, attach.deviceId, attach.via, false)].map((h) => ({ ...h, waiting: false })),
      ...far.out, ...arrayWrite(ctx, target.id, attach.via, true), ...far.back('the confirmation'),
      ...destage(ctx, attach.deviceId, attach.via), ...destage(ctx, target.id, attach.via),
    ]
  }
  const second = trip(ctx, p, part, attach, true), w = writeHops(ctx, part, attach, second.hops)
  return [...w.waiting, ...w.after, ...second.after]
}

export function asyncReplication(ctx: Ctx, p: Protection, part: Partition, attach: StorageAttach): Hop[] {
  const w = writeHops(ctx, part, attach), second = trip(ctx, p, part, attach, false)
  if (p.rpoMin === undefined) ctx.caveats.add(`How far ${p.name} runs behind is not recorded. That delay is the amount of work lost in a disaster.`)
  return [...w.waiting, ...w.after, ...second.hops, ...second.after]
}
