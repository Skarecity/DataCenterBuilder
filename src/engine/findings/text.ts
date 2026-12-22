/** Small helpers that keep every sentence readable. */

/** "A", "A and B", "A, B and C", "A, B, C and 4 more". */
export function list(names: string[], max = 4): string {
  const all = [...new Set(names)]
  if (all.length <= 1) return all[0] ?? ''
  if (all.length <= max) return `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`
  return `${all.slice(0, max - 1).join(', ')} and ${all.length - max + 1} more`
}
/** The same with "or", for "any of these". */
export const either = (names: string[], max = 4) => { const s = list(names, max), at = s.lastIndexOf(' and '); return at < 0 || / more$/.test(s) ? s : `${s.slice(0, at)} or ${s.slice(at + 5)}` }
export const count = (n: number, one: string, many = `${one}s`) => `${['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'][n] ?? n.toLocaleString('en-US')} ${n === 1 ? one : many}`
/** "Red Hat Enterprise Linux (RHEL)" without the part in brackets. */
export const shortName = (s: string) => s.replace(/\s*\([^)]*\)/g, '')
export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
/** For titles: two are named, more are counted. The evidence lists them all. "PROD1 and three more machines". */
export const brief = (names: string[], noun = 'machines') => { const all = [...new Set(names)]; return all.length < 3 ? list(all) : `${all[0]} and ${count(all.length - 1, '', `more ${noun}`)}` }
/** Verb form for a list: is/are, runs/run. */
export const verb = (names: string[], one: string, many: string) => (new Set(names).size === 1 ? one : many)

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
/** ISO date, or YYYY-MM, as people say it. */
export function day(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  if (!m) return String(y)
  return d ? `${MONTHS[m - 1]} ${d}, ${y}` : `${MONTHS[m - 1]} ${y}`
}
/** "on October 11, 2029", or "in September 2029" when the day is not known. */
export const onDay = (iso: string) => `${iso.length > 7 ? 'on' : 'in'} ${day(iso)}`

/** 15 → "15 minutes", 1440 → "24 hours", 20160 → "14 days". */
export function minutes(n: number): string {
  if (n < 1) return n === 0 ? 'no time' : 'under a minute'
  if (n < 90) return `${Math.round(n)} minute${Math.round(n) === 1 ? '' : 's'}`
  const h = n / 60
  if (h <= 48) { const r = h < 10 ? Math.round(h * 2) / 2 : Math.round(h); return `${r} hour${r === 1 ? '' : 's'}` }
  const d = h / 24, r = d < 10 ? Math.round(d * 2) / 2 : Math.round(d)
  return `${r} days`
}
/** A time that somebody measured, to the minute: 95 → "95 minutes", 180 → "3 hours", 200 → "3 hours 20 minutes". */
export function exact(n: number): string {
  const h = Math.floor(n / 60), m = Math.round(n % 60)
  return n < 60 || (m && h < 2) ? minutesOnly(Math.round(n)) : `${h} hour${h === 1 ? '' : 's'}${m ? ` ${minutesOnly(m)}` : ''}`
}
const minutesOnly = (n: number) => `${n} minute${n === 1 ? '' : 's'}`
/** "4 to 9 hours", "2 hours to 3 days". */
export function span(r: { min: number; max: number }): string {
  const a = minutes(r.min), b = minutes(r.max)
  if (a === b) return b
  const [x, unit] = a.split(' '), [, other] = b.split(' ')
  return unit?.replace(/s$/, '') === other?.replace(/s$/, '') && x !== 'under' && x !== 'no' ? `${x} to ${b}` : `${a} to ${b}`
}
/** 1440 → "every day", 10080 → "once a week". */
export const often = (n: number) => (n <= 1440 ? 'every day' : n === 10080 ? 'once a week' : n >= 40320 && n <= 44640 ? 'once a month' : `every ${count(Math.round(n / 1440), 'day')}`)
export const num = (n: number) => (Math.round(n * 10) / 10).toLocaleString('en-US')
export const percent = (x: number) => `${Math.round(x * 100)}%`
