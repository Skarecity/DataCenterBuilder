import type { Draft } from '../draft'
import { siteWords } from '../draft'
import type { Hit } from '../matcher'
import { cap, squash } from '../text'
import type { DSite, Line } from '../types'
import { isCity, isState, stateAfter, isTown } from './cities'
import { distanceIn } from './figures'
import { oneOf } from './shares'
import { say, townHeading, type Heading, type Sentence } from './sentences'
import { stanceOf, type Stance } from './stance'
import { anyCase, CAPS, NOT_A_SITE, NOT_PLACE, NOUN, ROLE_WORD, roleOf, STATES, type Role } from './place-words'
import { copiesIn } from './techniques'
import { cased, spoken } from './towns'

/** Where things are: "Production - Columbus", "a colo at Quay Street about 40 km away", "DR in PowerVS Dallas". */

/** Trims a run of capitalised words down to a place name, or rejects it. */
function place(d: Draft, raw: string | undefined): { name: string; state?: string } | undefined {
  if (!raw) return undefined
  const words = raw.trim().split(/\s+/)
  while (words.length > 1 && /^(?:The|Our|Their|In|At|And|But|From|To|For|With|On|Also|Then|Now|Meanwhile|Currently|Today)$/.test(words[0]!)) words.shift()
  while (words.length && NOT_PLACE.has(words.at(-1)!.toLowerCase().replace(/\W/g, '')) && !/^(?:DC|HQ)$/.test(words.at(-1)!)) words.pop()
  if (!words.length || NOT_PLACE.has(words[0]!.toLowerCase().replace(/\W/g, ''))) return undefined
  const state = words.length > 1 && (STATES.has(words.at(-1)!) || (isState(words.at(-1)!) && !/^(?:New|Fort|Port|Mount|Lake|North|South|East|West)$/.test(words.at(-2)!))) ? words.pop() : undefined, name = words.join(' ').replace(/[.,]$/, '')
  if (name.length < 3 || /^[A-Z]{2,}\d+[A-Z]*$/.test(name) || /^[A-Z][A-Z\d_-]+$/.test(name) && /\d|[_-]/.test(name) || d.matcher.scan(name).length || !siteWords(name).length) return undefined
  return { name, state }
}

const stateBehind = (rest: string) => { const code = /^,\s*([A-Z]{2})\b(?!\s*(?:site|has))/.exec(rest)?.[1]; return code && STATES.has(code) ? code : stateAfter(rest) }

/** "the other sits in the Telford office as their DR box" */
const AS_ROLE = new RegExp(String.raw`^(?:,?\s+[A-Z]{2}\b)?(?:\s+(?:${NOUN}))?,?\s+(?:(?:is|serves|acts)\s+)?(?:as|for)\s+(?:the\s+|our\s+|their\s+|its\s+|an?\s+)?(${anyCase('dr|disaster recovery|failover|recovery|standby|production|prod|live')})\b`)
interface Found { site: DSite; start: number; end: number }
const PATTERNS: [RegExp, (m: RegExpExecArray) => { role?: string; at?: string }][] = [
  // "DR site in Dayton", "Main site Harbour DC", "DR in a colo at Quay Street", "Primary data center: Albany"
  [new RegExp(String.raw`\b(${ROLE_WORD})(?:\s+(?:and\s+)?(?:${NOUN}))?\s*(?:(?:is|are|runs?|sits|lives?|stays)\s+)?(?:(?:hosted|located|based|housed)\s+)?(?:(?:in|at|out of|from)\s+(?:(?:an?|the|our|their)\s+)?(?:[a-z]+\s+)?(?:(?:${NOUN})\s+)?(?:(?:in|at|near|called)\s+)?|(?::|-|\u2013|\u2014|,|\()\s*(?:in |at )?(?:(?:the|our|their)\s+)?)(${CAPS})(?![\w'&])(?!\s+(?:is|as|for)\s+(?:(?:the|our|their|used for|for)\s+)?(?:${ROLE_WORD})\b)`, 'g'), (m) => ({ role: m[1], at: m[2] })], // not "Oslo is production, Bergen is DR"
  [new RegExp(String.raw`\b(${ROLE_WORD})(?:\s+(?:${NOUN}))?\s+(?:is|=)\s+(?:(?:the|our|their)\s+)?(${CAPS})\s+(?:${NOUN})\b`, 'g'), (m) => ({ role: m[1], at: m[2] })],
  [new RegExp(String.raw`\b(DR)\s+(?:is|=)\s+(?:(?:the|our|their)\s+)?(${CAPS})(?=[.,;(]|$)`, 'g'), (m) => ({ role: m[1], at: m[2] })],
  [new RegExp(String.raw`\b(${ROLE_WORD})\s+(?:${NOUN})\s+(?:(?:is|called|named)\s+)?(?:(?:in|at)\s+)?(${CAPS})`, 'g'), (m) => ({ role: m[1], at: m[2] })],
  // "DR is an S914 in OKC", "production is one HANA database on an E1080 in Reading"
  [new RegExp(String.raw`\b(${anyCase('production|prod|primary|dr|disaster recovery|recovery|standby|secondary')})(?:\s+(?:${NOUN}))?\s+(?:is|runs|uses|has|sits|lives|=)\s+(?:on\s+)?(?:an?|one|two|three|the|our|their|\d+)\s+(?:(?!(?:to|from|and|but|when|if|while|until|replicat\w*|mirror\w*|cop\w+|back\w*|fail\w*|is|are|was)\b)[^\s.;,()]+\s+){1,9}?(?:in|at)\s+(?:(?:the|our|their|a)\s+)?(?:(?:${NOUN})\s+(?:in|at)\s+)?(${CAPS})`, 'g'), (m) => ({ role: m[1], at: m[2] })],
  // "Dayton (DR)", "Columbus is the production site", "Dayton is DR"
  [new RegExp(String.raw`\b(${CAPS})(?:\s+(?:${NOUN}))?\s*(?:\(|,\s*(?:the|our|their)\s+|\s(?:is|as)\s+(?:the\s+|our\s+|their\s+|used\s+for\s+|for\s+)?)\s*(${ROLE_WORD})\b(?!\s+(?:lpars?|partitions?|servers?|box|vms?))`, 'g'), (m) => ({ role: m[2], at: m[1] })],
  // "Leeds (live) and Wakefield (standby)"
  [new RegExp(String.raw`\b(${CAPS})(?:\s+(?:${NOUN}))?\s*\(\s*(${anyCase('live')})\s*[,;)]`, 'g'), (m) => ({ role: m[2], at: m[1] })],
  // "Columbus OH main data center"
  [new RegExp(String.raw`\b(${CAPS})(?:,\s*[A-Z]{2})?\s+(?:(?:is\s+)?(?:the|our|their)\s+)?(${ROLE_WORD})\s+(?:${NOUN})\b`, 'g'), (m) => ({ role: m[2], at: m[1] })],
  // "Single site in Boulder", "space at a colo in OKC"
  [new RegExp(String.raw`\b(?:${anyCase('data ?cent(?:er|re)s?|sites?|colos?|co-?location(?: (?:site|facility|cage))?|dcs?|campus|headquarters')})\s+(?:(?:is|are|sits|based|located)\s+)?(?:in|at|near|outside)\s+(?:downtown\s+)?(${CAPS})`, 'g'), (m) => ({ at: m[1] })],
  // "Site: Tulsa"
  [new RegExp(String.raw`\b(?:${anyCase('site|location|data ?cent(?:er|re)|dc|colo')})\s*[:=]\s*(${CAPS})`, 'g'), (m) => ({ at: m[1] })],
  // "the Columbus data center", "Harbour DC"
  [new RegExp(String.raw`\b(${CAPS})\s+(${NOUN})\b`, 'g'), (m) => ({ at: DIRECTION.test(m[1]!) || (/^(?:warehouse|plant|office)$/.test(m[2]!) && !isCity(m[1]!)) ? `${m[1]} ${m[2]}` : m[1] })],
]
const SUBJECT_ROLE = PATTERNS[4]![0]
/** "North Campus" is not called North. */
const DIRECTION = /^(?:North|South|East|West|Main|Upper|Lower|Central|Old|New|Downtown|Uptown|Inner|Outer|Northeast|Northwest|Southeast|Southwest)$/
const PAIR = new RegExp(String.raw`\b(?:(?:two|both|three|2|3)\s+(?:${NOUN})\s*(?::|,|-|\u2013|\(|in|at)\s*|between\s+|(?:in|at)\s+(?:each|both)\s+(?:of\s+)?)(${CAPS})(?:\s*\(([^)]*)\))?(?:\s*,\s*(${CAPS})(?:\s*\(([^)]*)\))?)?\s*,?\s*(?:and|&|to)\s+(${CAPS})(?:\s*\(([^)]*)\))?`, 'g')
const SMALLER = new RegExp(String.raw`\b(${anyCase('yards|plants|mills|terminals|depots|factories|distribution cent(?:er|re)s|(?:remote|smaller|small|satellite|other) (?:sites|offices|locations)')})\s+(?:(?:are|is)\s+)?(?:in|at|:)\s+(${CAPS}(?:,?\s+[A-Z]{2}\b)?(?:\s*,\s*(?:and\s+)?${CAPS}(?:,?\s+[A-Z]{2}\b)?)*(?:\s*,?\s+(?:and|&)\s+${CAPS}(?:,?\s+[A-Z]{2}\b)?)?)`, 'g')
const LONE = new RegExp(String.raw`\b(production|prod|primary|main|dr|disaster recovery|secondary|second|standby|recovery|backup|failover|ha|third|branch|remote)\s+(?:${NOUN})\b`, 'gi')

/** "main campus" and "DR colo" say more than "the production site", so they stay as the client put them. */
const OWN_WORDS = /\b(?:campus|colos?|co-?location|plant|office|building|warehouse|room)$/i
const ownName = (t: string) => cap(t.toLowerCase().replace(/\s+/g, ' ').replace(/^(?:dr|ha)\b/, (x) => x.toUpperCase()).replace(/^disaster recovery/, 'DR').replace(/^prod\b/, 'production').replace(/colos$/, 'colo'))
/** Creates the sites one sentence or heading names. */
export function placesIn(d: Draft, typed: string, line: Line, hits: Hit[], base: Stance = 'is'): Found[] {
  const text = cased(d, typed), found: Found[] = [], overlaps = (s: number, e: number) => found.some((f) => s < f.end && e > f.start)
  const make = (at: string | undefined, role: string | undefined, start: number, end: number) => {
    const p = place(d, at)
    if (!p || d.vacated.has(squash(p.name)) || stanceOf(text, start, end, base) !== 'is') return
    const own = role ? roleOf(role) : undefined, behind = own ? undefined : AS_ROLE.exec(text.slice(end))?.[1], r = own ?? (behind ? roleOf(behind) : undefined), state = p.state ?? stateBehind(text.slice(end))
    const known = d.findSite(p.name)
    // "backup in Dayton" says what is kept there; it does not make Dayton the main site
    const s = d.site({ name: p.name, role: r, kind: /\b(?:colo|co-?location)/i.test(text.slice(Math.max(0, start - 30), end + 12)) ? 'colo' : undefined, origin: typed, line: line.n })
    if (known && r && !known.roleSaid) { known.role = r; known.roleSaid = true }
    if (/\b(?:colo|co-?location)/i.test(text.slice(Math.max(0, start - 30), end + 12))) s.kind = 'colo'
    s.location ??= state ? `${p.name}, ${state}` : undefined
    if (/\b(?:hq|head ?office|headquarters)\b/i.test(role ?? '')) s.aka.add('hq')
    found.push({ site: s, start, end })
  }
  for (const m of text.matchAll(PAIR)) {
    const names = [[m[1], m[2]], [m[3], m[4]], [m[5], m[6]]].filter((x) => x[0]) as [string, string | undefined][]
    if (names.some(([n]) => !place(d, n) || d.runs.has(squash(n)) || d.findPartition(n))) continue // "19TB between PRODI and DEVI"
    let at = m.index
    for (const [n, r] of names) { at = text.indexOf(n, at); if (!overlaps(at, at + n.length)) make(n, r, at, at + n.length); at += n.length }
  }
  for (const m of text.matchAll(SMALLER)) { // "yards in Lubbock, Midland and Hobbs NM"
    if (/\b(?:customers?|clients?|partners?|suppliers?|vendors?|competitors?)(?:'s?|s')?\s+(?:\w+\s+)?$/i.test(text.slice(0, m.index))) continue
    const names = m[2]!.split(/\s*,\s*(?:and\s+|&\s*)?|\s+(?:and|&)\s+/).map((x) => x.trim()).filter((x) => !STATES.has(x)), word = oneOf(m[1]!), many = names.length > 1 && names.length < 9
    if (!many || !names.every((x) => place(d, x)) || !names.some((x) => isTown(place(d, x)!.name))) continue
    let at = m.index + m[1]!.length
    const sites: DSite[] = []
    for (const x of names) { at = text.indexOf(x, at); if (!overlaps(at, at + x.length)) make(x, 'branch', at, at + x.length); const f = found.find((y) => y.start === at); if (f) sites.push(f.site); at += x.length }
    if (sites.length) d.places.set(word, sites)
  }
  for (const [re, pick] of PATTERNS) for (const m of text.matchAll(re)) {
    const { role, at } = pick(m)
    if (!at) continue
    const start = text.indexOf(at.split(' ')[0]!, re === SUBJECT_ROLE ? m.index + m[0].length - at.length : m.index), end = start + at.length
    // "Columbus runs prod, Dayton OH is dr": the second name starts a statement of its own
    if (re === PATTERNS[0]![0] && /,\s*$/.test(text.slice(m.index, start)) && /^(?:,?\s+[A-Z]{2})?\s+(?:is|are|has|runs?|hosts?|handles|gets?|holds?)\b/.test(text.slice(end))) continue
    if (re === PATTERNS.at(-1)![0] && /[A-Z]/.test(m[2]![0]!) && /^\s(?:Society|Trust|Bank|Company|Co|Group|Inc|Ltd|LLC|Corp\w*|Association|Union|Authority|Supply|Supplies|Products|Materials|Systems|Solutions|Services|Contractors)\b/.test(text.slice(m.index + m[0].length))) continue // a firm, not a building
    if (!overlaps(start, end)) make(at, role, start, end)
  }
  for (const x of spoken(d, text, hits)) {
    const end = x.start + x.at.length, had = found.find((f) => x.start < f.end && end > f.start)?.site, r = x.role ? roleOf(x.role) : undefined
    if (!had) make(x.at, x.role, x.start, end); else if (r && !had.roleSaid) { had.role = r; had.roleSaid = true }
  }
  // "Production S1022 at Reading", "an S914 in Dayton": the machine says that what follows is a place
  for (const h of hits) {
    if (!h.products.some((p) => /server|mainframe|storage|tape|switch|director|appliance/.test(p.category))) continue
    const m = new RegExp(String.raw`^(?:\s+(?:servers?|box(?:es)?|arrays?|switch(?:es)?|librar(?:y|ies)|mainframe|storage))?\s+(?:(?:sits|sitting|located|installed|running|is|are)\s+)?(?:at|in)\s+(?:the\s+|our\s+|their\s+)?(?:(DR)\b|(${CAPS}))(?=\s*(?:[.,;()]|$|and\b|with\b|\s-|that\b|which\b|for\b|runs?\b))`).exec(text.slice(h.end))
    if (!m) continue
    const at = h.end + m[0].length - (m[1] ?? m[2]!).length, before = text.slice(0, h.start).split(/[.;,]/).at(-1)!, role = new RegExp(String.raw`\b(${ROLE_WORD})\b(?!.*\b(?:${ROLE_WORD})\b)`).exec(before)?.[1]
    if (overlaps(at, at + (m[1] ?? m[2]!).length)) continue
    if (m[1]) { if (stanceOf(text, h.start, h.end, base) === 'is') { const s = d.sites.find((x) => x.role === 'dr' && x.roleSaid) ?? d.site({ role: 'dr', origin: typed, line: line.n }); if (!s.name) { s.name = 'DR site'; s.named = false } found.push({ site: s, start: at, end: at + 2 }) } } else make(m[2], role, at, at + m[2]!.length)
  }
  cloudsIn(d, text, typed, line, hits, base, found)
  for (const x of sentTo(d, text, typed, line, base)) if (!overlaps(x.start, x.end)) found.push(x)
  for (const m of text.matchAll(LONE)) { // "the DR site has an old S814": a site with no name yet
    const role = roleOf(m[1]!), start = m.index, end = start + m[0].length
    if (!role || overlaps(start, end)) continue
    const known = d.sites.find((s) => s.role === role && s.roleSaid)
    const beside = found.find((f) => !f.site.roleSaid || f.site.role === role)
    if (known) { found.push({ site: known, start, end }); continue }
    if (beside) { beside.site.role = role; beside.site.roleSaid = true; continue }
    if (stanceOf(text, start, end, base) !== 'is') continue
    const s = d.site({ role, origin: typed, line: line.n })
    s.name = OWN_WORDS.test(m[0]) ? ownName(m[0]) : role === 'production' ? 'Production site' : role === 'dr' ? (/second/i.test(m[1]!) ? 'Second site' : 'DR site') : cap(m[0])
    s.named = false
    found.push({ site: s, start, end })
  }
  return found
}

const SENT = new RegExp(String.raw`\b(${anyCase('(?:replicat(?:e|es|ed|ing|ion)|mirror(?:s|ed|ing)?|cop(?:y|ies|ied|ying)|fail(?:s|ed|ing)?[ -]?over|mimix|zerto|hyperswap|metro mirror|global mirror|data ?guard|hsr|hadr|srdf|snapmirror|remote journal(?:ing|s)?)')})\b((?:(?!\b(?:from|but|while|because|goes|go|went)\b)(?:[^.;:]|\.(?=\d))){0,60}?)\s(?:to|into)\s+((?:an?|the|our|their|another)\s+(?:[\w-]+\s+){1,3}(?:in|at)\s+)?(${CAPS})(?![\w'&])`, 'g')
const A_THING = /^\s+(?:replicas?|nodes?|clusters?|groups?|databases?|instances?|lpars?|partitions?|vms?|libraries|library|cop(?:y|ies)|images?|queues?|tables?|buckets?|shares?|folders?|drives?|appliances?|team|department|dept)\b/i
const IS_DATA = /\b(?:back-?ups?|data(?:bases?)?|disks?|volumes?|luns?|vms?|virtual|machines?|servers?|partitions?|lpars?|everything|images?|saves?|tapes?|cartridges?|files?|journals?|snapshots?|production|storage|systems?|arrays?)\b/i
/** "PRODI replicates to Dayton": nobody calls Dayton a site, but whatever receives the copies has to stand somewhere. */
function sentTo(d: Draft, text: string, typed: string, line: Line, base: Stance): Found[] {
  const out: Found[] = []
  for (const m of text.matchAll(SENT)) {
    const end = m.index + m[0].length, start = end - m[4]!.length, p = place(d, m[4]), verb = m.index + m[1]!.length, known = p && d.findSite(p.name)
    if (p) p.state ??= stateBehind(text.slice(end))
    if (known) { if (known.origin === typed) out.push({ site: known, start, end }); continue } // made from this sentence on the first look
    if (!p || d.vacated.has(squash(p.name)) || NOT_A_SITE.test(p.name) || A_THING.test(text.slice(end)) || (/^[A-Z\d]+$/.test(p.name) && !p.state && !isCity(p.name)) || d.runs.has(squash(p.name)) || d.findPartition(p.name) || d.named(p.name) || copiesIn(d, p.name, [], 'is').length) continue
    if (stanceOf(text, start, end, base) !== 'is' || stanceOf(text, m.index, verb, base) !== 'is' || /\b(?:could|should|might|may|would|will)\s+(?:\w+\s+)?$/i.test(text.slice(0, m.index)) && !/^fail/i.test(m[1]!)) continue
    const from = Math.max(0, ...[...text.slice(0, m.index).matchAll(/[;:.]\s/g)].map((x) => x.index)), what = text.slice(from, start), saves = /\b(?:back(?:ed|s)?[- ]?ups?|tapes?|cartridges?|saves)\b/i.test(what) || (d.matcher.scan(what).some((h) => /^(?:backup|backup-appliance|virtual-tape)$/.test(h.product?.category ?? '')) && !/\b(?:vms?|virtual|servers?|machines?|partitions?|lpars?)\b/i.test(m[2]!) && !/\b(?:vms?|servers?|machines?|partitions?|lpars?)\s+(?:(?:is|are|gets?)\s+)?$/i.test(text.slice(0, m.index)))
    if (/^cop/i.test(m[1]!) && !m[3] && !p.state && !isCity(p.name)) { // a report, and even the data, can be copied to Dana, so the name has to be a place on its own
      if ((IS_DATA.test(what) && !/\b(?:reports?|e-?mails?|logs?|invoices?|letters?|minutes|notes|spreadsheets?)\b/i.test(what)) || d.matcher.scan(what).length || [...d.runs].some((r) => squash(what).includes(r))) d.ask(2, `The text says something is copied to ${p.name}. Is that another site, or a person or a department?`)
      continue
    }
    if (/'s$/.test(p.name)) p.name += /^\s+[a-z]+/.exec(text.slice(end))?.[0].replace(/\s+/, ' ') ?? '' // "Dana's house"
    const site = d.site({ name: p.name, role: saves ? 'backup' : 'dr', origin: typed, line: line.n })
    site.location ??= p.state ? `${p.name}, ${p.state}` : undefined
    d.assume(site, 'role', saves ? 'backup site' : 'recovery site', saves ? 'backups are copied there, and nothing is said to be able to run there' : /^fail/i.test(m[1]!) ? 'the text says work moves there after a failure' : 'copies are sent there, and the text does not say what else is there')
    d.ask(2, saves ? `Is there anything at ${p.name} that could run production, or only the copies of the backups?` : `What is at ${p.name}: is there equipment that could run production if the main site were lost?`)
    out.push({ site, start, end })
  }
  return out
}

const REGION = String.raw`(?:\s*(?:in|at|,|\(|-)?\s*(?:the\s+)?((?:us|eu|ap|ca|uk|br|jp|au|af|me|sa)-[a-z]+(?:-?\d+)?|(?:dal|wdc|sao|tor|mon|lon|fra|syd|tok|osa|che|mad)\d{2}|(?:East|West|North|South|Central) (?:US|Europe|Asia)(?: \d)?|(?:US|UK|EU) (?:East|West|South|North)(?: \d)?|(?!(?:DR|HA|IBM|AWS)\b)[A-Z][a-z]+(?:\s[A-Z][a-z]+)?(?: \d{1,2}\b)?))?`
/** Cloud services and the region they are in. A cloud used for recovery is a DR site. */
function cloudsIn(d: Draft, text: string, typed: string, line: Line, hits: Hit[], base: Stance, found: Found[]) {
  for (const h of hits) {
    // "Azure Site Recovery" is a service in Azure, whether or not Azure is named again
    const p = h.product && /^(?:ha-dr|backup)$/.test(h.product.category) && !/server|mabs/i.test(h.text) ? [...d.catalog.products.values()].find((x) => x.category === 'cloud-provider' && x.vendor === h.product!.vendor && h.product!.name.startsWith(`${x.aliases[0]} `)) : h.product
    if (!p || !/^cloud-(?:provider|compute|storage)$/.test(p.category)) continue
    const stance = stanceOf(text, h.start, h.end, base)
    if (stance !== 'is') { if (!d.remarks.some((r) => r.line === line.n && r.topic === p.name)) d.remarks.push({ topic: p.name, stance, text, line: line.n }); continue }
    if (/client location|private cloud/i.test(p.name)) continue
    const m = new RegExp(`^${REGION}`).exec(text.slice(h.end)), said = /^\s+(?:elastic|site|disaster|backup)\b/i.test(text.slice(h.end)) ? undefined : m?.[1], region = said && !NOT_PLACE.has(said.split(' ')[0]!.toLowerCase()) ? said : undefined
    const clause = text.slice(Math.max(0, h.start - 40), h.end + 45)
    const dr = /\b(?:DR|disaster recovery|recovery site|fail ?over|standby)\b/i.test(clause), vendor = p.vendor.split(' ')[0]
    const known = d.sites.find((s) => s.kind === 'cloud' && (s.providerId === p.id || (!!s.providerId && d.catalog.product(s.providerId)?.vendor === p.vendor)) && (!region || !s.region || s.region === region))
    const label = p !== h.product || h.text === h.text.toLowerCase() ? p.aliases[0] ?? p.name : h.text
    const s = known ?? d.site({ name: `${label}${region ? ` ${region}` : ''}`, role: dr ? 'dr' : 'cloud', kind: 'cloud', providerId: p.id, region, origin: typed, line: line.n })
    if (!known) { s.aka.clear(); if (region) for (const w of siteWords(region)) s.aka.add(w) }
    s.region ??= region
    if (known && dr && known.role === 'cloud') known.role = 'dr'
    found.push({ site: s, start: h.start, end: h.end + (region && m ? m[0].length : 0) })
    if (vendor && p.category === 'cloud-compute' && !d.devices.some((x) => x.site === s && x.productId === p.id)) d.device({ name: label, productId: p.id, site: s, origin: typed, line: line.n })
  }
}

/** Mentions of sites already known, by name or by role, so later sentences can point at them. */
export function siteRefs(d: Draft, typed: string): Found[] {
  const text = cased(d, typed), out: Found[] = []
  for (const s of d.sites) {
    for (const w of s.aka) for (const m of text.matchAll(new RegExp(`\\b${w.replace(/[^\p{L}\p{N}]/gu, '')}\\b`, 'gi'))) if (/^[A-Z]/.test(m[0]) || w.length > 4) out.push({ site: s, start: m.index, end: m.index + m[0].length })
    if (s.kind === 'colo' && d.sites.filter((x) => x.kind === 'colo').length === 1) for (const m of text.matchAll(/\b(?:the|our|their|that)\s+(?:colo|co-?location(?: (?:site|facility|cage))?)\b/gi)) out.push({ site: s, start: m.index, end: m.index + m[0].length })
    if (!s.roleSaid && s.role !== 'production') continue
    const re = s.role === 'dr' ? new RegExp(String.raw`\b(?:dr|disaster recovery|second(?:ary)?|recovery|standby|failover|backup|other|remote)\s+(?:${NOUN})\b|(?<=\b(?:at|in)\s)DR\b|\bDR(?=\s+(?:is|has|runs|side|end|box|server|array)\b|\s*:)`, 'gi')
      : s.role === 'production' ? new RegExp(String.raw`\b(?:production|prod|primary|main)\s+(?:${NOUN})\b|(?<=\bin\s)production\b|\b(?:Production|Prod|HQ|Primary)(?=\s+(?:is|has|runs|side|end)\b|\s*:)`, 'g')
        : s.role === 'ha' ? new RegExp(String.raw`\bHA\s+(?:${NOUN})\b`, 'gi') : null
    if (re) for (const m of text.matchAll(re)) out.push({ site: s, start: m.index, end: m.index + m[0].length })
  }
  return out.sort((a, b) => a.start - b.start)
}

/** "prod in Columbus on an S1022, dr in Dayton on an S914": the second half starts with its own place. */
const NEXT = new RegExp(String.raw`(?:,|\band\b)\s+(?:and\s+|but\s+)?(?:(?:the|our|their)\s+)?(?:${ROLE_WORD})\b`, 'i')
/** The site a mention belongs to: the nearest one named in the sentence, else the label, else the heading. */
export function siteAt(d: Draft, refs: Found[], text: string, start: number, end: number, s: Sentence): DSite | undefined {
  // "two S1022s in production, one S914 at DR"
  if (/^\s*(?:servers?|box(?:es)?|arrays?)?\s*(?:in|for)\s+production\b/i.test(text.slice(end))) { const home = refs.find((r) => r.site === d.home)?.site ?? d.home; return home ?? undefined }
  let best: DSite | undefined, cost = Infinity
  for (const r of refs) {
    const between = r.start >= end ? text.slice(end, r.start) : text.slice(r.end, start)
    if (r.start >= end && /\bto\s+(?:the\s+)?[A-Z][\w-]*\s+(?:at|in|on)\b/.test(between)) continue // "ORAPRD, Data Guard to ORADR at the second site"
    // "Metro Mirror to a second DS8910F in Hartford": the first one is not in Hartford
    if (r.start >= end && /\b(?:replicat\w*|mirror\w*|cop(?:y|ies|ied)|hyperswap|to|with)\b[^.;]*\b(?:to|with)\s+(?:an?|the|its|another|one)\s+(?:second|other|another|identical|matching|smaller|older|twin|similar)\b|\b(?:to|with)\s+(?:a second|another|its twin)\b/i.test(between)) continue
    // "the S1022 replicates to Dayton" says where the copy is, not where the S1022 is
    if (r.start >= end && /\b(?:replicat\w*|mirror\w*|cop(?:y|ies|ied)|fail\w*[ -]?over)\b[^.;]*\b(?:to|into)\s+$/i.test(between)) continue
    // "an S1022 and a FlashSystem 9500 replicating to a FlashSystem 7300 in Dayton": only the last one is in Dayton
    if (r.start >= end && /\b(?:replicat\w*|mirror\w*|cop(?:y|ies|ied))\b[^.;]*\b(?:to|into|onto)\s+(?:(?:an?|the|our|its|one)\s+)?(?=[^.;,]*\d)(?:(?!\b(?:both|all|from)\b)[^.;,])*\b(?:in|at)\s+(?:the\s+)?$/i.test(between)) continue
    let c = between.length + (r.start >= end ? 0 : 4)
    if (r.end <= start && /^\s*[,;]/.test(between) && /\b(?:in|at)\s+(?:the\s+)?$/.test(text.slice(0, r.start)) && /[\w)]\s+(?:in|at)\s+(?:the\s+)?$/.test(text.slice(0, r.start)) && !/^\W*(?:in|at)\s+(?:the\s+)?$/i.test(text.slice(0, r.start)) && refs.some((x) => x.start >= end && /^[^.;]*\b(?:in|at)\s+(?:the\s+)?$/.test(text.slice(end, x.start)) && !refs.some((y) => y.start >= end && y.end <= x.start))) c += 60 // the list went on to the next place
    if (/[;.]|, (?:and |but )?(?:the|they|we|there|two|a|an)\b| and (?:a|an|the|two|\d)\b|\bfrom\b|\bto\b/i.test(between) || (r.start >= end && (NEXT.test(between) || (/^\s*,\s*(?:(?:and|but|the|our|their)\s+)*$/i.test(between) && /^\s+(?:is|are|has|have|runs?|sits|holds?)\b/i.test(text.slice(r.end)))))) c += 60
    if (r.start >= end && /^\s*(?:\([^)]*\)\s*)?(?:[\w-]+\s+)?(?:in|at|over in|out of)\s+(?:the\s+)?$/.test(between)) c -= 20
    if (c < cost) { cost = c; best = r.site }
  }
  return best ?? s.spot ?? s.site
}

/** Records what a heading or sentence says about places. */
export function readPlaces(d: Draft, s: Sentence, hits: Hit[], base: Stance) {
  const found = placesIn(d, s.text, s.line, hits, base)
  const km = distanceIn(s.text)
  const labelled = s.label ? found.find((f) => f.end <= s.label!.length + 1) : undefined
  if (labelled) s.spot = labelled.site; else if (s.label && s.text.length > s.label.length) {
    const role = new RegExp(`^(?:${ROLE_WORD})(?:\\s+(?:${NOUN}))?$`, 'i').test(s.label) ? roleOf(s.label) : undefined, named = d.findSite(s.label)
    if (named && siteWords(s.label).length <= 2) s.spot = named; else if (role && role !== 'backup' && base === 'is' && !/^\s*[:-]\s*(?:none|no\b|nothing|not\b|n\/a|\?|tb[cd])/i.test(s.text.slice(s.label.length))) {
      s.spot = found.find((f) => f.site.role === role)?.site ?? d.sites.find((x) => x.role === role && x.roleSaid) ?? unnamed(d, role, s, s.label)
    }
  }
  if (km && !/\b(?:fib(?:er|re)|cable|run|reach|circuit|radius)\b/i.test(s.text)) {
    const far = found.find((f) => f.site.role !== 'production' && f.site.kind !== 'cloud')?.site ?? siteRefs(d, s.text).find((r) => r.site !== d.home && r.site.kind !== 'cloud')?.site
    if (far) { far.distanceKm ??= km; say(s, `${far.name} is ${km} km from the main site`, far) } else d.pendingKm = { km, s: s.text }
  }
  for (const h of hits) if (h.product && /^cloud-(?:provider|compute|storage)$/.test(h.product.category)) { const r = d.remarks.find((x) => x.line === s.line.n && x.topic === h.product!.name); if (r) say(s, `${{ no: 'Said not to be in use', plan: 'Only being considered, so not drawn', was: 'No longer in use, so not drawn', maybe: 'In doubt, so not drawn' }[r.stance]}: ${r.topic}`) }
  const clouds = found.filter((f) => f.site.kind === 'cloud').map((f) => f.site)
  if (clouds.length) s.clouds = clouds
  for (const f of found) say(s, f.site.kind === 'cloud' ? `Cloud: ${f.site.name}` : `Site: ${f.site.name}`, f.site)
  return found
}
function unnamed(d: Draft, role: Role, s: Sentence, said = ''): DSite {
  const x = d.site({ role, origin: s.text, line: s.line.n })
  if (!x.name) { x.name = OWN_WORDS.test(said) ? ownName(said) : role === 'production' ? 'Production site' : role === 'dr' ? 'DR site' : `${role.toUpperCase()} site`; x.named = false }
  return x
}
/** "Production - Columbus, OH" as a heading. */
export function headingPlace(d: Draft, h: Heading): DSite | undefined {
  const text = h.text, town = d.matcher.scan(text).length ? null : townHeading(text)
  if (town) {
    const s = d.site({ name: town.name, role: town.said ? roleOf(town.said) : undefined, kind: /\bcolo/i.test(town.said ?? '') ? 'colo' : undefined, origin: text, line: h.line.n })
    if (town.state && STATES.has(town.state)) s.location ??= `${town.name}, ${town.state}`
    return s
  }
  const found = placesIn(d, text, h.line, d.matcher.scan(text))
  if (found[0]) { const km = distanceIn(text); if (km && found[0].site.role !== 'production') found[0].site.distanceKm ??= km; return found[0].site }
  const known = d.findSite(text)
  if (known && text.split(/\s+/).length <= 5) return known
  const role = new RegExp(`^(?:the\\s+)?(?:${ROLE_WORD})(?:\\s+(?:${NOUN}|environment))?\\s*(?:\\([^)]*\\))?$`, 'i').test(text) ? roleOf(text) : undefined
  if (role && role !== 'backup') return d.sites.find((x) => x.role === role && x.roleSaid) ?? unnamed(d, role, { text, line: h.line } as Sentence, text)
  return undefined
}
