import type { Draft } from '../draft'
import type { DProtection, DSite, Line } from '../types'
import { isCaption, readAsides } from './asides'
import { readConnections } from './connections'
import { readCopies } from './copies'
import { cap, COUNT_WORD, squash, toCount } from '../text'
import { capacityIn, configIn, coresIn, memoryIn } from './figures'
import { CHANGED, pointedAt, pronoun, reviseMachine, soleSystem } from './later'
import { leftovers } from './leftovers'
import { readTargets, readTests } from './goals'
import { readMachines, type Last } from './machines'
import { isMachine, machinesIn } from './mentions'
import { isNoise, isSignOff } from './noise'
import { namesIn } from './names'
import { readPartitions, survey, versionAfter } from './partitions'
import { outline, receivingEnd } from './outline'
import { headingPlace, placesIn, readPlaces } from './places'
import { headOffice } from './towns'
import { leftBehind, SHUT } from './vacated'
import { isGeneral, say, toPieces, type Heading, type Sentence } from './sentences'
import { readRoom, readSoftware, settleHypervisor } from './software'
import { labelStance, stanceOf, type Stance } from './stance'
import { copiesIn } from './techniques'

/**
 * Reads notes in two passes. The first finds what exists: sites, machines, partitions, applications.
 * The second reads what is said about them: copies, links, targets and tests, which often come before the thing they mention.
 */
const TITLE = /^(?:client|customer|company|account|organi[sz]ation|prepared for)\s*(?:name)?\s*(?:[:=-]|is(?=\s+[A-Z]))\s*(.+)$/i
const TITLE_TAIL = /^(.{3,60}?)\s*(?:[-\u2013\u2014:|,]\s*)(?:(?:asset|register|inventory|equipment|hardware|server|discovery|call|meeting|site visit|visit|kick-?off|account|infrastructure|environment|assessment|notes?|summary|overview|it(?=\s+(?:environment|infrastructure|overview|assessment|estate|review|landscape|notes|inventory)\b)|data cent(?:er|re)|current)\s*)+(?:notes?|summary|review|overview|call|meeting|inventory|assessment|environment|visit|list|register|export|extract)?\b.*$/i
const TITLE_LEAD = /^(?:[Dd]iscovery |[Cc]all |[Mm]eeting |[Ss]ite [Vv]isit |[Ii]nfrastructure |[Aa]ccount |[Dd]ata [Cc]ent(?:er|re) )*(?:[Nn]otes?|[Ss]ummary|[Oo]verview|[Rr]eview|[Aa]ssessment|[Ii]nventory|[Aa]sset list|[Vv]isit)\s*(?:\(?\d[\d/.-]*\)?\s*)?(?:for|with|from|at|on|:|-|\u2013|\u2014|,(?=\s+(?!(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec))[A-Z][\w&'.-]*\s+[A-Z&]))\s*(?:the )?([A-Z][\w&'.-]*(?:\s+(?:[A-Z&][\w&'.-]*|of|and|the)){0,6})/

/** "Call w/ Brightwater Municipal Utility". A name of one or two words could be a person's, so it has to sound like an organisation. */
const TITLE_CALL = /^(?:[\w-]+ ){0,2}(?:[Cc]all|[Mm]eeting|[Mm]et|[Ss]poke)\s+(?:with|w\/)\s*(?:the )?([A-Z][\w&'.-]*(?:\s+(?:[A-Z&][\w&'.-]*|of|and|the)){1,6})/
/** "spoke to Dana at Pinecrest Tool & Die this morning" */
const TITLE_AT = /^(?:[\w-]+ ){0,2}(?:[Cc]all|[Mm]eeting|[Mm]et|[Ss]poke|[Tt]alked|[Cc]aught up|[Vv]isit(?:ed)?)\s+(?:with|w\/|to)\s+[A-Z][\w'-]*(?:\s+[A-Z][\w'.-]*)?(?:\s*,[^,]{2,30},)?\s+(?:at|from|of)\s+(?:the )?([A-Z][\w&'.-]*(?:\s+(?:[A-Z&][\w&'.-]*|of|and|the)){1,6})/
const ORGANISATION = /&|\b(?:tool|inc|llc|ltd|plc|gmbh|corp\w*|co|company|group|holdings|bank|union|insurance|mutual|hospital|health\w*|clinic|medical|university|college|schools?|district|city|county|state|council|utility|utilities|energy|water|electric|foods?|farms?|dairy|industries|manufacturing|castings|steel|motors?|logistics|freight|transport|lines|airlines|retail|stores|wholesale|distribut\w+|supply|systems|services|partners|media|pharma\w*|labs?|foundation|authority|agency|department)\b/i

export interface Noted { sentences: Sentence[]; siteAt(line: number): DSite | undefined }

/** Headings are read before anything else, so command output pasted under "DR - Dayton" lands in Dayton. */
export function readHeadings(d: Draft, lines: Line[]): { pieces: ReturnType<typeof toPieces>; siteAt: (line: number) => DSite | undefined } {
  const isProduct = (t: string) => d.matcher.scan(t).some((h) => h.product && isMachine(h.product)) || /\d+\s*(?:x|TB|GB|cores?)\b/i.test(t)
  const pieces = toPieces(lines, isProduct), marks: { line: number; site?: DSite }[] = []
  for (const p of pieces) if ('sentence' in p) for (const name of leftBehind(p.sentence.text)) d.vacated.add(squash(name))
  for (const [i, p] of pieces.entries()) if ('heading' in p) {
    const h = p.heading, next = pieces[i + 1]
    if (next && 'sentence' in next && SHUT.test(next.sentence.text) && !d.matcher.scan(h.text).length) { h.closed = true; marks.push({ line: h.line.n }); d.read(h.line.n, h.line.text, `Closed, so not drawn: ${h.text}`); d.read(next.sentence.line.n, next.sentence.text, `Closed, so not drawn: ${h.text}`); continue }
    if (titleOf(d, h.text)) continue
    if (labelStance(h.text) || topical(d, h)) { if (isGeneral(h.text)) marks.push({ line: h.line.n }); continue }
    const site = headingPlace(d, h)
    if (site) { marks.push({ line: h.line.n, site }); d.read(h.line.n, h.line.text, `Heading: ${site.name}${site.role === 'dr' ? ', the recovery site' : site.role === 'production' && site.roleSaid ? ', the production site' : ''}`, site) } else if (isGeneral(h.text)) marks.push({ line: h.line.n })
  }
  return { pieces, siteAt: (line) => marks.filter((m) => m.line <= line).at(-1)?.site }
}
const isTopic = (t: string) => /^(?:\d+[.)]\s*)?(?:the\s+)?(?:compute|distributed|open systems|servers?|storage|san|network(?:ing)?|lan|wan|backups?|data protection|protection|resilien\w+|recovery|dr|disaster recovery|applications?|apps|workloads?|business|software|systems?|hardware|facilit(?:y|ies)|power|security|current (?:state|environment|infrastructure)|environment|infrastructure|overview|summary|general|notes|power systems|ibm i|aix|x86|vmware|windows|linux|mainframe|ibm z|cloud|virtuali[sz]ation|databases?|operations|asset list|inventory|assets|partitions|lpars|virtual machines|vms|devices|racks|what (?:they|we) (?:have|told us|said|heard|want|need|asked for)(?: today)?|how (?:the )?(?:copies|backups?|recovery|dr|replication|it all) works?|notes (?:from|on|of) [\w ]{3,24}|(?:key |main )?(?:pain points|concerns|issues|challenges|risks|questions|next steps|actions)|today|commercial|people|output|hmc(?: output)?|other)(?:\s*(?:\/|&|and|,|-|\+)\s*(?:\w+\s*){1,3})?(?:\s+(?:output|details?|notes|side|list|environment|estate))?$/i.test(t.trim())

/** "DR - Testing" is a topic. "DR - Dayton" is a place, and what follows is there. */
const topical = (d: Draft, h: Heading) => isTopic(h.text) && !(/^(?:the )?(?:dr|disaster recovery|recovery|backup)(?: site)?\s*[-\u2013\u2014:,(]\s*[A-Z][a-z]/.test(h.text.replace(/^(?:DR|Dr|Disaster Recovery|Recovery|Backup)\b/, (x) => x.toLowerCase())) && headingPlace(d, h))

function titleOf(d: Draft, text: string): boolean {
  const t = text.trim().replace(/\.\s+notes\s*:?$/i, ''), sender = /^from\s*:\s*[^,<@]+,\s*([A-Z][\w&'. -]{2,50})$/i.exec(t)?.[1]
  if (/^(?:from|to|cc|bcc|subject|date|sent|re|fw|fwd)\s*:/i.test(t) && !sender) return false
  const call = d.clientName ? undefined : TITLE_CALL.exec(t)?.[1] ?? TITLE_AT.exec(t)?.[1]
  const said = sender ?? TITLE.exec(t)?.[1] ?? (d.clientName ? undefined : (call && (ORGANISATION.test(call) || call.split(/\s+/).length > 2) ? call : undefined) ?? TITLE_LEAD.exec(t)?.[1] ?? TITLE_TAIL.exec(t)?.[1])
  if (!said) return false
  const name = said.replace(/\s*[-\u2013\u2014|,]\s*(?:\d.*|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w* .*|(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*)$/i, '').replace(/[.,;:]$/, '').trim()
  if (name.split(/\s+/).filter((w) => /^[a-z]/.test(w) && !/^(?:of|and|the|for|de|van|von|la|le|du|y|e)$/.test(w)).length) return false
  if (/^\w+ is /i.test(t) && (d.matcher.scan(name).length || d.findSite(name))) return false
  if (!/^[A-Z\d]/.test(name) || name.length > 60 || d.matcher.scan(name).some((h) => h.product && isMachine(h.product)) || isTopic(name) || /^(?:production|dr|primary|main|second\w*)\b/i.test(name)) return false
  d.clientName ??= name
  d.industry ??= INDUSTRY.find(([re]) => re.test(name))?.[1]
  const many = /\b(two|three|four|five|six|\d)\s+(?:main |own )?(?:sites|data ?cent(?:er|re)s|locations)\b/i.exec(t)?.[1], n = many ? toCount(many) : undefined
  if (n && n > 1) d.siteCount ??= n
  return true
}

export function readNotes(d: Draft, pieces: ReturnType<typeof toPieces>, lines: Line[]) {
  const last: Last = { partitions: [] }, all: Sentence[] = []
  let site: DSite | undefined, base: Stance = 'is', signedOff = false
  const headed = new Set(d.understood.map((u) => u.line))
  const raw = new Map(lines.map((l) => [l.n, l.text]))
  const under = outline(d, lines)
  let first = true
  for (const p of pieces) {
    if ('heading' in p) {
      const h: Heading = p.heading
      if (h.closed) { site = undefined; base = 'was'; first = false; continue }
      if (titleOf(d, h.text) || (d.clientName && h.text.includes(d.clientName))) { d.read(h.line.n, h.line.text, `Client: ${d.clientName}${sitesSaid(d, h.text)}`); first = false; continue }
      const st = labelStance(h.text)
      base = st ?? 'is'
      if (isSignOff(h.text)) signedOff = true
      const at = headed.has(h.line.n) ? headingPlace(d, h) : undefined
      if (at) { site = at; first = false; continue }
      if (isGeneral(h.text) && !st) site = undefined
      if (isCaption(h.text) && !st) { d.read(h.line.n, h.line.text, 'Caption for the listing below it'); first = false; continue }
      if (st || topical(d, h) || isNoise(h.text, signedOff)) { first = false; continue }
      // a short line that looked like a heading but says something, such as "Dual VIOS"
      const s: Sentence = { text: h.text, line: h.line, to: h.line.n, base: 'is', site, said: [], objects: [], devices: [], partitions: [] }
      if (first && !d.clientName && /^[A-Z]/.test(h.text) && h.text.split(/\s+/).length <= 5 && !d.matcher.scan(h.text).length) { d.clientName = h.text; d.read(h.line.n, h.line.text, `Client: ${h.text}`); first = false; continue }
      first = false
      all.push(s)
      continue
    }
    const s = p.sentence
    if (isSignOff(s.text)) signedOff = true
    if (titleOf(d, s.text)) { d.read(s.line.n, s.line.text, `Client: ${d.clientName}${sitesSaid(d, s.text)}`); first = false; continue }
    first = false
    if (isNoise(s.text, signedOff) || (isTopic(s.text) && !/^\s*[-*\u2022]/.test(s.line.text) && !d.matcher.scan(s.text).length)) continue
    if (isCaption(s.text) && !/^\s*[-*\u2022]/.test(s.line.text)) { d.read(s.line.n, s.line.text, 'Caption for the listing below it'); continue }
    s.site = under.get(s.line.n) ?? site
    if (s.base === 'is') s.base = base
    all.push(s)
  }
  for (const s of all) if (/\b(?:lpars?|partitions?|vms?|IBM i|AIX|cores?|\d+\s?[GT]B)\b/i.test(s.text)) for (const g of namesIn(d, s.text, d.matcher.scan(s.text), [])) for (const n of g.names) d.runs.add(squash(n))
  for (const s of all) placesIn(d, s.text, s.line, d.matcher.scan(s.text), s.base)
  receivingEnd(d, all)
  headOffice(d, all)
  for (const s of all) firstPass(d, s, last)
  for (const s of d.waiting) { readPartitions(d, s, survey(d, s.text, d.matcher.scan(s.text), s.base, []), { partitions: [] }) }
  settleHypervisor(d)
  const copy: { copy?: DProtection } = {}
  for (const s of all) secondPass(d, s, copy)
  retire(d)
  // one entry per line, because that is how people check what was missed
  const missed = new Map<number, string[]>(), read = new Map<string, { s: Sentence; as: string[]; objects: Sentence['objects'] }>()
  for (const s of all) {
    if (!s.said.length) { missed.set(s.line.n, [...(missed.get(s.line.n) ?? []), s.text]); continue }
    const key = `${s.line.n}|${s.text}`, unused = leftovers(d, s)
    if (unused.length) { say(s, `Not used: ${unused.map((x) => `"${x}"`).join(', ')}`); missed.set(s.line.n, [...(missed.get(s.line.n) ?? []), ...unused]) }
    read.set(key, { s, as: s.said.filter((x, i) => !s.said.some((y, j) => j !== i && y.length > x.length && y.startsWith(x))), objects: s.objects })
  }
  for (const { s, as, objects } of read.values()) d.read(s.line.n, s.text, as.join('. '), ...objects)
  for (const [n, texts] of missed) d.skip(n, texts.length === 1 && raw.get(n) ? texts[0]! : texts.join(' ... '))
}

/** "MIMIX replicates to Boise", and further on "they switched MIMIX off in November": the last word counts. */
function retire(d: Draft) {
  for (const r of d.remarks) {
    if (r.stance !== 'was' || !/\b(?:turned|switched|shut|cancel+ed|dropped|binned|stopped|killed|removed|lapsed|gone|retired|decommissioned)\b/i.test(r.text)) continue
    const earlier = (x: { line?: number; origin?: string }) => x.origin !== r.text && (x.line ?? 0) <= r.line, gone = d.matcher.best(r.topic)?.product?.id, about = (id?: string) => !!id && /^(?:ha-dr|backup)$/.test(d.catalog.product(id)?.category ?? '') && (d.catalog.nameOf(id) === r.topic || id === gone)
    for (const list of [d.protections, d.software] as { productId?: string; line?: number; origin?: string }[][]) for (let i = list.length - 1; i >= 0; i--) if (about(list[i]!.productId) && earlier(list[i]!)) list.splice(i, 1)
  }
}

const sitesSaid = (d: Draft, t: string) => (d.siteCount && /\b(?:sites|cent(?:er|re)s|locations)\b/i.test(t) ? `, ${d.siteCount} sites` : '')

function firstPass(d: Draft, s: Sentence, last: Last) {
  const hits = d.matcher.scan(s.text), found = readPlaces(d, s, hits, s.base)
  const taken = [...found.map((f) => ({ start: f.start, end: f.end }))], r = survey(d, s.text, hits, s.base, taken)
  // figures after a partition or its operating system belong to it, not to the server named before
  const stops = [...r.groups.map((g) => g.start), ...(r.ownsFigures ? r.os.map((o) => o.start) : [])]
  r.pointed = pointedAt(d, s.text, hits, [...taken, ...r.groups])
  if (!r.groups.length && !r.pointed.length) r.pointed = pronoun(s.text, last.spoke ?? soleSystem(d, last.server, s.text))
  s.pointed = r.pointed
  const mentions = machinesIn(d, s.text, hits, s.base, stops, r.pointed)
  readMachines(d, s, mentions, last)
  r.groups = r.groups.filter((g) => !g.names.every((n) => !d.findPartition(n) && s.devices.some((x) => x.named && squash(x.name) === squash(n)))) // "2x S1022, names PWR1 and PWR2"
  const named = [...new Set([...found].sort((a, b) => a.start - b.start).map((f) => f.site).filter((x) => x.kind !== 'cloud'))]
  last.sites = named.length > 1 ? named : s.devices.length ? undefined : last.sites
  readPartitions(d, s, r, last)
  const talked = r.groups.length || r.pointed.length ? s.partitions : undefined
  if (talked?.length) last.spoke = talked; else if (s.devices.length) last.spoke = undefined
  if (!s.devices.length && !talked) figuresFor(d, s, last)
  if (/\bnpiv\b/i.test(s.text) && stanceOf(s.text, s.text.search(/\bnpiv\b/i), s.text.search(/\bnpiv\b/i) + 4, s.base) === 'is') { d.npivSeen = true; say(s, 'Partitions reach the storage through N_Port ID Virtualization (NPIV)') }
  readSoftware(d, s, hits)
  readAsides(d, s, last)
  readCounts(d, s)
  const trade = /^(?:industry|sector|line of business)\s*[:=-]\s*([^,.;(]{3,40})/i.exec(s.text)
  if (trade) { d.industry = INDUSTRY.find(([re]) => re.test(trade[1]!))?.[1] ?? cap(trade[1]!.trim()); say(s, `Industry: ${d.industry}`) }
  d.industry ??= INDUSTRY.find(([re]) => re.test(s.text))?.[1]
  // support running out belongs to the machine just described
  const aged = /\b(?:out of|off|end of|past|losing)\s+(?:ibm |vendor |its )?(?:maintenance|support|warranty|service|life)\b|\b(?:maintenance|support|warranty|lease)\s+(?:ends?|expires?|runs? out|is up|up in)\b/i.exec(s.text), about = s.devices[0] ?? last.any
  if (aged && about && !s.said.length) { d.configure(about, { notes: cap(s.text.replace(/[.\s]+$/, '')) }); say(s, `Noted against ${about.name}`, about) }
}

/** "It has 8 cores active of 16." and "About 85% full." describe the machine named just before. */
function figuresFor(d: Draft, s: Sentence, last: Last) {
  const t = s.text, cap = capacityIn(t), cores = coresIn(t), x = last.any
  if (s.base !== 'is' || /\b(?:RPO|RTO|users?|budget|quote|replicat|backup|per day|a day|growth|grow)/i.test(t) || !x) return
  if (d.is(x, 'storage-array', 'storage-virtualizer') && (cap.percent !== undefined || cap.usableTB !== undefined || cap.usedTB !== undefined) && cores.installed === undefined && cores.active === undefined) {
    const { percent, bare, ...c } = configIn(t, d.categoryOf(x))
    if (bare && x.config.usableTB !== undefined) return
    reviseMachine(d, x, c, percent, !!bare, CHANGED.test(t))
    d.configure(x, c)
    if (percent !== undefined) { x.usedPercent ??= percent; if (x.config.usableTB && x.config.usedTB === undefined) x.config.usedTB = +((x.config.usableTB * percent) / 100).toFixed(2) }
    say(s, `${x.name}: ${[c.usableTB && `${c.usableTB} TB`, percent !== undefined && `${percent}% full`, c.usedTB && `${c.usedTB} TB used`].filter(Boolean).join(', ')}`, x)
    return
  }
  const server = last.server
  if (server && (cores.installed !== undefined || cores.active !== undefined) && !s.partitions.length) {
    const all = last.group && last.group.length > 1 && last.group.includes(server) && !/\b(?:one|other|first|second)\b/i.test(t) ? last.group : [server]
    const c = { coresInstalled: cores.installed, coresActive: cores.active, memoryGB: memoryIn(t).memoryGB }
    for (const x of all) { reviseMachine(d, x, c, undefined, false, CHANGED.test(t)); d.configure(x, c) }
    say(s, `${all.length > 1 ? 'Each of them' : server.name}: ${[cores.installed && `${cores.installed} cores`, cores.active && `${cores.active} active`, memoryIn(t).memoryGB && `${memoryIn(t).memoryGB} GB of memory`].filter(Boolean).join(', ')}`, ...all)
  }
}

/** "About 110 VMs" is a fact worth keeping, but 110 machines nobody named are not worth drawing. */
function readCounts(d: Draft, s: Sentence) {
  const release = d.matcher.scan(s.text).filter((h) => h.product?.category === 'os' && versionAfter(s.text, h)) // "Ubuntu 22 VMs": a release, not a number of machines
  const m = [...s.text.matchAll(new RegExp(String.raw`(?<![\d.]|\b(?:windows|server|rhel|sles|suse|aix|linux|ibm i|red hat|centos|debian|fedora|solaris|vmware|esxi?|vsphere|power|oracle)\s)\b(\d{1,3}(?:,\d{3})+|\d+|${COUNT_WORD})\s*(?:\+|or so|odd)?\s*(?:\w+\s+){0,2}?(VMs?|virtual machines|virtual servers|LPARs?|partitions|guests)\b`, 'gi'))].find((x) => !release.some((h) => h.start < x.index && /^\s*$/.test(s.text.slice(h.end, x.index)))), n = m ? toCount(m[1]!.replace(/,/g, '')) ?? 0 : 0
  if (!m || s.base !== 'is' || n < 2 || s.partitions.length >= 2 || stanceOf(s.text, m.index, m.index + m[0].length, s.base) !== 'is') return
  const what = /vm|virtual|guest/i.test(m[2]!) ? 'virtual machines' : 'partitions'
  if (/:\s*$/.test(s.text)) { say(s, `${m[1]} ${what}, listed below`); return }
  d.counts.push({ n, what })
  d.notes.push(s.text.trim())
  say(s, `${m[1]} ${what}, not drawn one by one because they are not listed`)
}

const TOPICS: [RegExp, string, string][] = [
  [/\b(?:dr|disaster recovery|second site|recovery (?:site|plan))\b/i, 'dr', 'No recovery site or plan'], [/\b(?:immutab\w+|locked cop(?:y|ies)|worm cop(?:y|ies))\b/i, 'immutable', 'No copy that is protected from being changed or deleted'],
  [/\b(?:off-?\s?site|offline|air[- ]?gap\w*)\b/i, 'offline', 'No copy kept away from the building or the network'], [/\bencrypt\w+\b/i, 'encryption', 'Data is not encrypted'], [/\bmonitoring\b/i, 'monitoring', 'No monitoring'], [/\b(?:the |public )cloud\b/i, 'cloud', 'Nothing runs in the cloud'], [/\bredundan\w+\b/i, 'redundancy', 'No redundancy'],
]
function secondPass(d: Draft, s: Sentence, copy: { copy?: DProtection }) {
  const hits = d.matcher.scan(s.text)
  readTargets(d, s); readTests(d, s, copy); readCopies(d, s, hits, copy); readConnections(d, s); readRoom(d, s)
  for (const [re, topic, words] of TOPICS) {
    const m = re.exec(s.text)
    if (!m || /\bdr\b.*\b(?:test|site is|site has)\b/i.test(s.text)) continue
    const st = stanceOf(s.text, m.index, m.index + m[0].length, s.base)
    if (st !== 'no' && !(st === 'plan' && /^(?:dr|cloud)$/.test(topic))) continue
    if (d.remarks.some((r) => (r.topic === topic || (topic === 'dr' && r.topic === 'unplanned')) && r.line === s.line.n)) continue
    d.remarks.push({ topic, stance: st, text: s.text, line: s.line.n })
    say(s, st === 'no' ? words : topic === 'cloud' ? 'A move to the cloud is only being considered' : 'A recovery site is only being considered')
  }
  const raised = d.remarks.findLast((r) => r.text !== s.text && s.line.n - r.line >= 0 && s.line.n - r.line < 2 && r.stance === 'plan')
  if (!s.said.length && raised && /\b(?:do(?:es)? not|don't|doesn't|have no|has no|no|none|nothing)\b.*\b(?:any|one|it|that|them|those|today|yet|now|place)\b/i.test(s.text) && s.text.split(/\s+/).length < 12) {
    d.remarks.push({ topic: raised.topic, stance: 'no', text: `${raised.text} ${s.text}`, line: s.line.n })
    say(s, `Not in place today: ${raised.topic === 'immutable' ? 'locked copies' : raised.topic}`)
  }
  if (!s.said.length && s.base === 'plan') { d.notes.push(`${s.text}`); say(s, 'Kept as a note: what the client wants, not what they have') }
  if (!s.said.length && copiesIn(d, s.text, hits, s.base).length) say(s, 'Mentions protection without saying what copies to where')
}

const INDUSTRY: [RegExp, string][] = [
  [/\bhospitals?\b|\bpatients?\b|\bclinical\b|\bhealth ?care\b/i, 'Healthcare'], [/\bbank(?:s|ing)?\b(?! holiday)|\bcredit union\b/i, 'Banking'], [/\binsur(?:er|ance company|ance carrier)\b(?! is)/i, 'Insurance'], [/\bdistribut(?:or|ion company|ion cent(?:er|re)s?)\b|\bwholesale\b/i, 'Wholesale distribution'],
  [/\bmanufactur(?:er|ing|es)\b/i, 'Manufacturing'], [/\bretail(?:er)?\b|\bstores\b(?= (?:across|in|open))/i, 'Retail'], [/\buniversity\b|\bschool district\b/i, 'Education'], [/\b(?:city|county|state) (?:government|council)\b|\bpublic sector\b/i, 'Public sector'], [/\bfoods?\b(?! service)/i, 'Food'], [/\blogistics\b|\bfreight\b|\bcarrier\b/i, 'Transport and logistics'],
]
