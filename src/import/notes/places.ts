import type { Draft } from '../draft'
import { siteWords } from '../draft'
import type { Hit } from '../matcher'
import { cap, squash } from '../text'
import type { DSite, Line } from '../types'
import { distanceIn } from './figures'
import { say, type Heading, type Sentence } from './sentences'
import { stanceOf, type Stance } from './stance'
import { copiesIn } from './techniques'

/** Where things are: "Production - Columbus", "a colo at Quay Street about 40 km away", "DR in PowerVS Dallas". */

type Role = DSite['role']
/** The words in any letter case, inside patterns where the place name must keep its capitals. */
const anyCase = (src: string) => src.replace(/\\.|[a-z]/gi, (c) => (c.length > 1 ? c : `[${c.toLowerCase()}${c.toUpperCase()}]`))
const ROLE_WORD = anyCase(String.raw`production|prod|primary|main|disaster recovery|dr|ha|secondary|second|standby|recovery|failover|backup|third|tertiary|branch|remote|other|head ?office|headquarters|hq|local|campus`)
const NOUN = anyCase(String.raw`data ?cent(?:er|re)s?|data ?rooms?|computer rooms?|server rooms?|machine rooms?|dcs?|sites?|colos?|co-?location(?: (?:site|facility|cage))?|facilit(?:y|ies)|locations?|campus|buildings?|warehouse|plant|office|cage|suite|rooms?`)
const CAPS = String.raw`[A-Z][\w'&.]*(?:-[A-Z]\w+)*(?:\s+(?:[A-Z][\w'&]*(?:-[A-Z]\w+)*|of(?=\s[A-Z])|\d{1,2}(?=\b(?!\s*-?\s*(?:x|k(?:m|ilomet)\w*|mi(?:n|le)?s?|min(?:ute)?s?|hours?|hrs?|h|days?|weeks?|months?|years?|TB|GB|Gb|G|MW|kW|cores?|racks?|people|users?|staff|of|percent|away|LPARs?|partitions?|servers?|hosts?|VMs?)\b|\s*%))))*`
const NOT_PLACE = new Set(`the a an we they it our their this that there these those single sole just only another is are has have had runs one two three four five both all no none not and or but with for from to in on at by of as if so yes i he she
power storage server servers network san lan wan lpar lpars vios hmc ibm dell hpe cisco vmware dr ha prod production primary secondary main test dev development backup backups replication recovery plan plans site sites data center centre
datacenter dc hq tape disk array flash cloud os aix linux windows ibmi rpo rto ups it erp current environment infrastructure today everything nothing nightly weekly daily monday tuesday wednesday thursday friday saturday sunday january
february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec q1 q2 q3 q4 old new nobody someone mpls vpn fc eth iscsi nfs partition partitions vm vms system systems box boxes
workload workloads application applications database role owner notes note summary overview compute security tests testing failover standby second disaster virtual physical rack racks room same only still about roughly global metro mirror sync async parallel sysplex hyperswap active passive powerha`.split(/\s+/))

export const roleOf = (w: string): Role | undefined => {
  const t = w.toLowerCase()
  if (/\b(?:dr|disaster|secondary|second|standby|recovery|failover)\b/.test(t)) return 'dr'
  if (/\bbackup\b/.test(t)) return 'backup'
  if (/\bha\b/.test(t)) return 'ha'
  if (/\b(?:branch|remote|third|tertiary|other)\b/.test(t)) return 'branch'
  if (/\b(?:production|prod|primary|main|head ?office|headquarters|hq)\b/.test(t)) return 'production'
  return undefined
}

/** Trims a run of capitalised words down to a place name, or rejects it. */
function place(d: Draft, raw: string | undefined): { name: string; state?: string } | undefined {
  if (!raw) return undefined
  const words = raw.trim().split(/\s+/)
  while (words.length && NOT_PLACE.has(words.at(-1)!.toLowerCase().replace(/\W/g, '')) && !/^(?:DC|HQ)$/.test(words.at(-1)!)) words.pop()
  if (!words.length || NOT_PLACE.has(words[0]!.toLowerCase().replace(/\W/g, ''))) return undefined
  const state = words.length > 1 && STATES.has(words.at(-1)!) ? words.pop() : undefined, name = words.join(' ').replace(/[.,]$/, '')
  if (name.length < 3 || /^[A-Z]{2,}\d+[A-Z]*$/.test(name) || /^[A-Z][A-Z\d_-]+$/.test(name) && /\d|[_-]/.test(name) || d.matcher.scan(name).length || !siteWords(name).length) return undefined
  return { name, state }
}
const STATES = new Set('AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY AB BC MB NB NS ON QC SK'.split(' '))

interface Found { site: DSite; start: number; end: number }
const PATTERNS: [RegExp, (m: RegExpExecArray) => { role?: string; at?: string }][] = [
  // "DR site in Dayton", "Main site Harbour DC", "DR in a colo at Quay Street", "Primary data center: Albany"
  [new RegExp(String.raw`\b(${ROLE_WORD})(?:\s+(?:and\s+)?(?:${NOUN}))?\s*(?:(?:is|are|runs?|sits|lives?|stays)\s+)?(?:(?:hosted|located|based|housed)\s+)?(?:(?:in|at|out of|from)\s+(?:(?:an?|the|our|their)\s+)?(?:[a-z]+\s+)?(?:(?:${NOUN})\s+)?(?:(?:in|at|near|called)\s+)?|(?::|-|\u2013|\u2014|,|\()\s*(?:in |at )?(?:(?:the|our|their)\s+)?)(${CAPS})(?![\w'&])(?!\s+(?:is|as|for)\s+(?:(?:the|our|their|used for|for)\s+)?(?:${ROLE_WORD})\b)`, 'g'), (m) => ({ role: m[1], at: m[2] })], // not "Oslo is production, Bergen is DR"
  [new RegExp(String.raw`\b(${ROLE_WORD})(?:\s+(?:${NOUN}))?\s+(?:is|=)\s+(?:(?:the|our|their)\s+)?(${CAPS})\s+(?:${NOUN})\b`, 'g'), (m) => ({ role: m[1], at: m[2] })],
  [new RegExp(String.raw`\b(DR)\s+(?:is|=)\s+(?:(?:the|our|their)\s+)?(${CAPS})(?=[.,;(]|$)`, 'g'), (m) => ({ role: m[1], at: m[2] })],
  [new RegExp(String.raw`\b(${ROLE_WORD})\s+(?:${NOUN})\s+(?:(?:is|called|named)\s+)?(?:(?:in|at)\s+)?(${CAPS})`, 'g'), (m) => ({ role: m[1], at: m[2] })],
  // "Dayton (DR)", "Columbus is the production site", "Dayton is DR"
  [new RegExp(String.raw`\b(${CAPS})(?:\s+(?:${NOUN}))?\s*(?:\(|,\s*(?:the|our|their)\s+|\s(?:is|as)\s+(?:the\s+|our\s+|their\s+|used\s+for\s+|for\s+)?)\s*(${ROLE_WORD})\b(?!\s+(?:lpars?|partitions?|servers?|box|vms?))`, 'g'), (m) => ({ role: m[2], at: m[1] })],
  // "Columbus OH main data center"
  [new RegExp(String.raw`\b(${CAPS})(?:,\s*[A-Z]{2})?\s+(?:(?:is\s+)?(?:the|our|their)\s+)?(${ROLE_WORD})\s+(?:${NOUN})\b`, 'g'), (m) => ({ role: m[2], at: m[1] })],
  // "Single site in Boulder", "space at a colo in OKC"
  [new RegExp(String.raw`\b(?:${anyCase('data ?cent(?:er|re)s?|sites?|colos?|co-?location(?: (?:site|facility|cage))?|dcs?|campus|headquarters')})\s+(?:(?:is|are|sits|based|located)\s+)?(?:in|at|near|outside)\s+(?:downtown\s+)?(${CAPS})`, 'g'), (m) => ({ at: m[1] })],
  // "Site: Tulsa"
  [new RegExp(String.raw`\b(?:${anyCase('site|location|data ?cent(?:er|re)|dc|colo')})\s*[:=]\s*(${CAPS})`, 'g'), (m) => ({ at: m[1] })],
  // "the Columbus data center", "Harbour DC"
  [new RegExp(String.raw`\b(${CAPS})\s+(${NOUN})\b`, 'g'), (m) => ({ at: /^(?:warehouse|plant|office)$/.test(m[2]!) ? `${m[1]} ${m[2]}` : m[1] })],
]
const PAIR = new RegExp(String.raw`\b(?:(?:two|both|three|2|3)\s+(?:${NOUN})\s*(?::|,|-|\u2013|\(|in|at)\s*|between\s+)(${CAPS})(?:\s*\(([^)]*)\))?(?:\s*,\s*(${CAPS})(?:\s*\(([^)]*)\))?)?\s*,?\s*(?:and|&|to)\s+(${CAPS})(?:\s*\(([^)]*)\))?`, 'g')
const LONE = new RegExp(String.raw`\b(production|prod|primary|main|dr|disaster recovery|secondary|second|standby|recovery|backup|failover|ha|third|branch|remote)\s+(?:${NOUN})\b`, 'gi')

/** Creates the sites one sentence or heading names. */
export function placesIn(d: Draft, text: string, line: Line, hits: Hit[], base: Stance = 'is'): Found[] {
  const found: Found[] = [], overlaps = (s: number, e: number) => found.some((f) => s < f.end && e > f.start)
  const make = (at: string | undefined, role: string | undefined, start: number, end: number) => {
    const p = place(d, at)
    if (!p || stanceOf(text, start, end, base) !== 'is') return
    const r = role ? roleOf(role) : undefined, state = p.state ?? /^,\s*([A-Z]{2})\b(?!\s*(?:site|has))/.exec(text.slice(end))?.[1]
    const known = d.findSite(p.name)
    // "backup in Dayton" says what is kept there; it does not make Dayton the main site
    const s = d.site({ name: p.name, role: r, kind: /\b(?:colo|co-?location)/i.test(text.slice(Math.max(0, start - 30), end + 12)) ? 'colo' : undefined, origin: text, line: line.n })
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
  for (const [re, pick] of PATTERNS) for (const m of text.matchAll(re)) {
    const { role, at } = pick(m)
    if (!at) continue
    const start = text.indexOf(at.split(' ')[0]!, m.index), end = start + at.length
    if (!overlaps(start, end)) make(at, role, start, end)
  }
  // "Production S1022 at Reading", "an S914 in Dayton": the machine says that what follows is a place
  for (const h of hits) {
    if (!h.products.some((p) => /server|mainframe|storage|tape|switch|director|appliance/.test(p.category))) continue
    const m = new RegExp(String.raw`^(?:\s+(?:servers?|box(?:es)?|arrays?|switch(?:es)?|librar(?:y|ies)|mainframe|storage))?\s+(?:(?:sits|sitting|located|installed|running|is|are)\s+)?(?:at|in)\s+(?:the\s+|our\s+|their\s+)?(?:(DR)\b|(${CAPS}))(?=\s*(?:[.,;()]|$|and\b|with\b|\s-|that\b|which\b|for\b|runs?\b))`).exec(text.slice(h.end))
    if (!m) continue
    const at = h.end + m[0].length - (m[1] ?? m[2]!).length, before = text.slice(0, h.start).split(/[.;,]/).at(-1)!, role = new RegExp(String.raw`\b(${ROLE_WORD})\b(?!.*\b(?:${ROLE_WORD})\b)`).exec(before)?.[1]
    if (overlaps(at, at + (m[1] ?? m[2]!).length)) continue
    if (m[1]) { if (stanceOf(text, h.start, h.end, base) === 'is') { const s = d.sites.find((x) => x.role === 'dr' && x.roleSaid) ?? d.site({ role: 'dr', origin: text, line: line.n }); if (!s.name) { s.name = 'DR site'; s.named = false } found.push({ site: s, start: at, end: at + 2 }) } } else make(m[2], role, at, at + m[2]!.length)
  }
  cloudsIn(d, text, line, hits, base, found)
  for (const x of sentTo(d, text, line, base)) if (!overlaps(x.start, x.end)) found.push(x)
  for (const m of text.matchAll(LONE)) { // "the DR site has an old S814": a site with no name yet
    const role = roleOf(m[1]!), start = m.index, end = start + m[0].length
    if (!role || overlaps(start, end)) continue
    const known = d.sites.find((s) => s.role === role && s.roleSaid)
    const beside = found.find((f) => !f.site.roleSaid || f.site.role === role)
    if (known) { found.push({ site: known, start, end }); continue }
    if (beside) { beside.site.role = role; beside.site.roleSaid = true; continue }
    if (stanceOf(text, start, end, base) !== 'is') continue
    const s = d.site({ role, origin: text, line: line.n })
    s.name = role === 'production' ? 'Production site' : role === 'dr' ? (/second/i.test(m[1]!) ? 'Second site' : 'DR site') : cap(m[0])
    s.named = false
    found.push({ site: s, start, end })
  }
  return found
}

const SENT = new RegExp(String.raw`\b(${anyCase('(?:replicat(?:e|es|ed|ing|ion)|mirror(?:s|ed|ing)?|cop(?:y|ies|ied|ying)|fail(?:s|ed|ing)?[ -]?over)')})\b((?:(?!\b(?:from|but|while|because|goes|go|went)\b)(?:[^.;:]|\.(?=\d))){0,60}?)\s(?:to|into)\s+(?:(?:an?|the|our|their|another)\s+(?:[\w-]+\s+){1,3}(?:in|at)\s+)?(${CAPS})(?![\w'&])`, 'g')
/** Where copies go that is not a place: media, services, tools, firms that collect tapes, and departments that are sent a report. */
const NOT_A_SITE = /^(?:(?:the )?(?:disks?|tapes?|lto|rdx|usb|nas|cifs|smb|nfs|vaults?|object|blob|glacier|wasabi|backblaze|datto|dropbox|box|google|gcp|microsoft|amazon|oracle|sharepoint|onedrive|teams|excel|outlook|github|gitlab|splunk|always|availability|iron mountain|recall|finance|operations|ops|accounting|accounts|legal|audit\w*|marketing|sales|management|engineering|support|payroll|compliance|corporate|personnel|purchasing|procurement|shipping|quality|research)\b|(?:data ?domain|active directory))/i
const A_THING = /^\s+(?:replicas?|nodes?|clusters?|groups?|databases?|instances?|lpars?|partitions?|vms?|libraries|library|cop(?:y|ies)|images?|queues?|tables?|buckets?|shares?|folders?|drives?|appliances?|team|department|dept)\b/i
const IS_DATA = /\b(?:back-?ups?|data(?:bases?)?|disks?|volumes?|luns?|vms?|virtual|machines?|servers?|partitions?|lpars?|everything|images?|saves?|tapes?|cartridges?|files?|journals?|snapshots?|production|storage|systems?|arrays?)\b/i
/** "PRODI replicates to Dayton": nobody calls Dayton a site, but whatever receives the copies has to stand somewhere. */
function sentTo(d: Draft, text: string, line: Line, base: Stance): Found[] {
  const out: Found[] = []
  for (const m of text.matchAll(SENT)) {
    const end = m.index + m[0].length, start = end - m[3]!.length, p = place(d, m[3]), verb = m.index + m[1]!.length, known = p && d.findSite(p.name)
    if (known) { if (known.origin === text) out.push({ site: known, start, end }); continue } // made from this sentence on the first look
    if (!p || NOT_A_SITE.test(p.name) || A_THING.test(text.slice(end)) || (/^[A-Z\d]+$/.test(p.name) && !p.state) || d.runs.has(squash(p.name)) || d.findPartition(p.name) || d.named(p.name) || copiesIn(d, p.name, [], 'is').length) continue
    if (stanceOf(text, start, end, base) !== 'is' || stanceOf(text, m.index, verb, base) !== 'is' || /\b(?:could|should|might|may|would|will)\s+(?:\w+\s+)?$/i.test(text.slice(0, m.index)) && !/^fail/i.test(m[1]!)) continue
    const from = Math.max(0, ...[...text.slice(0, m.index).matchAll(/[;:.]\s/g)].map((x) => x.index)), what = text.slice(from, start), saves = /\b(?:back(?:ed|s)?[- ]?ups?|tapes?|cartridges?|saves)\b/i.test(what) || (d.matcher.scan(what).some((h) => /^(?:backup|backup-appliance|virtual-tape)$/.test(h.product?.category ?? '')) && !/\b(?:vms?|virtual|servers?|machines?|partitions?|lpars?)\b/i.test(m[2]!) && !/\b(?:vms?|servers?|machines?|partitions?|lpars?)\s+(?:(?:is|are|gets?)\s+)?$/i.test(text.slice(0, m.index)))
    if (/^cop/i.test(m[1]!) && !IS_DATA.test(what) && !d.matcher.scan(what).length && ![...d.runs].some((r) => squash(what).includes(r))) continue // "the report is copied to Dana"
    if (/'s$/.test(p.name)) p.name += /^\s+[a-z]+/.exec(text.slice(end))?.[0].replace(/\s+/, ' ') ?? '' // "Dana's house"
    const site = d.site({ name: p.name, role: saves ? 'backup' : 'dr', origin: text, line: line.n })
    site.location ??= p.state ? `${p.name}, ${p.state}` : undefined
    d.assume(site, 'role', saves ? 'backup site' : 'recovery site', saves ? 'backups are copied there, and nothing is said to be able to run there' : /^fail/i.test(m[1]!) ? 'the text says work moves there after a failure' : 'copies are sent there, and the text does not say what else is there')
    d.ask(2, saves ? `Is there anything at ${p.name} that could run production, or only the copies of the backups?` : `What is at ${p.name}: is there equipment that could run production if the main site were lost?`)
    out.push({ site, start, end })
  }
  return out
}

const REGION = String.raw`(?:\s*(?:in|at|,|\(|-)?\s*(?:the\s+)?((?:us|eu|ap|ca|uk|br|jp|au|af|me|sa)-[a-z]+(?:-?\d+)?|(?:dal|wdc|sao|tor|mon|lon|fra|syd|tok|osa|che|mad)\d{2}|(?:East|West|North|South|Central) (?:US|Europe|Asia)(?: \d)?|(?:US|UK|EU) (?:East|West|South|North)(?: \d)?|(?!(?:DR|HA|IBM|AWS)\b)[A-Z][a-z]+(?:\s[A-Z][a-z]+)?(?: \d{1,2}\b)?))?`
/** Cloud services and the region they are in. A cloud used for recovery is a DR site. */
function cloudsIn(d: Draft, text: string, line: Line, hits: Hit[], base: Stance, found: Found[]) {
  for (const h of hits) {
    const p = h.product
    if (!p || !/^cloud-(?:provider|compute|storage)$/.test(p.category)) continue
    const stance = stanceOf(text, h.start, h.end, base)
    if (stance !== 'is') { if (!d.remarks.some((r) => r.line === line.n && r.topic === p.name)) d.remarks.push({ topic: p.name, stance, text, line: line.n }); continue }
    if (/client location|private cloud/i.test(p.name)) continue
    const m = new RegExp(`^${REGION}`).exec(text.slice(h.end)), said = m?.[1], region = said && !NOT_PLACE.has(said.split(' ')[0]!.toLowerCase()) ? said : undefined
    const clause = text.slice(Math.max(0, h.start - 40), h.end + 45)
    const dr = /\b(?:DR|disaster recovery|recovery site|fail ?over|standby)\b/i.test(clause), vendor = p.vendor.split(' ')[0]
    const known = d.sites.find((s) => s.kind === 'cloud' && (s.providerId === p.id || (!!s.providerId && d.catalog.product(s.providerId)?.vendor === p.vendor)) && (!region || !s.region || s.region === region))
    const label = h.text === h.text.toLowerCase() ? p.aliases[0] ?? p.name : h.text
    const s = known ?? d.site({ name: `${label}${region ? ` ${region}` : ''}`, role: dr ? 'dr' : 'cloud', kind: 'cloud', providerId: p.id, region, origin: text, line: line.n })
    if (!known) { s.aka.clear(); if (region) for (const w of siteWords(region)) s.aka.add(w) }
    s.region ??= region
    if (known && dr && known.role === 'cloud') known.role = 'dr'
    found.push({ site: s, start: h.start, end: h.end + (region && m ? m[0].length : 0) })
    if (vendor && p.category === 'cloud-compute' && !d.devices.some((x) => x.site === s && x.productId === p.id)) d.device({ name: label, productId: p.id, site: s, origin: text, line: line.n })
  }
}

/** Mentions of sites already known, by name or by role, so later sentences can point at them. */
export function siteRefs(d: Draft, text: string): Found[] {
  const out: Found[] = []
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
    let c = between.length + (r.start >= end ? 0 : 4)
    if (/[;.]|, (?:and |but )?(?:the|they|we|there|two|a|an)\b| and (?:a|an|the|two|\d)\b|\bfrom\b|\bto\b/i.test(between)) c += 60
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
      s.spot = found.find((f) => f.site.role === role)?.site ?? d.sites.find((x) => x.role === role && x.roleSaid) ?? unnamed(d, role, s)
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
function unnamed(d: Draft, role: Role, s: Sentence): DSite {
  const x = d.site({ role, origin: s.text, line: s.line.n })
  if (!x.name) { x.name = role === 'production' ? 'Production site' : role === 'dr' ? 'DR site' : `${role.toUpperCase()} site`; x.named = false }
  return x
}
/** "Production - Columbus, OH" as a heading. */
export function headingPlace(d: Draft, h: Heading): DSite | undefined {
  const text = h.text, found = placesIn(d, text, h.line, d.matcher.scan(text))
  if (found[0]) { const km = distanceIn(text); if (km && found[0].site.role !== 'production') found[0].site.distanceKm ??= km; return found[0].site }
  const known = d.findSite(text)
  if (known && text.split(/\s+/).length <= 5) return known
  const role = new RegExp(`^(?:the\\s+)?(?:${ROLE_WORD})(?:\\s+(?:${NOUN}|environment))?\\s*(?:\\([^)]*\\))?$`, 'i').test(text) ? roleOf(text) : undefined
  if (role && role !== 'backup') return d.sites.find((x) => x.role === role && x.roleSaid) ?? unnamed(d, role, { text, line: h.line } as Sentence)
  return undefined
}
