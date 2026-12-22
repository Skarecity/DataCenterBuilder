import type { Line } from './types'

/** Reading text as people really paste it: odd spaces, bullets, prompts, wrapped lines, numbers as words. */

export function toLines(text: string): Line[] {
  return text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/[\u00A0\u2007\u202F]/g, ' ').replace(/[\u200B-\u200D\u2060]/g, '')
    .replace(/[\u201C\u201D]/g, '"').replace(/[\u2018\u2019]/g, "'").replace(/[\u2010\u2011]/g, '-').split('\n').map((t, i) => ({ n: i + 1, text: t }))
}

/** Letters and digits only, lower case. The form in which names are compared. */
export const squash = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '')

const WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, single: 1, another: 1, two: 2, both: 2, dual: 2, pair: 2, couple: 2, twin: 2, three: 3, triple: 3, four: 4, five: 5, six: 6,
  seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, dozen: 12, 'half a dozen': 6, sixteen: 16, twenty: 20,
}
export const COUNT_WORD = 'one|single|two|both|dual|twin|three|four|five|six|seven|eight|nine|ten|eleven|twelve|sixteen|twenty'
/** "two", "2x", "a pair of", "(3)" as a number. */
export function toCount(word: string): number | undefined {
  const w = word.toLowerCase().replace(/\bof\b|\bx\b|[()]/g, ' ').replace(/(\d)x\b|\bx(\d)/g, '$1$2').trim()
  if (/^\d{1,4}$/.test(w)) return +w
  return WORDS[w.replace(/^an? /, '')]
}

export const num = (s: string | undefined): number | undefined => {
  if (s === undefined) return undefined
  const v = parseFloat(s.replace(/(\d),(?=\d{3}\b)/g, '$1').replace(/(\d),(\d)/, '$1.$2').replace(/[^\d.eE+-]/g, ''))
  return Number.isFinite(v) ? v : undefined
}
const round = (v: number, d = 2) => +v.toFixed(d)

const TB: Record<string, number> = { b: 1e-12, kb: 1e-9, mb: 1e-6, gb: 1e-3, tb: 1, pb: 1000, kib: 1e-9, mib: 1e-6, gib: 1e-3, tib: 1, pib: 1000 }
/** "159.90TB", "8796 G", "2 PB" in terabytes. A bare number uses `unit`. */
export function toTB(s: string | undefined, unit = 'tb'): number | undefined {
  const m = /([\d.,]+)\s*([kmgtp]i?b?)?\b/i.exec(s ?? '')
  const v = num(m?.[1])
  if (!m || v === undefined) return undefined
  const u = (m[2] ?? unit).toLowerCase()
  return round(v * (TB[u.endsWith('b') ? u : `${u}b`] ?? 1), 3)
}
/** Memory in GB. Uses 1,024, as every tool that prints memory does. */
export function toGB(s: string | undefined, unit = 'gb'): number | undefined {
  const m = /([\d.,]+)\s*([mgt])?i?b?\b/i.exec(s ?? '')
  const v = num(m?.[1])
  if (!m || v === undefined) return undefined
  const u = (m[2] ?? unit[0]!).toLowerCase()
  return round(u === 't' ? v * 1024 : u === 'm' ? v / 1024 : v)
}

const MIN: [RegExp, number][] = [[/^s/i, 1 / 60], [/^m(?!o)/i, 1], [/^h/i, 60], [/^d/i, 1440], [/^w/i, 10080], [/^mo/i, 43200], [/^y/i, 525600]]
export const UNIT = 'seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|wks?|months?|years?|yrs?|[mhd]'
export function toMinutes(value: string, unit: string): number | undefined {
  const v = toCount(value) ?? num(value)
  const f = MIN.find(([re]) => re.test(unit))?.[1]
  return v === undefined || f === undefined ? undefined : round(v * f, 3)
}

/** One row of a delimited table, honouring quotes. HMC output quotes a whole `name=a,b` pair, which this also handles. */
export function splitRow(row: string, delim: string): string[] {
  const out: string[] = []
  let cell = '', quoted = false
  for (let i = 0; i < row.length; i++) {
    const c = row[i]!
    if (quoted) {
      if (c !== '"') cell += c
      else if (row[i + 1] === '"') { cell += '"'; i++ } else quoted = false
    } else if (c === '"' && !cell.trim()) { quoted = true; cell = '' } else if (c === delim) { out.push(cell.trim()); cell = '' } else cell += c
  }
  out.push(cell.trim())
  return out
}
/** True while a quoted cell is still open at the end of the row, so the row continues on the next line. */
export function openQuote(row: string): boolean {
  let n = 0
  for (let i = 0; i < row.length; i++) if (row.charCodeAt(i) === 34) n++
  return n % 2 === 1
}

export function delimiter(header: string): string | null {
  const best = ['\t', '|', ';', ','].map((d) => [d, splitRow(header, d).length] as const).sort((a, b) => b[1] - a[1])[0]!
  return best[1] >= 2 ? best[0] : null
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
export const listing = (items: string[], and = 'and') => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} ${and} ${items.at(-1)}`)
/** 240 becomes "4 hours". */
export const span = (m: number) => (m === 0 ? 'nothing' : m >= 1440 && m % 1440 === 0 ? plural(m / 1440, 'day') : m >= 60 && m % 60 === 0 ? plural(m / 60, 'hour') : m < 1 ? plural(Math.round(m * 60), 'second') : plural(m, 'minute'))
/** 1440 becomes "every day". */
export const every = (m: number) => (m === 10080 ? 'every week' : m === 43200 ? 'every month' : `every ${span(m).replace(/^1 /, '')}`)
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
export const quote = (s: string, max = 90) => { const t = s.trim().replace(/\s+/g, ' '); return t.length > max ? `${t.slice(0, max - 3).trimEnd()}...` : t }

/** "esx01-esx03" or "web1 to web4" as separate names. */
export function expandRange(name: string): string[] {
  const m = /^(.*?)(\d+)\s*(?:-|to|\.\.|\u2013|thru|through)\s*(.*?)(\d+)$/i.exec(name.trim())
  if (!m || (m[3] && m[3].toLowerCase() !== m[1]!.toLowerCase())) return [name]
  const from = +m[2]!, to = +m[4]!, width = m[2]!.length
  if (to <= from || to - from > 63 || (!m[1] && !m[3])) return [name]
  return Array.from({ length: to - from + 1 }, (_, i) => `${m[1]}${String(from + i).padStart(width, '0')}`)
}

/** "2 x S1024 and V7000" for a list of names that may repeat. */
export function tally(names: string[], most = 4): string {
  const n = new Map<string, number>()
  for (const x of names) n.set(x, (n.get(x) ?? 0) + 1)
  const all = [...n].map(([x, k]) => (k > 1 ? `${k} x ${x}` : x))
  return all.length > most ? `${all.slice(0, most - 1).join(', ')} and ${all.length - most + 1} more` : listing(all)
}
