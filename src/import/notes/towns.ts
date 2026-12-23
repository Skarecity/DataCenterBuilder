import type { Draft } from '../draft'
import type { Hit } from '../matcher'
import { squash } from '../text'
import type { Line } from '../types'
import { citiesIn, isCity, isDouble, isTown } from './cities'
import { forPeople, townsIn } from './named-towns'
import { anyCase, CAPS, NOT_A_SITE, NOT_PLACE, NOUN, ROLE_WORD } from './place-words'

/** The ways people say where things are without calling the place a site: "Columbus runs production", "we run out of Columbus", "one in Columbus and one in Dayton". */

const NAME = String.raw`(${CAPS})(?![\w'&])`, ST = String.raw`(?:,?\s+[A-Z]{2}\b)?`, IS = String.raw`(?:is|are|sits?|lives?|runs?|stays?|resides?|happens|stands?|(?:is|are)\s+(?:located|hosted|based|housed|kept|racked|installed))`
const ROLE = anyCase('production|prod|live|primary|dr|disaster recovery|failover|standby|recovery|backup')
const RUNS = anyCase(String.raw`(?:(?:currently|also|now|still|just)\s+)?(?:runs?|hosts?|handles?|houses?|holds?|carries|does|has|keeps?)`)
/** A name typed in front of "production" that has nothing to do with machines. */
const NOT_WORK = String.raw`(?!\s+(?:planning|control|lines?|floor|scheduling|manager|managers|support|staff|teams?|plans?|tests?|issues?)\b)`
const THINGS = anyCase(String.raw`(?:(?:our|the|their|its|all|main|core|live|own|whole|production|big|small|old|new)\s+)*(?:everything|(?:it|them) all|one|box(?:es)?|servers?|machines?|systems?|equipment|gear|hardware|kit|racks?|workloads?|environment|side|copy|copies|target|data ?cent(?:er|re)|dc|computer room)`)

export interface Spoken { at: string; role?: string; start: number }

/** Every place a sentence puts something in, with the part it plays when that is said. `text` has its capitals already. */
export function spoken(d: Draft, text: string, hits: Hit[]): Spoken[] {
  const out: Spoken[] = [], add = (at: string | undefined, index: number, role?: string) => { if (!at) return; const start = text.indexOf(at.split(' ')[0]!, index); if (!NOT_A_SITE.test(at) && !/^\s+(?:mode|format|state|status|style)\b/.test(text.slice(start + at.length)) && !d.runs.has(squash(at)) && !d.findPartition(at)) out.push({ at, start, role }) }
  const known = (at: string) => isTown(bare(at)) || !!d.findSite(at), each = (re: RegExp, f: (m: RegExpExecArray) => void) => { for (const m of text.matchAll(re)) f(m) }
  // "Columbus runs production": a client or an application could do that too, so the name has to be known as a place
  each(SUBJECT, (m) => { if (known(m[1]!)) add(m[1], m.index, m[2]!) })
  each(WHERE, (m) => add(m[1], m.index, /\b(?:dr|disaster|recovery|failover)\b/i.exec(m[2]!)?.[0] ?? 'production'))
  each(ONE, (m) => add(m[1], m.index, m[2]!))
  each(COPIES, (m) => { if (known(m[1]!)) add(m[1], m.index, /back/i.test(m[2]!) ? 'backup' : 'dr') })
  each(ROLE_IN, (m) => add(m[2], m.index + m[0].length - m[2]!.length, m[1]))
  each(THINGS_IN, (m) => add(m[2], m.index + m[0].length - m[2]!.length, /^(?:our |the |their )?(?:main |core |live )?everything|\b(?:it|them) all\b|\b(?:main|core|live|production)\b/i.test(m[1]!) ? 'production' : undefined))
  each(GOES, (m) => add(m[1], m.index + m[0].length - m[1]!.length, 'dr'))
  each(WE_RUN, (m) => add(m[1], m.index + m[0].length - m[1]!.length, 'production'))
  each(HOME, (m) => { if (AND_THERE.test(text.slice(m.index + m[0].length))) add(m[1], m.index + m[0].length - m[1]!.length, 'production') })
  each(APIECE, (m) => { add(m[1], m.index); add(m[2], m.index + m[0].length - m[2]!.length) })
  // a town in a sentence about equipment is where that equipment is, unless the words in front are about people
  const gear = hits.some((h) => h.products.some((p) => /^(?:server|mainframe|storage-|tape|virtual-tape|san-|backup-appliance|os$|hypervisor)/.test(p.category)))
  if (gear || /\b(?:one|two|three|single|1|2|3)\s+(?:buildings?|sites?|locations?|campus(?:es)?|facilit(?:y|ies)|data ?cent(?:er|re)s?)\b/i.test(text) || /\b(?:other|another|one|two|three|\d)(?: one| of them)?\s+(?:(?:is|are|sits?|lives?|runs?|stands?)\s+)?(?:(?:over|down|up)\s+)?(?:in|at)\s+(?:the\s+)?[A-Z]/i.test(text)) for (const t of townsIn(d, text, hits)) {
    const { name, start, end } = t, rest = text.slice(end)
    if (forPeople(text, t) || RECEIVES.test(text.slice(0, start))) continue // where copies are sent is looked at on its own
    const purpose = /^(?:,\s*[A-Z][a-z]+(?:\s[A-Z][a-z]+)?|,?\s+[A-Z]{2})?(?:,?\s+(?:(?:is\s+)?(?:for|as)|(?:has|holds|houses|keeps|gets)\b[^.;]{0,40}?\bfor))\s+(?:the\s+|our\s+)?(dr|disaster recovery|failover|recovery|standby|production|prod)\b/i.exec(rest)?.[1]
    add(name, start, purpose)
  }
  return out
}
const g = (src: string) => new RegExp(src, 'g'), low = anyCase
const SUBJECT = g(String.raw`\b${NAME}${ST}\s+${RUNS}\s+(?:${low('all of|all|most of')}\s+)?(?:${low('our|the|their|its')}\s+)?(?:${low('main|own')}\s+)?(${ROLE})\b${NOT_WORK}`)
const WHERE = g(String.raw`\b${NAME}${ST}\s+is\s+(?:where\s+|home\s+to\s+|home\s+for\s+)((?:[\w-]+\s+){0,3}?(?:${low(String.raw`production|prod|dr|disaster recovery|recovery|failover|everything|servers?|systems?|equipment|data ?cent(?:er|re)|main systems|workloads?`)}))\b`)
const ONE = g(String.raw`\b${NAME}${ST}\s+is\s+(?:our|the|their)\s+(${ROLE}|${low('main|active')})\s+(?:one|side|location|room|building|half)\b`)
const COPIES = g(String.raw`\b${NAME}${ST}\s+(?:gets?|receives?|takes?|holds?|keeps?|has)\s+(?:(?:all|the|our|a|of)\s+)*((?:backup\s+)?(?:cop(?:y|ies)|replicas?|mirror|replicated data))\b`)
const THINGS_IN = g(String.raw`\b(${THINGS})\s+${IS}\s+(?:(?:all|still|currently|over|down|up)\s+)*(?:in|at|out of|near|outside)\s+(?:downtown\s+)?${NAME}`)
const ROLE_IN = g(String.raw`\b(${ROLE_WORD}|${low('live')})\s+${THINGS}\s+${IS}\s+(?:(?:all|still|currently|over|down|up)\s+)*(?:in|at|out of|near|outside)\s+(?:downtown\s+)?${NAME}`)
const GOES = g(String.raw`\b(?:${low(String.raw`dr|disaster recovery|fail-?over`)})\s+(?:(?:goes|is|runs|happens)\s+)?(?:over\s+)?(?:to|into)\s+(?:(?:an?|the|our)\s+(?:[\w-]+\s+){1,3}(?:in|at)\s+)?${NAME}`)
const WE_RUN = g(String.raw`\b${low('we')}(?:'re|\s+are)?\s+(?:all\s+)?(?:run|running|operate|operating|work|working)\s+(?:everything\s+|production\s+|it all\s+)?(?:out of|from|in)\s+${NAME}`)
const HOME = g(String.raw`\b(?:${low('headquartered|headquarters|based|located|located')}|${low('we')}(?:'re|\s+are))\s+(?:(?:is|are)\s+)?(?:in|at|near|out of)\s+${NAME}`)
/** "..., where the data center is": the head office is also where the machines are. */
const AND_THERE = /^[^.;]{0,24}?\b(?:where|there)\b[^.;]{0,20}?\b(?:data ?cent(?:er|re)|dc|servers?|systems|equipment|everything|production|prod|machines?|computer room|it all|[A-Z]{0,2}\d{3,4})\b/i
const APIECE = g(String.raw`\b(?:${low('one')}|1)\s+(?:(?:is|sits)\s+)?(?:in|at)\s+${NAME}(?:\s*,)?\s+(?:and\s+)?(?:the\s+)?(?:one|1|other|second|another)\s+(?:one\s+)?(?:(?:is|sits)\s+)?(?:in|at)\s+${NAME}`)
const RECEIVES = /\b(?:replicat\w*|mirror\w*|cop(?:y|ies|ied|ying)|fail\w*[ -]?over|mimix|zerto|data ?guard|hsr|hadr|srdf|snapmirror)\b[^.;:]{0,60}\s(?:to|into)\s+$/i
/** "Dayton OH" is Dayton. */
const bare = (name: string) => name.replace(/\s+[A-Z]{2}$/, '')

/** "We're in Columbus. One S1022." When no other place is named for the equipment, it is most likely where the company is. */
export function headOffice(d: Draft, all: { text: string; line: Line; base: string }[]) {
  if (d.sites.some((s) => s.kind !== 'cloud' && (!s.roleSaid || s.role === 'production'))) return
  for (const s of all) {
    const m = s.base === 'is' ? new RegExp(HOME.source).exec(cased(d, s.text)) : null, name = m ? bare(m[1]!) : ''
    const who = m ? s.text.slice(0, m.index) : ''
    if (!name || /\b(?:who|he|she|i|admin\w*|manager|director|consultant|contact|rep|partner|reseller|team|guy)(?:'s|'m)?(?:\s+(?:is|are|am))?\s*$/i.test(who) || (/\b[A-Z][a-z]+(?:'s|\s+is)?\s*$/.test(who) && !(d.clientName && who.includes(d.clientName))) || NOT_PLACE.has(name.split(' ')[0]!.toLowerCase()) || NOT_A_SITE.test(name) || d.matcher.scan(name).length || (d.clientName && squash(d.clientName).includes(squash(name)) && !isCity(name))) continue
    const site = d.site({ name, role: 'production', origin: s.text, line: s.line.n })
    d.assume(site, 'name', name, 'the company is there, and no other place is named for the equipment')
    return
  }
}

const NOT_AFTER = new Set(`a an the our your their its his her my this that these those each every both all one two three four five six seven eight nine ten another other others same some any no not place progress scope review house practice theory general principle case cases name order total parallel sequence real full part parts process
service use action active passive control charge transit storage rack racks row aisle hall room rooms building buildings block basement closet office offices floor back front corner plant town region state country memory flash line lines time real-time spring summer autumn fall winter good bad great poor better best okay decent rough terrible shape condition fact effect
need trouble danger limbo future past meantime interim beginning end middle phase phases stage stages step steps turn addition advance mode shared dedicated capped uncapped virtual physical hardware software manual automatic keep make protect remote offsite onsite off on local cheap cold warm hot maintenance warranty support contract budget plans planning design testing
development sync lockstep pairs batches bulk excel english somewhere nowhere anywhere here there case-by-case itself them it us me him everyone everything nothing something themselves which what where when who how is are was were be do get stay save avoid give allow help meet run runs work works catch free old new north south east west big small separate different several many few multiple
nearby adjacent neighboring neighbouring next second third main primary secondary backup production prod dr ha tape tapes disk disks cloud lpar lpars vm vms server servers box boxes system systems machine machines array arrays node nodes site sites colo center centre data database db file files job jobs queue queues image images hours minutes days weeks months years today tomorrow night`.split(/\s+/))
const FIRST = /^(?:st|ft|mt|saint|fort|mount|port|new|san|santa|los|las|el|des|la|le|grand|cedar|baton|little|green|long|ann|lake|palm|council|sioux|corpus|college|bowling|great|north|south|east|west|high|white|red|big|fall|glen|oak|rock|terre|boca|coral|cape)$/, LAST = /^(?:city|beach|springs|rapids|falls|valley|park|island|hills?|heights|lakes?|bay|creek|grove|point|harbou?r|haven|bluffs?|forks|view|mills?|junction|center|centre|station|ridge|ville)$/
const LEADS = [
  // "replicates to spokane", "fail over to boise", "w/ mimix to boise"
  String.raw`\b(?:replicat\w*|mirror\w*|cop(?:y|ies|ied|ying)|fail(?:s|ed|ing|-)?[ -]?over|dr|mimix|zerto|hyperswap)\b(?:(?!\b(?:from|but|while|because|goes)\b)[^.;:]){0,50}?\s(?:to|into)\s+`,
  // "dr in tulsa", "prod is in columbus", "the main site is in boise", "colo in akron"
  String.raw`\b(?:${ROLE_WORD}|live|data ?cent(?:er|re)|dc|colo|site|co-?location|headquartered|based|located)\s+(?:(?:${NOUN}|box|server|machine|side)\s+)?(?:(?:is|are|sits?|lives?|runs?|stays)\s+)?(?:located\s+|hosted\s+|housed\s+)?(?:in|at|out of|near|outside)\s+`,
].map((x) => new RegExp(x, 'gi'))
const ENDS = /^\s*(?:$|[.,;:()/&+]|-\s|(?:on|with|w\/|and|every|each|via|over|using|for|at|is|has|have|are|runs?|site|dc|data|about|which|that|where|by|once|hourly|nightly|daily|weekly|as|but|while|so|to|in|now|today|currently|too|also|sync\w*|async\w*|around|roughly|\d+|~\d+)(?:\b|(?<=\/)))/

/**
 * The same text with capitals on the places, for people who type without them, or in nothing else. Every position stays the same.
 * "in spokane" is a place because of the word in front of it; "spokane" by itself is one because it is on the list.
 */
export function cased(d: Draft, text: string): string {
  const shouted = !/[a-z]/.test(text) && (text.match(/\b[A-Z]{4,}\b/g) ?? []).length > 1
  if (!shouted && /(?<=\S\s+)[A-Z][a-z]{2,}/.test(d.matcher.scan(text).reduce((t, h) => t.slice(0, h.start) + ' '.repeat(h.end - h.start) + t.slice(h.end), text))) return text
  const base = shouted ? text.replace(/[A-Z][\w'-]*/g, (w) => (w.length === 3 && isCity(w) ? w : w.toLowerCase())) : text
  let out = base
  const lift = (start: number, end: number) => { out = out.slice(0, start) + out.slice(start, end).replace(/(?<![\w'])[a-z]/g, (c) => c.toUpperCase()) + out.slice(end) }
  const free = (w: string) => !NOT_AFTER.has(w) && !NOT_PLACE.has(w) && !d.findPartition(w) && !d.runs.has(squash(w)) && !d.matcher.scan(w).length
  for (const c of citiesIn(base)) if (!isDouble(c.name) || /\b(?:in|at|to|near|outside|out of|from)\s+(?:the\s+|our\s+)?$/i.test(base.slice(0, c.start)) || /^\s+(?:site|dc|data ?cent(?:er|re)|colo|has|runs)\b/.test(base.slice(c.end))) if (free(c.name)) lift(c.start, c.end)
  for (const re of LEADS) for (const m of base.matchAll(re)) {
    const at = m.index + m[0].length, words = /^[a-z][a-z'-]*\.?(?:\s+[a-z][a-z'-]*){0,2}/.exec(base.slice(at))?.[0].split(/\s+/) ?? []
    if (!words[0] || !free(words[0]) && !FIRST.test(words[0])) continue
    const two = !!words[1] && (LAST.test(words[1]) || (FIRST.test(words[0].replace('.', '')) && words[1].length > 2 && free(words[1]))), name = two ? words.slice(0, 2) : words.slice(0, 1), end = at + name.join(' ').length
    if ((!two && (words[0].length < 4 || FIRST.test(words[0]))) || !ENDS.test(base.slice(end)) || base.slice(at, end) !== name.join(' ') || NOT_A_SITE.test(name.join(' '))) continue
    lift(at, end)
  }
  return out
}
