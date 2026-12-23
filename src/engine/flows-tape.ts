import type { Catalog } from '@/catalog/load'
import type { Device, Environment } from '@/model/environment'
import { count } from './flows-text'
import type { Basis } from './flows-types'

/** How fast the tape drives in a library write, which depends on their generation and on their height. */

/** Uncompressed MB/s as the makers publish it: full-height drives, then half-height. */
const LTO: Record<number, readonly [number, number]> = { 3: [80, 60], 4: [120, 120], 5: [140, 140], 6: [160, 160], 7: [300, 300], 8: [360, 300], 9: [400, 300], 10: [400, 400] }
const ENTERPRISE: Record<string, number> = { TS1140: 250, TS1150: 360, TS1155: 360, TS1160: 400, TS1170: 400 }

export interface TapeDrives { each: number; count: number; basis: Basis; notes: string[] }

/** A drive on its own, or a small autoloader with one. */
export const isSingle = (d: Device | undefined) => /^ibm-ts2900/.test(d?.productId ?? '') || (!!d && !d.productId && /\btape drive\b/i.test(d.name))

const about = (env: Environment, d: Device | undefined) => [d?.name, d?.label, d?.config.notes, ...env.software.filter((s) => s.on.id === d?.id).map((s) => s.productId)].join(' ')
/** The writer is the library that made the cartridges, for when another drive has to read them and nobody recorded which. */
export function tapeDrives(env: Environment, catalog: Catalog, library: Device | undefined, writer?: Device): TapeDrives {
  const own = about(env, library), borrowed = !library && !!writer, words = borrowed ? about(env, writer) : own, notes: string[] = []
  const drives = library?.config.drivesInstalled ?? 1
  if (!library?.config.drivesInstalled && !isSingle(library)) notes.push('The number of tape drives is not recorded, so one is assumed.')
  const big = /ts11[4-7]\d/i.exec(words)?.[0].toUpperCase()
  if (big && ENTERPRISE[big]) return { each: ENTERPRISE[big], count: drives, basis: 'typical', notes }

  const said = Number(/lto[\s-]*(\d+)/i.exec(words)?.[1] ?? 0), gen = LTO[said] ? said : 9, [full, half] = LTO[gen]!
  // Up to LTO-7 a drive reads two generations back, LTO-8 and LTO-9 read one, LTO-10 reads only its own
  if (borrowed && gen === said) notes.push(`The cartridges are LTO-${gen}, so the time is that of an LTO-${gen} drive. ${gen === 9 || gen === 10 ? `Only an LTO-${gen} drive can read them.` : gen === 8 ? 'An LTO-9 drive can read them as well.' : gen === 7 ? 'An LTO-8 drive can read them as well. LTO-9 cannot.' : `Drives up to LTO-${gen + (gen === 6 ? 1 : 2)} can read them as well. Newer ones cannot.`}`)
  if (gen !== said) notes.push('The generation of the tape drives is not recorded, so LTO-9 speed is used. Older drives take longer.')
  const id = library?.productId ?? ''
  const tall = /full[- ]?height|\bfh\b/i.test(words) || /ts4500|diamondback/.test(id), small = /half[- ]?height|\bhh\b/i.test(words) || /ts2900/.test(id)
  if (!tall && !small && full !== half) notes.push(`Whether the LTO-${gen} drives are full or half height is not recorded. The speed of half-height drives is used, ${half} MB/s. Full-height drives write at ${full} MB/s.`)

  const fact = catalog.product(`ibm-lto-${gen}`)?.specs.find((s) => s.label === `Native data rate, ${tall ? 'full' : 'half'}-height`)?.value
  const limit = tall || full === half ? catalog.limits.get(gen === 9 ? 'lto9-native-mbs' : 'lto10-native-mbs')?.value : undefined
  const known = gen < 9 ? undefined : Number(/^\d+/.exec(String(fact ?? ''))?.[0]) || limit
  return { each: known ?? (tall ? full : half), count: drives, basis: known && gen === said ? 'catalog' : 'typical', notes }
}

/** One drive writes one stream. More drives help only when the work is divided among them. */
export function streams(t: TapeDrives): string {
  const pace = `Tape time uses ${t.each} MB/s for each drive.`
  return t.count === 1
    ? `${pace} The short end is data that halves in size when compressed, the long end data that does not compress.`
    : `${pace} One drive writes one stream, so ${count(t.count)} drives help only when the save is split into ${count(t.count)} parts. The short end is ${t.count === 2 ? 'both' : `all ${count(t.count)}`} drives at work with data that halves in size when compressed. The long end is one drive with data that does not compress.`
}
