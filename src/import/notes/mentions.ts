import type { Product } from '@/catalog/schema'
import type { Draft } from '../draft'
import type { Hit } from '../matcher'
import { cap, COUNT_WORD, toCount } from '../text'
import type { DeviceConfig } from '../types'
import { configIn } from './figures'
import { stanceOf, type Stance } from './stance'

/** Machines as the words name them: how many, which model, and the figures that belong to each. */


const HARDWARE = new Set(['server', 'mainframe', 'storage-array', 'storage-virtualizer', 'tape-library', 'virtual-tape', 'backup-appliance', 'san-switch', 'san-director', 'san-extension', 'lan-switch', 'router', 'firewall', 'load-balancer', 'wan-optical', 'expansion', 'management-console'])
export const isMachine = (p: Product) => HARDWARE.has(p.category) || (p.category === 'file-object-storage' && !!p.physical?.rackUnits)

/** Equipment named by what it is. The words become the label; no model is ever filled in. */
const NOUNS: [RegExp, string, string][] = [
  [/\b(?:hmc|hardware management console)s?\b/gi, 'management-console', 'HMC'],
  [/\b(?:(?:san|fc|fib(?:er|re) channel|brocade|mds|storage)\s+(?:switch(?:es)?|directors?))\b/gi, 'san-switch', 'SAN switch'],
  [/\b(?:(?:core|network|lan|ethernet|access|distribution|top[- ]of[- ]rack|tor|cisco|nexus|catalyst|arista|juniper|meraki|10\s?gb?e?|25\s?gb?e?|spine|leaf)\s+switch(?:es)?)\b/gi, 'lan-switch', 'Network switch'],
  [/\bswitch(?:es)?\b/gi, 'switch', 'Switch'],
  [/\bfirewalls?\b/gi, 'firewall', 'Firewall'], [/\b(?:(?:citrix\s+)?netscalers?|citrix\s+adcs?)\b(?:\s+(?:adc|mpx|vpx|sdx))?(?:\s+load[- ]?balancers?)?/gi, 'load-balancer', 'Citrix NetScaler'], [/\bload[- ]?balancers?\b/gi, 'load-balancer', 'Load balancer'], [/\b(?:wan |mpls |edge |internet )?routers?\b/gi, 'router', 'Router'],
  [/\b(?:virtual tape librar(?:y|ies)|virtual tape systems?|vtls?)\b/gi, 'virtual-tape', 'Virtual tape library'],
  [/\b(?:tape (?:librar(?:y|ies)|autoloaders?|loaders?|silos?)|autoloaders?|standalone tape drives?|(?:external |internal )?tape drives?)\b/gi, 'tape-library', 'Tape library'],
  [/\b(?:backup|dedup(?:lication)?) appliances?\b/gi, 'backup-appliance', 'Backup appliance'],
  [/\b(?:(?:storage|disk|flash|all[- ]flash|san|hybrid)\s+)?arrays?\b|\b(?:san|shared|external) storage\b|\b(?:nas|filers?)\b(?! drives)/gi, 'storage-array', 'Storage array'],
  [/\bmainframes?\b/gi, 'mainframe', 'Mainframe'],
  [/\b(?:ibm\s+)?power\s?(?:[5-9]|1[01])\b(?:\+)?(?:[\s-]+(?:servers?|box(?:es)?|systems?|frames?|machines?|hosts?|iseries))?/gi, 'server', 'Power server'],
  [/\b(?:ibm\s+)?power\s+(?:servers?|systems?|box(?:es)?|frames?)\b|\b(?:i\s?series|as\/?400|p\s?series|system [ip])(?:\s+(?:servers?|box(?:es)?|machines?))?\b/gi, 'server', 'Power server'],
  [/\b(?:esxi?|vmware|vsphere|hyper-v|x86|intel|blade|kvm|nutanix|hci)\s+(?:hosts?|servers?|nodes?|blades?|box(?:es)?|cluster)\b|\bhosts\b(?=[^.]*\b(?:vmware|esxi?|hyper-v)\b)/gi, 'server', 'x86 server'],
  [/\b(?:servers?|box(?:es)?|machines?|systems?|frames?|hosts?)\b/gi, 'any-server', 'Server'],
  [/\bstorage\b(?!\s+(?:team|admin|network|defender|protect|insights|scale|virtualize|copy|replication|mirror|side|level|pool|class))/gi, 'any-storage', 'Storage'],
  [/\btapes?\b(?!\s+(?:backups?|saves?|out|copy|copies|rotation))/gi, 'any-tape', 'Tape'],
]
const ADJ = String.raw`(?:(?!${COUNT_WORD}\b|and\b|with\b|on\b|to\b|of\b|in\b|for\b|is\b|has\b)[A-Za-z][\w.'/-]*(?<!\w\w\.)\s+|\d{1,2}(?:\.\d+)?\s?U\s+|\d+(?:Gb|G)\s+|\d+-core\s+){0,4}`
const LEAD = new RegExp(String.raw`(?:^|[\s(:/+-]|(?<!\d),)((?:an?\s+)?(?:pair|couple)(?:\s+of)?|half a dozen|(?:a\s+)?dozen|\d{1,3}\s?x(?=\s|[A-Z])|\d{1,3}(?!\s*(?:Gb|G\b|TB|GB|%|km|U\b|ms|core))|(?:${COUNT_WORD}|another|a second|the second|second|a third|third|the other|other|an?|the|their|our|its|that|this|each|every|no)\b)\s*(?:x\s+)?(?:of\s+)?(?:the\s+|their\s+|our\s+)?(${ADJ})$`, 'i')
/** "a six-node VxRail cluster", "R740 cluster (8 nodes)" */
const NODES = new RegExp(String.raw`(?<![\w.])(\d{1,2}|${COUNT_WORD})[\s-]+nodes?\b(?!\s+(?:licen|oracle|rac))((?:(?!\b(?:and|with|plus|for|to)\b)[^.;,:]){0,40})$`, 'i'), NODES_AFTER = new RegExp(String.raw`^(?:\s+(?:cluster|hosts?|servers?))?\s*[,(]?\s*(?:with\s+)?(\d{1,2}|${COUNT_WORD})[\s-]+nodes?\b`, 'i')
const TAIL = /^\s*(?:hosts?|servers?|switches|nodes|arrays|box(?:es)?)?\s*(?:x\s?(\d{1,2})\b|\((?:x\s?)?(\d{1,2})(?:x| of them| units?)?\)|\((two|three|four|five|six)(?: of them)?\)|[,(]?\s*qty:?\s*(\d{1,2}))/i
/** "2x S1022, names PWR1 and PWR2", "three R750 called esx01, esx02 and esx03": names that look alike, up to the first word that does not. */
const NAMED = /^\s*[,(:-]?\s*(?:(?:they|these|both|which)\s+)?(?:(?:is|are)\s+)?(?:(?:host\s?names?|names?|named|called|known as)\b)\s*(?:is\s|are\s)?\s*:?\s*["']?(?=[A-Za-z][\w.-]*\w)/i
function namesAfter(d: Draft, text: string, from: number): string[] {
  const lead = NAMED.exec(text.slice(from)), out: string[] = []
  let at = lead ? from + lead[0].length : text.length
  for (let m; (m = /^(?:\s*(?:,\s*(?:and\s+)?|and\s+|&\s*|\/\s*|\+\s*))?["']?([A-Za-z][\w.-]*\w)["']?/.exec(text.slice(at))); at += m[0].length) {
    const w = m[1]!, first = out[0]
    if (first && (at + m[0].length === at || (/\d/.test(first) ? !/\d/.test(w) : /_|-/.test(first) ? !/_|-/.test(w) : !/^[A-Z]/.test(w) || /^[A-Z]/.test(first) !== /^[A-Z]/.test(w)) || d.matcher.scan(w).some((h) => h.product))) break
    out.push(w)
  }
  return out
}
/** "PWR1: S1022": the name comes first. It has to look like one, because "DR: S914" and "Site 2: S914" say where it is. */
function labelled(d: Draft, before: string): string | undefined {
  const w = /^\W*([A-Za-z][A-Za-z_-]*\d[\w-]*)\s*(?:[:=]|\s[-\u2013\u2014]\s|\bis\b)\s*(?:an?\s+)?(?:(?:IBM|Dell|HPE?|Lenovo|Cisco)\s+)?(?:Power\s+)?$/i.exec(before)?.[1]
  return w && !/^(?:site|dc|hq|bldg|building|room|rack|row|hall|phase|plant|store|branch|tier|lpar|vm|v|r|item|line|no|option|step|day|week|q|fy)[-_]?\d+$/i.test(w) && !d.findSite(w) && !d.findPartition(w) && !d.matcher.scan(w).length ? w : undefined
}
const PEOPLE = /^\s*(?:admin\w*|teams?|guys?|skills?|expertise|persons?|people|developers?|programmers?|consultants?|specialists?|leads?|architects?|engineers?|contracts?|licen[cs]\w*|reps?|partners?|resellers?|account|estate|environment|shop|background|experience|operators?|knowledge)\b/i

export interface MachineMention { said: string; start: number; end: number; text: string; product?: Product; candidates?: string[]; label?: string; category: string; name?: string; names?: string[]; count: number; counted: boolean; plural: boolean; definite: boolean; vague: boolean; another: boolean; generic: boolean; stance: Stance; config: DeviceConfig & { percent?: number; bare?: boolean } }

/** "two 6-node R740 clusters" are twelve machines. */
function nodesOf(text: string, from: number, r: { category: string; start: number; end: number }): number | undefined {
  if (r.category !== 'server' && r.category !== 'any-server') return undefined
  const front = text.slice(from, r.start), m = NODES.exec(front), n = m ? toCount(m[1]!) : toCount(NODES_AFTER.exec(text.slice(r.end))?.[1] ?? '')
  const groups = m && new RegExp(String.raw`\b(\d|${COUNT_WORD})\s+$`, 'i').exec(front.slice(0, m.index))?.[1]
  return n && n > 1 ? n * (groups ? toCount(groups) ?? 1 : 1) : undefined
}

/** Every machine a sentence mentions, in order, with the words that belong to each. */
export function machinesIn(d: Draft, text: string, hits: Hit[], base: Stance, stops: number[] = [], pointed: { start: number; end: number }[] = []): MachineMention[] {
  type Raw = Pick<MachineMention, 'said' | 'start' | 'end' | 'product' | 'candidates' | 'label' | 'category' | 'name' | 'plural' | 'generic'>
  const raw: Raw[] = []
  // "an old iSeries" is a box, although the same word also names the system it runs
  const box = (h: Hit) => h.products.every((p) => p.category === 'os') && /^(?:i\s?series|as\/?400|p\s?series|system [ip])$/i.test(h.text) && /\b(?:an?|the|our|their|its|that|this|one|two|old|another|\d+)\s+(?:[\w-]+\s+){0,2}$/i.test(text.slice(0, h.start)) && !/^\s+(?:lpars?|partitions?|side|data|libraries|apps?|applications?)\b/i.test(text.slice(h.end))
  const free = (s: number, e: number) => !raw.some((r) => s < r.end && e > r.start) && !hits.some((h) => s < h.end && e > h.start && !box(h) && !(h.product ? isMachine(h.product) : h.products.some(isMachine)))
  for (const h of hits) {
    const kinds = h.products.filter(isMachine)
    if (!kinds.length || kinds.length < h.products.length / 2 || PEOPLE.test(text.slice(h.end)) || (kinds.every((p) => p.category === 'router') && !/\d|router/i.test(h.text))) continue
    if (h.product?.category === 'management-console' && !/\d/.test(h.text)) { // "the HMC" names a job, not a model
      if (!isVirtual(text, h.start, h.end)) raw.push({ said: 'HMC', start: h.start, end: h.end, label: 'HMC', category: 'management-console', plural: h.plural, generic: true })
      continue
    }
    const prior = raw.at(-1), typed = /^\d{4}(?:-\w{3})?$/i.test(h.text)
    if (h.product && prior && prior.product === h.product && typed && /^\s*[(,/-]?\s*(?:type |model |MTM:? ?)*$/i.test(text.slice(prior.end, h.start))) { prior.end = text[h.end] === ')' ? h.end + 1 : h.end; continue }
    if (h.product) { raw.push({ said: h.text, start: h.start, end: h.end, product: h.product, category: h.product.category, name: h.name, plural: h.plural, generic: false }); continue }
    const model = /^[\s-]?((?=[\w.-]*\d)[A-Z]{0,3}[\w.-]*\w)/.exec(text.slice(h.end))?.[1], extra = model && !/^\d+(?:TB|GB|Gb|x)$/i.test(model) ? text.slice(h.end).indexOf(model) + model.length : 0
    const tally = new Map<string, number>(); for (const p of kinds) tally.set(p.category, (tally.get(p.category) ?? 0) + 1)
    raw.push({ said: h.text, start: h.start, end: h.end + extra, candidates: extra || !h.products.every(isMachine) ? undefined : kinds.map((p) => p.id), label: text.slice(h.start, h.end + extra).replace(h.plural && !extra ? /s$/ : /$^/, ''), category: [...tally].sort((a, b) => b[1] - a[1])[0]![0], name: h.name, plural: h.plural, generic: false })
  }
  // "a FlashSystem 5045 in Memphis and another 5045 in Little Rock"
  for (const m of text.matchAll(/\b(?:another|a second|second|the other|other|one more|(?:two|three|four|\d) more)\s+(\d{4})(s)?\b(?!\s*(?:MIPS|TB|GB|users?|VMs?|hours?|m\b|ft|feet))/gi)) {
    const start = m.index + m[0].search(/\d{4}/), end = m.index + m[0].length, of = (p: Product | undefined) => !!p && isMachine(p) && new RegExp(`(?:^|\\D)${m[1]}(?:\\D|$)`).test(`${p.name} ${p.aliases.join(' ')}`), known = raw.find((r) => of(r.product))?.product ?? d.devices.map((x) => d.catalog.product(x.productId)).find(of)
    if (known && free(start, end)) raw.push({ said: m[1]!, start, end, product: known, category: known.category, plural: !!m[2], generic: false })
  }
  // a maker's name and a model number the catalog does not hold: "Dell R740", "HPE 3PAR 8400"
  for (const m of text.matchAll(/\b([A-Z][A-Za-z]+)\s+((?:[A-Z][A-Za-z]+\s+){0,2}(?=[\w-]*\d)[A-Za-z]{0,6}-?\d[\w-]*(?:\s(?:Gen|G|V|M)\s?\d{1,2}\b)?)/g)) {
    const end = m.index + m[0].length
    if (!d.matcher.isVendor(m[1]!) || !free(m.index, end)) continue
    const plain = m[0].replace(/(\d)s$/, '$1'), next = /^\s*(\w+)/.exec(text.slice(end))?.[1] ?? '', noun = NOUNS.find(([re, c]) => !c.startsWith('any') && new RegExp(re.source, 'i').test(`x86 ${next}`))
    const category = d.matcher.guessCategory(plain) ?? (/^(?:hosts?|servers?|blades?|nodes?)$/i.test(next) ? 'server' : /^(?:array|storage|filer)/i.test(next) ? 'storage-array' : /^(?:switch|core$|spine|leaf)/i.test(next) ? 'lan-switch' : noun?.[1] ?? (/^\s*for\s+(?:the\s+|all\s+|our\s+|shared\s+)?storage\b/i.test(text.slice(end)) ? 'storage-array' : hits.some((h) => h.product?.category === 'hypervisor' && h.start >= end && /^[\s,(]*(?:w\/|with|running|runs?|on|hosts?|servers?)?\s*$/i.test(text.slice(end, h.start))) ? 'server' : undefined))
    raw.push({ said: plain, start: m.index, end, label: plain, category: category ?? 'unknown', plural: plain !== m[0], generic: false })
  }
  // "two DL380 Gen8", "a PA-850": the library has the family but not this one
  for (const m of text.matchAll(/(?<![\w/-])((?:[A-Z][A-Za-z]{2,}\s+)?([A-Z]{1,4}-?\d{3,5}[A-Za-z]{0,3}?))(s)?(\s(?:Gen|G|V|M)\s?\d{1,2})?(?![\w-])/g)) {
    const first = m[1]!.split(/\s+/)[0]!, own = /\s/.test(m[1]!) && !/^(?:UCS|ProLiant|PowerEdge|ThinkSystem|Nexus|Catalyst)$/i.test(first) ? m[2]! : m[1]!, start = m.index + m[1]!.length - own.length, end = m.index + m[0].length, category = d.matcher.kindOfModel(m[2]!) ?? (own === m[1] && /\s/.test(own) ? d.matcher.guessCategory(own) : undefined)
    if (!category || !free(start, end) || !new RegExp(String.raw`(?:^\W*|\b(?:\d{1,3}\s?x?|${COUNT_WORD}|an?|the|our|their|its|old|another|pair of)\s+(?:[a-z]+\s+)?)$`, 'i').test(text.slice(0, start))) continue
    raw.push({ said: `${own}${m[4] ?? ''}`, start, end, label: `${own}${m[4] ?? ''}`, category, plural: !!m[3], generic: false })
  }
  // "Commvault to a DD6400": what a backup is written to is a machine, whatever it is
  for (const m of text.matchAll(/\b(?:veeam|commvault|net ?backup|rubrik|networker|(?:spectrum|storage) protect|tsm|back(?:s|ed|ing)?[- ]?ups?)\b[^.;]{0,40}?\b(?:to|on|onto)\s+(an?|our|their|two|the)\s+((?:[A-Z][A-Za-z]+\s+)?(?!LTO|S3\b|RAID|TS\d)[A-Z]{1,5}-?\d{3,5}[A-Z]{0,2})\b/gi)) {
    const start = m.index + m[0].length - m[2]!.length, end = m.index + m[0].length
    if (/^[A-Z]/.test(m[2]!) && free(start, end)) raw.push({ said: m[2]!, start, end, label: m[2]!, category: 'backup-appliance', plural: false, generic: false })
  }
  // "to a StoreOnce", "a synology in the closet": the name alone says what kind of thing it is
  for (const m of text.matchAll(/\b(?:an?|the|our|their|one|two|\d+x?|old|small|new|onto|to|on)\s+([A-Za-z]{4,})(s)?\b(?!\s+(?:nas|san|box|array|appliance|switch|firewall|library|loader|rep|partner|reseller|guy|account|contract|support|\S*\d))/gi)) {
    const kind = d.matcher.makes(m[1]!), end = m.index + m[0].length, start = end - m[1]!.length - (m[2]?.length ?? 0)
    if (kind && !/^(?:emc|quantum|overland|eaton|vertiv|liebert)$/i.test(m[1]!) && free(start, end)) raw.push({ said: cap(m[1]!), start, end, label: cap(m[1]!) === 'Storeonce' ? 'StoreOnce' : cap(m[1]!), category: kind, plural: !!m[2], generic: false })
  }
  // only the maker is known: "a Dell box", "an HPE array"
  for (const m of text.matchAll(/\b([A-Z][A-Za-z]+)\s+(box(?:es)?|appliances?|servers?|arrays?|storage|units?|hosts?|switch(?:es)?|firewalls?|blades?)\b/g)) {
    const end = m.index + m[0].length, noun = m[2]!.toLowerCase()
    if (!d.matcher.isVendor(m[1]!) || /^IBM$/.test(m[1]!) || !free(m.index, end)) continue
    const copies = /\b(?:veeam|backups?|commvault|rubrik|cohesity|net ?backup|repo\w*)\b/i.test(text.slice(Math.max(0, m.index - 40), m.index))
    const category = /array|storage/.test(noun) ? 'storage-array' : /switch/.test(noun) ? 'lan-switch' : /firewall/.test(noun) ? 'firewall' : /appliance/.test(noun) || (copies && /box|unit/.test(noun)) ? 'backup-appliance' : 'server'
    raw.push({ said: m[0], start: m.index, end, label: m[0].replace(/(?<=box|switch)es$|s$/, ''), category, plural: /s$/.test(noun), generic: false })
  }
  for (const [re, category, label] of NOUNS) for (const m of text.matchAll(re)) {
    if (category === 'management-console' && isVirtual(text, m.index, m.index + m[0].length)) continue
    const start = m.index, end = start + m[0].length, beside = raw.find((r) => (/^[\s,-]*(?:\w+[\s-]+)?$/.test(text.slice(r.end, start)) && r.end <= start && start - r.end < 14) || (r.start >= end && /^[\s-]*$/.test(text.slice(end, r.start))))
    if (!free(start, end) || PEOPLE.test(text.slice(end)) || pointed.some((o) => start < o.end && end > o.start)) continue // "the web servers" are partitions already drawn
    // "the web and logic servers" are a job, not every machine on the list
    if (category === 'any-server' && /\b(?:virtual|web|html|logic|batch|enterprise|app(?:lication)?|database|db)\s+$/i.test(text.slice(0, start))) continue
    // "12 cores/server" and "the server room" are not about one more machine
    if (category === 'any-server' && (/\d[^,;.]*?(?:\/|\bper\s+|\beach\s+)$/i.test(text.slice(0, start)) || /^\s+(?:rooms?|closets?|cabinets?|cupboards?|farms?)\b/i.test(text.slice(end)))) continue
    if (/^systems?$/i.test(m[0]) && !/\b(?:the|that|this|old|new|same|production|dr|test|power|\d+|two|both)\s+$/i.test(text.slice(0, start))) continue // "the clinical records system" is an application
    const many = /(?:s|es)$/i.test(m[0]) && !/(?:nas|iseries|pseries|i series)$/i.test(m[0])
    if (beside && (beside.category === category || /^any|^switch$/.test(category) || (/switch|director/.test(beside.category) && /switch/.test(category)) || (beside.category === 'unknown') || (beside.category === 'server' && category === 'server') || (/storage|tape|backup/.test(beside.category) && /storage|tape|backup/.test(category)))) {
      if (beside.category === 'unknown' && !/^any|^switch$/.test(category)) beside.category = category
      if (beside.end <= start) beside.end = end; else beside.start = start
      beside.plural ||= many
      continue
    }
    // "5 ESXi 8 hosts": the 8 is the release, and what is counted are the machines it runs on
    const over = category === 'any-server' ? hits.find((h) => h.product?.category === 'hypervisor' && !/power|\bz\//i.test(h.product.name) && h.end <= start && /^\s*(?:v|version )?(?:\d[\d.]*(?:\s?U\d)?)?\s*$/i.test(text.slice(h.end, start))) : undefined
    if (over && many && new RegExp(String.raw`(?:\b\d{1,2}|\b${COUNT_WORD})\s*x?\s*$`, 'i').test(text.slice(0, over.start))) { raw.push({ said: text.slice(over.start, end), start: over.start, end, label: 'x86 server', category: /^serv/i.test(m[0]) ? 'any-server' : 'server', plural: many, generic: true }); continue }
    raw.push({ said: m[0], start, end, label: category.startsWith('any') || category === 'switch' ? label : tidyLabel(m[0], /tape drive/i.test(m[0]) ? 'Tape drive' : label), category, plural: many, generic: true })
  }
  // "a synology nas": the maker says more than the word after it
  for (const r of raw) if (r.generic && !/server|management/.test(r.category)) {
    const word = /\b([A-Za-z]+)\s+$/.exec(text.slice(0, r.start)), kind = word && d.matcher.makes(word[1]!)
    if (!word || !kind || !free(r.start - word[0].length, r.start)) continue
    r.start -= word[0].length; r.label = `${cap(word[1]!)} ${/^(?:nas|san)$/i.test(r.said) ? r.said.toUpperCase() : r.said.toLowerCase()}`; r.said = r.label; r.category = kind; r.generic = false
  }
  // "a Zorblax 9000 array": nobody knows the maker, so the client's words are all there is
  for (const r of raw) if (r.generic && !/^any-server$|management/.test(r.category)) {
    const m = /(?<![\w-])((?:[A-Z][a-z]+[\w-]*\s+){1,2}(?:(?=[\w-]*\d)[\w-]+\s+)?)$/.exec(text.slice(0, r.start)), words = m?.[1]!.trim()
    if (!m || !words || !free(r.start - m[1]!.length, r.start) || words.split(/\s+/).some((w) => COMMON.test(w) || d.findSite(w) || new RegExp(`^(?:${COUNT_WORD})$`, 'i').test(w)) || (!/\d/.test(words) && r.start - m[1]!.length === 0)) continue
    r.start -= m[1]!.length; r.said = text.slice(r.start, r.end); r.label = r.said.replace(/(?<=switch|box)es$|s$/, ''); r.generic = false
    if (r.category === 'any-storage') r.category = 'storage-array'; else if (r.category === 'any-tape') r.category = 'tape-library'; else if (r.category === 'switch') r.category = 'lan-switch'
  }
  raw.sort((a, b) => a.start - b.start)
  const all = raw.map((r, i): MachineMention => {
    const prev = Math.max(0, ...raw.slice(0, i).map((x) => x.end)), lead = LEAD.exec(text.slice(prev, r.start)), word = lead?.[1]?.toLowerCase().trim() ?? '', tail = TAIL.exec(text.slice(r.end))
    const paired = /^,?\s*(?:one|a)\b[^.]*\b(?:one|another|the other)\b/i.test(text.slice(r.end))
    const nodes = nodesOf(text, prev, r), n = nodes ?? toCount(word.replace(/^the /, '')) ?? (tail ? toCount(tail[1] ?? tail[2] ?? tail[3] ?? tail[4]!) : undefined), counted = n !== undefined && !/^(?:an?|another|second|a second)$/.test(word)
    const twin = n === undefined && /^\s*(?:firewalls?|switch(?:es)?|directors?|servers?|nodes?|hosts?|routers?)?\s*\(?(?:(?:ha|redundant)\s+)?pair\b(?!\s+of)/i.test(text.slice(r.end, r.end + 40)) // "600F firewalls pair"
    const bound = Math.min(raw[i + 1]?.start ?? text.length, ...stops.filter((s) => s > r.end))
    const late = stops.some((s) => s < r.start), own = late ? text.slice(r.end, bound).split(',')[0]! : text.slice(r.end, bound), adj = lead?.[2] ?? '', core = /(\d+)[\s-]*cores?\s+$/i.exec(text.slice(prev, r.start))
    const config = configIn(`${core ? `${core[1]} cores, ` : ''}${own}`, r.category === 'any-server' ? 'server' : r.category === 'any-storage' ? 'storage-array' : r.category === 'any-tape' ? 'tape-library' : r.category)
    config.machineType ??= /\b(\d{4}-(?=\d*[A-Z])[0-9A-Z]{3})\b/.exec(text.slice(r.start, r.end))?.[1]
    if (!config.machineType) delete config.machineType
    const named = r.name ? [] : namesAfter(d, text, r.end), names = n === 1 || (n === undefined && !r.plural) ? named.slice(0, 1) : counted ? named.slice(0, n) : named
    return {
      ...r, text: text.slice(r.start, r.end), names: names.length > 1 ? names : undefined, count: Math.min(64, n ?? (names.length > 1 ? names.length : undefined) ?? (r.plural || paired || twin ? 2 : 1)), counted: counted || twin, definite: /^(?:the|their|our|its|that|this|both|each|every|the other|other|the second)$/.test(word) || /\b(?:the|their|our)\s+(?:\w+\s+){0,3}$/i.test(text.slice(prev, r.start)), vague: /^(?:an?|another|some)$/.test(word),
      another: /^(?:another|a second|a third|second|third)$/.test(word) || /\b(?:second|another|extra|additional|spare)\b/i.test(adj) || (!!r.product && /^an?$/.test(word) && raw.some((x) => x.end <= r.start && x.product === r.product && /\b(?:mirror|replicat|cop(?:y|ie)|hyperswap|sync|pair)\w*\b[^.;]*\b(?:to|with|into|and)\s+an?\s+(?:[\w-]+\s+){0,2}$/i.test(text.slice(x.end, r.start)))), stance: stanceOf(text, r.start, r.end, base), config,
      name: r.name ?? (names.length === 1 && (n ?? 1) === 1 ? names[0] : undefined) ?? (n === undefined || n === 1 ? labelled(d, text.slice(0, r.start)) : undefined),
    }
  })
  // "3x ESXi hosts, HPE DL380 Gen10": the second half says what the first half counted
  return all.filter((m, i) => {
    const next = all[i + 1], host = /host|node|blade|esx|hyper-v/i.test(m.text)
    if (!next || !m.generic || !m.counted || next.generic || (m.category !== next.category && !(m.category === 'any-server' && next.category === 'server'))) return true
    // "12 ESXi hosts (vSphere 8) on Dell R750", but not "12 virtual servers on a Dell R750"
    const gap = hits.filter((h) => h.start >= m.end && h.end <= next.start && h.products.every((p) => p.category === 'hypervisor')).reduceRight((t, h) => t.slice(0, h.start) + t.slice(h.end).replace(/^\s*(?:v|version )?\d[\d.]*(?:\s?U\d)?/i, ''), text.slice(0, next.start)).slice(m.end)
    const left = gap.replace(/[A-Za-z]+/g, (w) => (d.matcher.isVendor(w) || /^(?:both|all|each)$/i.test(w) || (host && /^(?:of|which|that|they|are|is|running|run|on|using|based|mostly|made|these)$/i.test(w)) ? '' : w))
    if (!/^[\s,:=()-]*$/.test(left)) return true
    const list = all.slice(i + 1).filter((x, k, xs) => !x.generic && x.category === next.category && (k === 0 || /^\s*(?:,|and|&|\+|,\s*and)?\s*$/i.test(text.slice(xs[k - 1]!.end, x.start).replace(/\b(?:an?|\d{1,2}|x|[A-Z][a-z]+)\b/g, '')))) // "5 hosts: 3 R750 and 2 R640"
    if (list.length > 1 && list.reduce((n, x) => n + x.count, 0) === m.count) return false
    if (next.counted) return !host // "12 ESXi hosts on 3 R750" does not say what the 12 are, and 3 is the number of machines
    next.count = m.count; next.counted = true
    return false
  })
}
const COMMON = /^(?:The|A|An|Our|Their|Its|This|That|Old|New|One|Two|Production|Prod|Primary|Secondary|Main|Second|Backup|Dr|Test|Dev|Core|Edge|Storage|San|Lan|Network|Fibre|Fiber|Channel|Disk|Tape|Virtual|Physical|External|Internal|Central|Shared|Existing|Current|Big|Small|Both|All|Each|And|With|Flash|Hybrid|Server|Data|Power|Local|Remote|Another|There|Then|Also|Plus|No|Single|Dual|Same|Other|Any|Their|My|Your|Database|Application|Web|Windows|Linux|Entry|Midrange|Enterprise|Total|Every|Spare|Separate|Ageing|Aging|Legacy)$/i
export const isVirtual = (text: string, start: number, end: number) => /\bvirtual(?! i\/o)\b|\bvhmc\b/i.test(text.slice(Math.max(0, start - 24), end + 24))
const tidyLabel = (said: string, label: string) => { const own = /^(?:i\s?series|as\/?400|p\s?series)\b/i.exec(said)?.[0]; if (own) return /^i/i.test(own) ? 'iSeries' : /^p/i.test(own) ? 'pSeries' : 'AS/400'; const t = said.replace(/(?<=switch|director|box)es$|(?<!i|p|e|\bna)s$/i, '').replace(/ies$/, 'y'); return /^[a-z]/.test(t) && !/\d/.test(t) ? label : t }
