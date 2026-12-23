import type { Partition, StorageAttach } from '@/model/environment'
import { backEnd } from './back-end'
import type { Ctx } from './flows-context'
import { hostSide, thinking } from './flows-host'
import type { Basis, Hop, Range } from './flows-types'

/** The storage half of a request: controllers, their protected cache, and the flash behind them. */

/** What this family calls its two controllers. */
export function controllerWord(ctx: Ctx, id: string): string {
  const p = ctx.dev(id)?.productId ?? ''
  return /^ibm-(flashsystem|storwize)/.test(p) ? 'canister' : /^ibm-svc/.test(p) ? 'node' : 'controller'
}

const isFile = (via: string) => via === 'nfs' || via === 'smb'

/** Families sold with flash only. Anything else, and anything not recognised, may hold spinning disk as well. */
const FLASH_ONLY = /flashsystem(?!-50(10|15|30|35|45))|flasharray|flashblade|powermax|powerstore|netapp-aff|ds89[158]0|ds8a|alletra-9000|vsp-one/
export function isFlash(ctx: Ctx, id: string): boolean {
  const d = ctx.dev(id)
  return FLASH_ONLY.test(d?.productId ?? '') || /\ball[- ]flash\b|\bv\d{4}f\b/i.test(`${d?.name} ${d?.label ?? ''} ${d?.config.notes ?? ''}`)
}

/** What the maker says about response time: the best case ("as low as 250 microseconds"), or a range ("1 to 2 milliseconds"). */
function claimed(ctx: Ctx, id: string): { best?: number; range?: Range } {
  const claim = ctx.catalog.product(ctx.dev(id)?.productId)?.specs.find((s) => /^(read response time|lowest quoted read time|vendor latency claim)$/i.test(s.label))
  const m = /(\d+(?:\.\d+)?)(?: to (\d+(?:\.\d+)?))? (micro|milli)seconds?(?: otherwise| for other hosts)?$/.exec(claim ? `${claim.value} ${claim.unit ?? ''}`.trim() : '')
  if (!m) return {}
  const unit = m[3] === 'milli' ? 1000 : 1, min = Number(m[1]) * unit
  return m[2] ? { range: { min, max: Number(m[2]) * unit } } : { best: min }
}

/** One read, answered from cache or from the drives. A published figure counts only for the arrays it names, and no estimate beats the best case the maker gives. */
function readTime(ctx: Ctx, id: string, hit: boolean): { us: Range; basis: Basis } {
  if (!isFlash(ctx, id)) return { us: hit ? { min: 100, max: 500 } : { min: 200, max: 10_000 }, basis: 'typical' }
  const { best = 0, range } = claimed(ctx, id)
  if (range && !hit) return { us: range, basis: 'catalog' }
  const typical = hit ? { min: Math.max(60, best), max: Math.max(200, best * 2) } : { min: Math.max(150, best), max: Math.max(500, best * 2.5) }
  return ctx.time(hit ? 'latency-flash-hit-us' : 'latency-flash-miss-us', typical, ctx.dev(id)?.productId)
}

/** The array that holds the data: the one behind a virtualizer, or the array itself. Undefined when it is not known. */
const holderOf = (ctx: Ctx, id: string) => (ctx.is(id, 'storage-virtualizer') ? backEnd(ctx.env, ctx.catalog, ctx.g, id) : id)
export const answersFromFlash = (ctx: Ctx, id: string) => { const holder = holderOf(ctx, id); return !!holder && isFlash(ctx, holder) }

function warnDisk(ctx: Ctx, id: string) {
  if (!isFlash(ctx, id)) ctx.caveats.add(`What kind of drives ${ctx.name(id)} holds is not recorded, so the range covers both kinds. Flash answers in less than a millisecond. A spinning disk takes about 3 to 10 milliseconds.`)
}

function arrayRead(ctx: Ctx, id: string, attach: StorageAttach, hit: boolean): Hop[] {
  const name = ctx.name(id), ctl = controllerWord(ctx, id), at = { deviceId: id, waiting: true }
  if (attach.via === 'cloud') {
    return [{ ...at, component: 'controller', title: 'Cloud storage finds it', what: `${name} reads the data from the copies the provider keeps and sends it back.`, why: 'The provider keeps several copies on separate hardware, so a failed drive is never noticed.', us: { min: 300, max: 2000 }, basis: 'typical' }]
  }
  const file = isFile(attach.via) ? ' It also finds where that part of the file is stored.' : ''
  const look = `A ${ctl} in ${name} receives the request and looks in its cache.${file}`
  if (hit) {
    return [{ ...at, component: 'controller', title: 'Found in array cache', what: `${look} The data is there.`, why: 'Data used often, or read in sequence, tends to be in cache already. No drive is touched.', ...readTime(ctx, id, true) }]
  }
  const first: Hop = { ...at, component: 'controller', title: 'Array cache is checked', what: `${look} The data is not there.`, why: 'Cache holds a small part of what the array stores, so reads scattered across a large database often miss. The time is counted in the next step.', basis: 'typical' }
  if (ctx.is(id, 'storage-virtualizer')) {
    const behind = holderOf(ctx, id)
    warnDisk(ctx, behind ?? id)
    const time = readTime(ctx, behind ?? id, false).us
    if (behind) ctx.caveats.add(`${ctx.name(behind)} is taken to be the array behind ${name}, because no server uses it directly.`)
    else ctx.caveats.add(`${name} holds no data itself. Which array stands behind it is not recorded.`)
    return [first, { deviceId: behind ?? id, waiting: true, component: 'drive', title: 'Array behind it answers', what: `${name} fetches the data from ${behind ? ctx.name(behind) : 'the array behind it'} across the SAN.`, why: 'A virtualizer puts one face on several arrays, so data can move between them while in use. The price is a second trip on a miss.', us: { min: time.min, max: time.max * 1.2 }, basis: 'typical' }]
  }
  warnDisk(ctx, id)
  const flash = isFlash(ctx, id)
  return [first, { ...at, component: 'drive', title: flash ? 'Flash is read' : 'Drives are read', what: `${name} reads the block from its ${flash ? 'flash' : 'drives'} and keeps a copy in cache. Data is spread over several ${flash ? 'modules' : 'drives'} with parity.`, why: `Because of the parity, a ${flash ? 'module' : 'drive'} can fail and the array can still work out what it held.`, ...readTime(ctx, id, false) }]
}

/** Until both controllers hold the data, a single fault could lose it, so nothing is confirmed. `more`: another array takes the same write. */
export function arrayWrite(ctx: Ctx, id: string, via: StorageAttach['via'], waiting: boolean, more = false): Hop[] {
  const name = ctx.name(id), ctl = controllerWord(ctx, id), at = { deviceId: id, waiting }
  if (via === 'cloud') {
    return [{ ...at, component: 'controller', title: 'Cloud stores several copies', what: `${name} writes the data to more than one machine and then confirms it.`, why: 'With several copies on separate hardware, one failed machine loses nothing.', us: { min: 300, max: 2000 }, basis: 'typical' }]
  }
  const end = more ? `${name} does not confirm the write yet, because it waits for the other copy.` : 'Only now does the array say that the write is safe.'
  if (/flasharray/.test(ctx.dev(id)?.productId ?? '')) {
    return [
      { ...at, component: 'controller', title: 'Controller takes the write', what: `The active controller in ${name} receives the data. The other one stands by with access to the same memory and drives.`, why: 'If the active controller fails, the other takes over without having to copy anything first.', us: { min: 30, max: 100 }, basis: 'typical' },
      { ...at, component: 'memory', title: 'Protected memory holds it', what: `The data is stored in memory that keeps its content without power. ${end}`, why: 'Memory accepts a write far faster than any drive, and this kind survives a power cut.', us: { min: 20, max: 100 }, basis: 'typical' },
    ]
  }
  return [
    { ...at, component: 'controller', title: `First ${ctl} takes it`, what: `One ${ctl} in ${name} receives the data and puts it in cache memory.`, why: 'Memory accepts a write far faster than any drive, so the application does not wait for the drives.', us: { min: 30, max: 80 }, basis: 'typical' },
    { ...at, component: 'controller', title: `Second ${ctl} copies it`, what: `The data is copied to the second ${ctl} in ${name}. ${end}`, why: `Batteries or non-volatile memory protect both caches. Either ${ctl} can fail, or power can go, and the write survives.`, us: { min: 20, max: 80 }, basis: 'typical' },
  ]
}

export function destage(ctx: Ctx, id: string, via: StorageAttach['via'] = 'fc'): Hop[] {
  if (via === 'cloud') return []
  const later = { deviceId: id, waiting: false, basis: 'typical' as const }, behind = holderOf(ctx, id)
  if (behind !== id) return [{ ...later, component: 'controller', title: 'Data moves on later', what: `${ctx.name(id)} passes the data from its cache to ${behind ? ctx.name(behind) : 'the array behind it'} afterwards.`, why: 'Nobody waits for this. A virtualizer has no drives of its own, so the array behind it has to hold the data in the end.' }]
  const flash = isFlash(ctx, id)
  return [{ ...later, component: 'drive', title: flash ? 'Flash is written later' : 'Drives are written later', what: `${ctx.name(id)} writes the data from cache to its drives afterwards, in large batches with parity.`, why: `Nobody waits for this. Writing in batches is quicker${flash ? ' and wears the flash less' : ' than writing each small change by itself'}.` }]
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
  return [...thinking(ctx, part, 'read'), ...host.out, ...(host.local ? [localDrive(ctx, part, 'read')] : arrayRead(ctx, attach.deviceId, attach, hit)), ...host.back('the data'), host.done]
}

/** Two copies written at the same time. The application waits for both, so only the slower one counts. */
export const sideBySide = (near: Hop[], far: Hop[]): Hop[] => [...near.map((h) => ({ ...h, branch: 'near' as const })), ...far.map((h) => ({ ...h, branch: 'far' as const }))]

/** A second copy that must finish before the write is confirmed, and who sends it. */
export interface Second { by: 'array' | 'server'; hops: Hop[] }

export function writeHops(ctx: Ctx, part: Partition, attach: StorageAttach, second?: Second): { waiting: Hop[]; after: Hop[] } {
  const host = hostSide(ctx, part, attach, 'write'), back = host.back('the confirmation')
  const store = host.local ? [localDrive(ctx, part, 'write')] : arrayWrite(ctx, attach.deviceId, attach.via, true, second?.by === 'array')
  const body = !second ? [...host.out, ...store, ...back] : second.by === 'array' ? [...host.out, ...sideBySide(store, second.hops), ...back] : sideBySide([...host.out, ...store, ...back], second.hops)
  return { waiting: [...thinking(ctx, part, 'write'), ...body, host.done], after: host.local ? [] : destage(ctx, attach.deviceId, attach.via) }
}
