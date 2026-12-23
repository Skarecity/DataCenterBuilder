import type { Range } from './flows-types'

/** Wording shared by flows and drills. */

export function list(names: string[], most = 4): string {
  const n = [...new Set(names)]
  const shown = n.length > most ? [...n.slice(0, most - 1), `${n.length - most + 1} more`] : n
  return shown.length < 2 ? shown[0] ?? '' : `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}`
}

const round = (n: number) => (n >= 100 ? Math.round(n / 10) * 10 : n >= 10 ? Math.round(n) : Math.round(n * 10) / 10)
const span = (lo: number, hi: number, unit: string, one = unit) => (round(lo) === round(hi) ? `${round(hi)} ${round(hi) === 1 ? one : unit}` : `${round(lo)} to ${round(hi)} ${unit}`)

export function micros({ min, max }: Range): string {
  return max >= 2000 ? span(min / 1000, max / 1000, 'milliseconds', 'millisecond') : span(min, max, 'microseconds', 'microsecond')
}

const day = 1440
/** A stretch of minutes in the units a person would use: "15 to 90 minutes", "12 hours to 3 days", "up to 1 minute". */
export function minutes({ min, max }: Range): string {
  if (max === 0) return 'no time'
  const size = (m: number) => (m < (max < 120 ? 120 : 60) ? 0 : m < 72 * 60 ? 1 : 2), unit = [['minutes', 'minute', 1], ['hours', 'hour', 60], ['days', 'day', day]] as const
  const say = (m: number, u: number) => span(m / unit[u]![2], m / unit[u]![2], unit[u]![0], unit[u]![1])
  if (min === max) return say(max, max % day === 0 ? 2 : max % 60 === 0 && size(max) < 2 ? 1 : size(max))
  if (min < 1) return `up to ${say(max, size(max))}`
  const lo = size(max) === 2 && min >= day ? 2 : size(min), hi = size(max)
  return lo === hi ? span(min / unit[hi]![2], max / unit[hi]![2], unit[hi]![0], unit[hi]![1]) : `${say(min, lo)} to ${say(max, hi)}`
}
/** "about 3 hours", but never "about up to 3 hours". */
export const about = (r: Range) => { const s = minutes(r); return s.startsWith('up to') ? s : `about ${s}` }
/** "every 4 hours", "every day", "every week". */
export const every = (min: number) => (min === 7 * day ? 'every week' : `every ${minutes({ min, max: min }).replace(/^1 /, '')}`)

const COUNT = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']
export const count = (n: number) => COUNT[n] ?? String(n)

export const terabytes = (tb: number) => (tb < 1 ? `${Math.round(tb * 1000)} GB` : `${round(tb)} TB`)
/** Starts a sentence. Leaves names such as vSphere or db01 the way the client writes them. */
export const capital = (s: string) => s.replace(/^[a-z]+(?![A-Za-z0-9_-])/, (w) => w.charAt(0).toUpperCase() + w.slice(1))
