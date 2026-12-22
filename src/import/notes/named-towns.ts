import type { Draft } from '../draft'
import type { Hit } from '../matcher'
import { squash } from '../text'
import { isDouble, isState, isTown, stateAfter } from './cities'
import { anyCase, NOT_PLACE, NOUN, ROLE_WORD, STATES } from './place-words'

/** Real towns in a sentence, and whether the words around each one let it be a place where equipment stands. */

export interface NamedTown { name: string; start: number; end: number; state?: string }

/** Words about people, travel and events: the place behind them has nobody's servers in it. */
const PEOPLE = /\b(?:users?|people|staff|employees|offices|stores?|shops?|branches|warehouses|factories|customers?|clients?|teams?|reps?|partners?|resellers?|vendors?|consultants?|support|lives?|met|meet|meetings?|conference|shows?|summit|visit\w*|flew|fly\w*|drove|driv\w+|travel\w*|lunch|dinner|called|contractors?|admins?|guy|person|born|moved|grew up|recruit\w*|hired|(?:who|he|she|they|cio|cto|manager|director|company|firm|bank)(?:'s|'re| is| are| was)? (?:all )?based|works?|working)\b[^.;,]{0,30}$/i
export const HOLDS = /^,?\s*(?:[A-Z]{2}\s+)?(?:also\s+|now\s+|still\s+)?(?:has|have|holds?|houses?|runs?|hosts?|gets?|keeps?|contains?|with)\b/
/** "Preston says", "Marion, the storage admin": a person. */
const PERSON = /^(?:\s+(?:says?|said|called|calls|thinks?|wants?|told|mentioned|asked|asks|confirmed|sent|wrote|emailed|knows|manages|joined|left|from|and I|looks after)\b|\s*,\s*(?:the|their|our|who|an?|cio|cto|it)\s+(?:\w+\s+){0,3}(?:admin\w*|manager|director|cio|cto|lead|engineer|architect|guy|rep|contact|consultant)\b|'s\s+(?:team|boss|manager|email|number|notes|list|view|idea)\b)/i
const SITE_WORD = new RegExp(String.raw`^(?:'s)?\s*(?:,?\s+[A-Z]{2})?\s*(?:${NOUN}|${anyCase('main|primary|prod|production|dr|backup|end|side|cluster|array')})\b`)
const IN_FRONT = new RegExp(String.raw`(?:\b(?:in|at|near|to|into|outside|out of|from|downtown|between|${NOUN})\s+(?:(?:the|our|their)\s+)?|\b(?:${ROLE_WORD})\s*(?:[-\u2013\u2014:(]\s*)?|^\W*)$`, 'i')
const ADDRESS = /\b(?:street|st|avenue|ave|road|rd|suite|blvd|boulevard|drive|dr|lane|ln|way|parkway|pkwy|highway|hwy|floor|po box)\b\.?,?\s*(?:[A-Z\d#-]+,\s*)?$/i

/** Every real town in the text, the longest name first, leaving out clients, people, addresses and names of products. */
export function townsIn(d: Draft, text: string, hits: Hit[]): NamedTown[] {
  const out: NamedTown[] = [], words = [...text.matchAll(/[A-Z][\w'\u2019-]*\.?|(?<=\s)(?:du|of|upon|on|the|de|la|le|am)(?=\s)/g)]
  for (let i = 0; i < words.length; i++) for (let n = Math.min(4, words.length - i); n > 0; n--) {
    const first = words[i]!, last = words[i + n - 1]!, start = first.index
    if (!/^[A-Z]/.test(first[0])) break
    const tail = last[0].replace(/(?:['\u2019]s?)?\.?$/, ''), end = last.index + tail.length, name = text.slice(start, end)
    if (!/^[A-Z][\w'-]*\.?(?: [\w'-]+\.?)*$/.test(name) || !isTown(name) || NOT_PLACE.has(name.toLowerCase()) || hits.some((h) => start < h.end && end > h.start) || d.runs.has(squash(name)) || d.findPartition(name) || d.matcher.isVendor(name)) continue
    i += n - 1
    const rest = text.slice(end), before = text.slice(0, start), code = /^,?\s+([A-Z]{2})\b(?!\s*(?:site|has))/.exec(rest)?.[1], state = code && STATES.has(code) ? code : stateAfter(rest)
    if (belongs(d, before, rest, hits, end)) break
    if (PERSON.test(rest) && (isDouble(name) || !/^\s+(?:from|wants?|says?)\b/.test(rest))) break
    if (ADDRESS.test(before) || /^,?\s+(?:[A-Z]{2}|[A-Z][a-z]+),?\s+\d{5}\b/.test(rest)) break
    if (isDouble(name) && !/^[A-Z]{3}$/.test(name) && !state && !IN_FRONT.test(before) && !SITE_WORD.test(rest) && !beside(before, rest, hits, start, end) && !(HOLDS.test(rest) && i === n - 1) && !/^\s*(?::|\()/.test(rest) && !/\b[A-Z][a-z]+\s+(?:and|&)\s+$/.test(before)) break
    out.push({ name, start, end, state })
    break
  }
  return out
}

/** "Denver Mattress Supply", "Dallas Smith", "Bank of Boise": the town is part of a longer name. */
function belongs(d: Draft, before: string, rest: string, hits: Hit[], end: number): boolean {
  const next = /^\s([A-Z][\w'&.-]*)/.exec(rest)?.[1], prior = /(?:^|\s)([A-Z][\w'&-]*)\s(?:of\s)?$/.exec(before), glued = /^(?:-[A-Za-z]|&)/.test(rest) || /[&-]$/.test(before)
  if (glued && !/^-(?:based|side|area)\b/.test(rest) && !/\s-$/.test(before)) return true
  const plain = (w: string) => NOT_PLACE.has(w.toLowerCase().replace(/\W/g, '')) || new RegExp(`^(?:${NOUN}|${ROLE_WORD})\\W?$`).test(w) || /^(?:The|Our|Their|Both|Each|All|And|But|In|At|To|From|Near|Site|North|South|East|West|Downtown|We|They|It|He|She|Everything|Has|Runs|Is|Gets|Holds|Also|Plus|New)$/.test(w) || /\d/.test(w)
  if (next && !STATES.has(next) && !isState(next) && !plain(next) && !hits.some((h) => h.start === end + 1) && !d.matcher.isVendor(next) && !/^[A-Z]+$/.test(next)) return true
  if (!prior) return false
  if (/\bof\s$/.test(before)) return !plain(prior[1]!)
  const at = before.length - prior[0].trimStart().length
  return at > 0 && !/[.;:!?(]\s*$/.test(before.slice(0, at)) && !plain(prior[1]!) && !hits.some((h) => h.end >= before.trimEnd().length && h.start <= at) && !d.matcher.isVendor(prior[1]!) && !isTown(prior[1]!)
}

/** "S1022 Austin, S914 Reading": nothing but a comma between the machine and the name. */
const beside = (before: string, rest: string, hits: Hit[], start: number, end: number) => hits.some((h) => h.products.some((p) => /^(?:server|mainframe|storage-array|storage-virtualizer|tape-library|virtual-tape|san-|backup-appliance)/.test(p.category)) && ((h.end <= start && /^\s*(?:[-(]\s*)?$/.test(before.slice(h.end)) && /^\s*(?:$|[,;.)])/.test(rest)) || (h.start >= end && /^\s*[-:]\s*$/.test(rest.slice(0, h.start - end)))))

/** Whether the words in front talk about people, travel or an event rather than equipment. */
export const forPeople = (text: string, t: { start: number; end: number }) => PEOPLE.test(text.slice(0, t.start)) && !HOLDS.test(text.slice(t.end))
