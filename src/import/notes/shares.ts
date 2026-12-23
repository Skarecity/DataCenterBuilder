import type { Draft } from '../draft'
import { COUNT_WORD, listing, toCount } from '../text'
import type { DDevice, DSite } from '../types'
import type { Last } from './machines'
import type { MachineMention } from './mentions'
import { say, type Sentence } from './sentences'

/** How machines are shared out over sites: "one at each site", "two in Reno and one in Boise", "the live one is in Leeds, the other in Telford". */

interface Ref { start: number; end: number; site: DSite }
const PLACES = String.raw`(?:(?:of\s+)?(?:the\s+|our\s+|their\s+)?(?:two\s+|three\s+)?(?:sites?|data ?cent(?:er|re)s?|dcs?|locations?|buildings?|campus(?:es)?|colos?|sides?|ends?|places?|rooms?|halls?))`
const AT_EACH = new RegExp(String.raw`\b(?:(?:at|in|on)\s+)?(?:each|both|every|either)\s+${PLACES}\b(?!\s+(?:has|have|runs?|holds?|contains?|gets?)\b)|\b(?:per|a)\s+(?:site|side|end|dc|data ?cent(?:er|re)|location|building|campus)\b`, 'i')
const EACH_PLACE = new RegExp(String.raw`\b(?:each|both|every|either)\s+${PLACES}\s+(?:also\s+)?(?:has|have|runs?|holds?|contains?|gets?|houses?)\b`, 'i')
const EACH = /^\W*(?:and\s+)?(?:each|both|each one|each of (?:them|these)|they (?:each|both))\s+(?:also\s+)?(?:has|have|runs?|holds?|contains?|got)\b/i
const EACH_OF = /\b(?:(one|1|two|2|three|3)\s+)?(?:each|both|apiece)\s+(?:(?:of|in|at|for)\s+)?(?:the\s+)?$/i

const SEVERAL = /^\W*(?:(?:and|but|all|each|every|both|the|our|their|of|other)\s+)*([a-z]+(?: (?:sites?|offices?|cent(?:er|re)s?|locations?))?)\s+(?:each\s+|all\s+|just\s+|only\s+)*(?:have|has|got|gets?|run|with)\b/i
/** Yards and yard, factories and factory. */
export const oneOf = (w: string) => w.toLowerCase().replace(/ies$/, 'y').replace(/(?<=ch|sh|ss)es$|(?<!s)s$/, '')

export interface Spread { sites: DSite[]; count: number }
/** "Each has an E1080", said of two sites, means one at both. Nothing is spread over sites that were not named. */
export function spread(d: Draft, s: Sentence, m: MachineMention, refs: Ref[], last: Last): Spread | undefined {
  const all = d.sites.filter((x) => x.kind !== 'cloud'), whole = EACH_PLACE.exec(s.text), at = AT_EACH.exec(s.text), rest = s.text.slice(m.end)
  // "each end" is one of two, whatever other small sites there are
  const pair = all.filter((x) => x.role !== 'branch'), own = all.length > 2 && pair.length === 2 && /\b(?:both|either|two|ends?|sides?)\b/i.test((whole ?? at)?.[0] ?? '') ? pair : all
  const group = SEVERAL.exec(s.text), places = group ? d.places.get(oneOf(group[1]!)) : undefined
  if (places?.length && m.start > group!.index) return { sites: places, count: m.count } // "the yards have a switch"
  if (EACH.test(s.text) && last.sites) return { sites: last.sites, count: m.count }
  // "one each in Leeds and Bradford", "in each of Leeds and Bradford"
  const next = refs.find((r) => r.start >= m.end), lead = next && EACH_OF.exec(s.text.slice(m.end, next.start))
  if (next && lead && !/[;.]/.test(s.text.slice(m.end, next.start))) {
    const run = [next]
    for (const r of refs) if (r.start > run.at(-1)!.end && /^[^.;]{0,24}?(?:,|\band\b|&|\+)\s*(?:and\s+)?(?:the\s+|in\s+|at\s+)*$/i.test(s.text.slice(run.at(-1)!.end, r.start)) && !run.some((x) => x.site === r.site)) run.push(r)
    if (run.length > 1) return { sites: run.map((r) => r.site), count: lead[1] ? toCount(lead[1])! : m.count === run.length && /^,/.test(rest) ? 1 : m.count }
  }
  if (own.length < 2) return undefined
  if (whole && m.start > whole.index) return { sites: own, count: m.count }
  if (!at || m.end > at.index || /[;.]/.test(s.text.slice(m.end, at.index)) || refs.some((r) => r.start >= m.end && r.start < at.index)) return undefined
  const told = new RegExp(String.raw`\b(\d{1,2}|${COUNT_WORD})\s+(?:of them\s+)?$`, 'i').exec(s.text.slice(m.end, at.index))?.[1]
  return { sites: own, count: told ? toCount(told) ?? 1 : m.count }
}

const WHICH = String.raw`(?:live|prod(?:uction)?|main|primary|active|first|dr|standby|backup|old(?:er)?|new(?:er)?|bigger|smaller|larger)`
const SHARE = new RegExp(String.raw`(?:\b(\d{1,2}|${COUNT_WORD})\s+(more\s+|extra\s+|additional\s+)?|\b(another|an extra|an additional|a second|a third|the other|other|second)\s+|\b(?:the\s+)?(${WHICH})\s+)(?:of (?:them|these|those)\s+|ones?\s+|box(?:es)?\s+|servers?\s+|units?\s+|nodes?\s+|hosts?\s+)?(?:(?:is|are|sits?|lives?|runs?|stands?|stays?)\s+)?(?:(?:over|down|up|out|kept|located)\s+)?(?:in|at)\s+(?:the\s+|our\s+|their\s+|a\s+)?$`, 'i')
/** What is said right in front of or behind each place: "two in Reno", "Leeds (4)". */
function shares(text: string, from: number, refs: Ref[]): { site: DSite; n: number; more: boolean }[] {
  const out: { site: DSite; n: number; more: boolean }[] = []
  for (const r of refs.filter((x) => x.start >= from)) {
    if (out.some((x) => x.site === r.site)) continue
    const m = SHARE.exec(text.slice(from, r.start)), after = /^\s*\(\s*(?:x\s?)?(\d{1,2})(?:\s?x| of them| units?| nodes?| hosts?| servers?)?\s*\)/i.exec(text.slice(r.end))
    if (m) out.push({ site: r.site, n: m[1] ? toCount(m[1]) ?? 1 : 1, more: !!m[2] || (!!m[3] && !/^(?:the )?other$/i.test(m[3])) })
    else if (after) out.push({ site: r.site, n: +after[1]!, more: false })
    from = r.end
  }
  return out
}

/** "Three S1022s, two in Reno and one in Boise": how many stand where, when the numbers add up. "Two in Reno and one more in Boise" makes three. */
export function portions(s: Sentence, m: MachineMention, refs: Ref[], others: MachineMention[]): [DSite, number][] | undefined {
  const until = Math.min(s.text.length, ...others.filter((x) => x.start >= m.end && !x.generic).map((x) => x.start)), mine = refs.filter((r) => r.start >= m.end && r.end <= until)
  const got = shares(s.text, m.end, mine), first = mine[0]
  if (!got.length || !first) return undefined
  if (got.some((x) => x.more) && got[0]!.more && got[0]!.site !== first.site && !/\bto\s+(?:the\s+)?$/i.test(s.text.slice(m.end, first.start))) return [[first.site, m.count], ...got.map((x): [DSite, number] => [x.site, x.n])]
  if (got.length < 2) return undefined
  const total = got.reduce((t, x) => t + x.n, 0)
  return total === m.count || (m.plural && !m.counted) || got.some((x) => x.more) ? got.map((x) => [x.site, x.n]) : undefined
}

/** "Two in Memphis and one in Little Rock.", said of the machines counted in the sentence before. */
export function shareOut(s: Sentence, refs: Ref[], last: Last): DDevice[] | undefined {
  const group = last.group ?? []
  if (group.length < 2 || !refs.length || !/^\W*(?:(?:and|so|with|of (?:these|those|them|which),?)\s+)?(?:the\s+|\d|one\b|two\b|three\b|four\b|five\b|six\b|another\b|both\b|(?:live|prod|production|main)\b)/i.test(s.text)) return undefined
  if (group.some((x) => x.site !== group[0]!.site) || (group[0]!.site && group[0]!.site !== s.site && group[0]!.site.origin === group[0]!.origin)) return undefined // already told apart
  const got = shares(s.text, 0, refs)
  if (got.length < 2 || got.reduce((t, x) => t + x.n, 0) !== group.length) return undefined
  let k = 0
  for (const { site, n } of got) for (let i = 0; i < n; i++) group[k++]!.site = site
  say(s, `${group.length} x ${group[0]!.name}: ${listing(got.map((x) => `${x.n} at ${x.site.name}`))}`, ...group, ...got.map((x) => x.site))
  last.sites = got.map((x) => x.site)
  return group
}
