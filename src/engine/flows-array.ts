import type { Partition, StorageAttach } from '@/model/environment'
import type { Ctx } from './flows-context'
import { hostSide, thinking } from './flows-host'
import type { Hop } from './flows-types'
import { categoryOf, isStorage, SAN } from './graph'

/** The storage half of a request: controllers, their protected cache, and the flash behind them. */

/** What this family calls its two controllers. */
export function controllerWord(ctx: Ctx, id: string): string {
  const p = ctx.dev(id)?.productId ?? ''
  return /^ibm-(flashsystem|storwize)/.test(p) ? 'canister' : /^ibm-svc/.test(p) ? 'node' : 'controller'
}

const isFile = (via: string) => via === 'nfs' || via === 'smb'

/** Arrays sold with spinning disk as well as flash. */
const mayHaveDisk = (ctx: Ctx, id: string) => !/flashsystem|flasharray|flashblade|powermax|powerstore|netapp-aff|ds8950|ds8910|ds8a/.test(ctx.dev(id)?.productId ?? '')

function warnDisk(ctx: Ctx, id: string) {
  if (mayHaveDisk(ctx, id)) ctx.caveats.add(`Assumes the data in ${ctx.name(id)} is on flash. If it is on spinning disk, a read that misses the cache takes about 3 to 10 milliseconds.`)
}

/** Arrays that could sit behind a virtualizer: on its SAN, and used by no partition directly. */
function backEnd(ctx: Ctx, id: string): string | undefined {
  const used = new Set(ctx.env.partitions.flatMap((p) => p.storage.map((s) => s.deviceId)))
  const found = ctx.env.devices.filter((d) => d.id !== id && isStorage(d, ctx.catalog) && !used.has(d.id) && d.siteId === ctx.dev(id)?.siteId && ctx.g.path(id, d.id, SAN))
  return found.length === 1 ? found[0]!.id : undefined
}

function arrayRead(ctx: Ctx, id: string, attach: StorageAttach, hit: boolean): Hop[] {
  const name = ctx.name(id), ctl = controllerWord(ctx, id), at = { deviceId: id, waiting: true }
  if (attach.via === 'cloud') {
    return [{ ...at, component: 'controller', title: 'Cloud storage finds it', what: `${name} reads the data from the copies the provider keeps and sends it back.`, why: 'The provider keeps several copies on separate hardware, so a failed drive is never noticed.', us: { min: 300, max: 2000 }, basis: 'typical' }]
  }
  const file = isFile(attach.via) ? ' It also finds where that part of the file is stored.' : ''
  const look = `A ${ctl} in ${name} receives the request and looks in its cache.${file}`
  if (hit) {
    return [{ ...at, component: 'controller', title: 'Found in array cache', what: `${look} The data is there.`, why: 'Data used often, or read in sequence, tends to be in cache already. No drive is touched.', ...ctx.time('latency-flash-hit-us', { min: 50, max: 150 }) }]
  }
  warnDisk(ctx, id)
  const miss = ctx.time('latency-flash-miss-us', { min: 100, max: 400 })
  const first: Hop = { ...at, component: 'controller', title: 'Array cache is checked', what: `${look} The data is not there.`, why: 'Cache holds a small part of what the array stores, so reads scattered across a large database often miss. The time is counted in the next step.', basis: 'typical' }
  if (categoryOf(ctx.dev(id)!, ctx.catalog) === 'storage-virtualizer') {
    const behind = backEnd(ctx, id)
    if (behind) ctx.caveats.add(`${ctx.name(behind)} is taken to be the array behind ${name}, because no server uses it directly.`)
    else ctx.caveats.add(`${name} holds no data itself. Which array stands behind it is not recorded.`)
    return [first, { deviceId: behind ?? id, waiting: true, component: 'drive', title: 'Array behind it answers', what: `${name} fetches the data from ${behind ? ctx.name(behind) : 'the array behind it'} across the SAN.`, why: 'A virtualizer puts one face on several arrays, so data can move between them while in use. The price is a second trip on a miss.', us: { min: miss.us.min, max: Math.max(miss.us.max, miss.us.min * 2) }, basis: 'typical' }]
  }
  return [first, { ...at, component: 'drive', title: 'Flash is read', what: `${name} reads the block from its flash and keeps a copy in cache. Data is spread over several modules with parity.`, why: 'Because of the parity, a module can fail and the array can still work out what it held.', ...miss }]
}

/** Until both controllers hold the data, a single fault could lose it, so nothing is confirmed. `more`: a second array comes next. */
export function arrayWrite(ctx: Ctx, id: string, via: StorageAttach['via'], waiting: boolean, more = false): Hop[] {
  const name = ctx.name(id), ctl = controllerWord(ctx, id), at = { deviceId: id, waiting }
  if (via === 'cloud') {
    return [{ ...at, component: 'controller', title: 'Cloud stores several copies', what: `${name} writes the data to more than one machine and then confirms it.`, why: 'With several copies on separate hardware, one failed machine loses nothing.', us: { min: 300, max: 2000 }, basis: 'typical' }]
  }
  return [
    { ...at, component: 'controller', title: `First ${ctl} takes it`, what: `One ${ctl} in ${name} receives the data and puts it in cache memory.`, why: 'Memory accepts a write far faster than any drive, so the application does not wait for flash.', us: { min: 30, max: 80 }, basis: 'typical' },
    { ...at, component: 'controller', title: `Second ${ctl} copies it`, what: `The data is copied to the second ${ctl} in ${name}. ${more ? 'This array is done, but it does not confirm the write yet.' : 'Only now does the array say that the write is safe.'}`, why: `Batteries or non-volatile memory protect both caches. Either ${ctl} can fail, or power can go, and the write survives.`, us: { min: 20, max: 80 }, basis: 'typical' },
  ]
}

export function destage(ctx: Ctx, id: string, via: StorageAttach['via'] = 'fc'): Hop[] {
  if (via === 'cloud') return []
  return [{ deviceId: id, component: 'drive', waiting: false, basis: 'typical', title: 'Flash is written later', what: `${ctx.name(id)} writes the data from cache to its drives afterwards, in large batches with parity.`, why: 'Nobody waits for this. Writing in batches is quicker and wears the flash less.' }]
}

const localDrive = (ctx: Ctx, part: Partition, op: 'read' | 'write'): Hop => {
  const me = ctx.name(part.deviceId), at = { deviceId: part.deviceId, component: 'drive' as const, waiting: true, basis: 'typical' as const }
  ctx.caveats.add(`The type of drive inside ${me} is not recorded. Flash is assumed; a spinning disk takes about 3 to 10 milliseconds.`)
  if (op === 'read') return { ...at, title: 'Internal drive is read', what: `A drive inside ${me} finds the block and returns it.`, why: 'There is no array cache in front of it, so every read that misses memory comes to the drive.', us: { min: 70, max: 500 } }
  if (part.kind === 'vm') ctx.caveats.add(`If the drives in ${me} belong to a pool shared between servers, such as vSAN or Nutanix, each write also waits for a copy on another server.`)
  return { ...at, title: 'Internal drive accepts it', what: `The drive, or the RAID adapter in front of it, holds the data in protected memory and confirms it.`, why: 'Mirroring or RAID covers a failed drive. If the whole server fails, this data is out of reach until it is repaired.', us: { min: 10, max: 150 } }
}

export function readHops(ctx: Ctx, part: Partition, attach: StorageAttach, hit: boolean): Hop[] {
  const host = hostSide(ctx, part, attach, 'read')
  return [...thinking(ctx, part, 'read'), ...host.out, ...(host.local ? [localDrive(ctx, part, 'read')] : arrayRead(ctx, attach.deviceId, attach, hit)), ...host.back('the data')]
}

/** `beforeAck` holds whatever else must finish first, such as the second site. */
export function writeHops(ctx: Ctx, part: Partition, attach: StorageAttach, beforeAck: Hop[] = []): { waiting: Hop[]; after: Hop[] } {
  const host = hostSide(ctx, part, attach, 'write')
  return {
    waiting: [...thinking(ctx, part, 'write'), ...host.out, ...(host.local ? [localDrive(ctx, part, 'write')] : arrayWrite(ctx, attach.deviceId, attach.via, true, beforeAck.length > 0)), ...beforeAck, ...host.back('the confirmation')],
    after: host.local ? [] : destage(ctx, attach.deviceId, attach.via),
  }
}
