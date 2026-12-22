import type { Product } from '@/catalog/schema'
import type { Draft } from '../draft'
import type { Hit } from '../matcher'
import { COUNT_WORD, listing, plural, toCount } from '../text'
import type { DDevice, DPartition, DSite, DeviceConfig } from '../types'
import { configIn } from './figures'
import { siteAt, siteRefs } from './places'
import { say, type Sentence } from './sentences'
import { stanceOf, type Stance } from './stance'

/** Machines in sentences: how many, which model, where, and how they are set up. */

const HARDWARE = new Set(['server', 'mainframe', 'storage-array', 'storage-virtualizer', 'tape-library', 'virtual-tape', 'backup-appliance', 'san-switch', 'san-director', 'san-extension', 'lan-switch', 'router', 'firewall', 'load-balancer', 'wan-optical', 'expansion', 'management-console'])
export const isMachine = (p: Product) => HARDWARE.has(p.category)

/** Equipment named by what it is. The words become the label; no model is ever filled in. */
const NOUNS: [RegExp, string, string][] = [
  [/\b(?:hmc|hardware management console)s?\b/gi, 'management-console', 'HMC'],
  [/\b(?:(?:san|fc|fib(?:er|re) channel|brocade|mds|storage)\s+(?:switch(?:es)?|directors?))\b/gi, 'san-switch', 'SAN switch'],
  [/\b(?:(?:core|network|lan|ethernet|access|distribution|top[- ]of[- ]rack|tor|cisco|nexus|catalyst|arista|juniper|meraki|10\s?gb?e?|25\s?gb?e?|spine|leaf)\s+switch(?:es)?)\b/gi, 'lan-switch', 'Network switch'],
  [/\bswitch(?:es)?\b/gi, 'switch', 'Switch'],
  [/\bfirewalls?\b/gi, 'firewall', 'Firewall'], [/\bload[- ]?balancers?\b/gi, 'load-balancer', 'Load balancer'], [/\b(?:wan |mpls |edge |internet )?routers?\b/gi, 'router', 'Router'],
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
const ADJ = String.raw`(?:(?!${COUNT_WORD}\b|and\b|with\b|on\b|to\b|of\b|in\b|for\b|is\b|has\b)[A-Za-z][\w.'/-]*\s+|\d{1,2}(?:\.\d+)?\s?U\s+|\d+(?:Gb|G)\s+|\d+-core\s+){0,4}`
const LEAD = new RegExp(String.raw`(?:^|[\s(,:/+-])((?:an?\s+)?(?:pair|couple)(?:\s+of)?|\d{1,3}\s?x(?=\s|[A-Z])|\d{1,3}(?!\s*(?:Gb|G\b|TB|GB|%|km|U\b|ms|core))|(?:${COUNT_WORD}|another|a second|the second|second|a third|third|the other|other|an?|the|their|our|its|that|this|each|every|no)\b)\s*(?:x\s+)?(?:of\s+)?(?:the\s+|their\s+|our\s+)?(${ADJ})$`, 'i')
const TAIL = /^\s*(?:hosts?|servers?|switches|nodes|arrays|box(?:es)?)?\s*(?:x\s?(\d{1,2})\b|\((?:x\s?)?(\d{1,2})(?:x| of them| units?)?\)|\((two|three|four|five|six)(?: of them)?\)|,?\s*qty:?\s*(\d{1,2}))/i
const PEOPLE = /^\s*(?:admin\w*|teams?|guys?|skills?|expertise|persons?|people|developers?|programmers?|consultants?|specialists?|leads?|architects?|engineers?|contracts?|licen[cs]\w*|reps?|partners?|resellers?|account|estate|environment|shop|background|experience|operators?|knowledge)\b/i

export interface MachineMention { said: string; start: number; end: number; text: string; product?: Product; candidates?: string[]; label?: string; category: string; name?: string; count: number; counted: boolean; plural: boolean; definite: boolean; vague: boolean; another: boolean; generic: boolean; stance: Stance; config: DeviceConfig & { percent?: number; bare?: boolean } }

/** Every machine a sentence mentions, in order, with the words that belong to each. */
export function machinesIn(d: Draft, text: string, hits: Hit[], base: Stance, stops: number[] = []): MachineMention[] {
  type Raw = Pick<MachineMention, 'said' | 'start' | 'end' | 'product' | 'candidates' | 'label' | 'category' | 'name' | 'plural' | 'generic'>
  const raw: Raw[] = []
  const free = (s: number, e: number) => !raw.some((r) => s < r.end && e > r.start) && !hits.some((h) => s < h.end && e > h.start && !(h.product ? isMachine(h.product) : h.products.some(isMachine)))
  for (const h of hits) {
    const kinds = h.products.filter(isMachine)
    if (!kinds.length || kinds.length < h.products.length / 2 || PEOPLE.test(text.slice(h.end)) || (kinds.every((p) => p.category === 'router') && !/\d|router/i.test(h.text))) continue
    if (h.product?.category === 'management-console' && !/\d/.test(h.text)) { // "the HMC" names a job, not a model
      if (!isVirtual(text, h.start, h.end)) raw.push({ said: 'HMC', start: h.start, end: h.end, label: 'HMC', category: 'management-console', plural: h.plural, generic: true })
      continue
    }
    if (h.product) { raw.push({ said: h.text, start: h.start, end: h.end, product: h.product, category: h.product.category, name: h.name, plural: h.plural, generic: false }); continue }
    const model = /^[\s-]?((?=[\w.-]*\d)[A-Z]{0,3}[\w.-]*\w)/.exec(text.slice(h.end))?.[1], extra = model && !/^\d+(?:TB|GB|Gb|x)$/i.test(model) ? text.slice(h.end).indexOf(model) + model.length : 0
    const tally = new Map<string, number>(); for (const p of kinds) tally.set(p.category, (tally.get(p.category) ?? 0) + 1)
    raw.push({ said: h.text, start: h.start, end: h.end + extra, candidates: extra || !h.products.every(isMachine) ? undefined : kinds.map((p) => p.id), label: text.slice(h.start, h.end + extra).replace(h.plural && !extra ? /s$/ : /$^/, ''), category: [...tally].sort((a, b) => b[1] - a[1])[0]![0], name: h.name, plural: h.plural, generic: false })
  }
  // a maker's name and a model number the catalog does not hold: "Dell R740", "HPE 3PAR 8400"
  for (const m of text.matchAll(/\b([A-Z][A-Za-z]+)\s+((?:[A-Z][A-Za-z]+\s+){0,2}(?=[\w-]*\d)[A-Za-z]{0,6}-?\d[\w-]*(?:\s(?:Gen|G|V|M)\s?\d{1,2}\b)?)/g)) {
    const end = m.index + m[0].length
    if (!d.matcher.isVendor(m[1]!) || !free(m.index, end)) continue
    const plain = m[0].replace(/(\d)s$/, '$1'), next = /^\s*(\w+)/.exec(text.slice(end))?.[1] ?? '', noun = NOUNS.find(([re, c]) => !c.startsWith('any') && new RegExp(re.source, 'i').test(`x86 ${next}`))
    const category = d.matcher.guessCategory(plain) ?? (/^(?:hosts?|servers?|blades?|nodes?)$/i.test(next) ? 'server' : /^(?:array|storage|filer)/i.test(next) ? 'storage-array' : /^switch/i.test(next) ? 'lan-switch' : noun?.[1])
    raw.push({ said: plain, start: m.index, end, label: plain, category: category ?? 'unknown', plural: plain !== m[0], generic: false })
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
    if (!free(start, end) || PEOPLE.test(text.slice(end))) continue
    if (category === 'any-server' && /\bvirtual\s+$/i.test(text.slice(0, start))) continue
    if (/^systems?$/i.test(m[0]) && !/\b(?:the|that|this|old|new|same|production|dr|test|power|\d+|two|both)\s+$/i.test(text.slice(0, start))) continue // "the clinical records system" is an application
    const many = /(?:s|es)$/i.test(m[0]) && !/(?:nas|iseries|pseries|i series)$/i.test(m[0])
    if (beside && (beside.category === category || /^any|^switch$/.test(category) || (/switch|director/.test(beside.category) && /switch/.test(category)) || (beside.category === 'unknown') || (beside.category === 'server' && category === 'server') || (/storage|tape|backup/.test(beside.category) && /storage|tape|backup/.test(category)))) {
      if (beside.category === 'unknown' && !/^any|^switch$/.test(category)) beside.category = category
      if (beside.end <= start) beside.end = end; else beside.start = start
      beside.plural ||= many
      continue
    }
    raw.push({ said: m[0], start, end, label: category.startsWith('any') || category === 'switch' ? label : tidyLabel(m[0], /tape drive/i.test(m[0]) ? 'Tape drive' : label), category, plural: many, generic: true })
  }
  raw.sort((a, b) => a.start - b.start)
  return raw.map((r, i) => {
    const prev = Math.max(0, ...raw.slice(0, i).map((x) => x.end)), lead = LEAD.exec(text.slice(prev, r.start)), word = lead?.[1]?.toLowerCase().trim() ?? '', tail = TAIL.exec(text.slice(r.end))
    const paired = /^,?\s*(?:one|a)\b[^.]*\b(?:one|another|the other)\b/i.test(text.slice(r.end))
    const n = toCount(word.replace(/^the /, '')) ?? (tail ? toCount(tail[1] ?? tail[2] ?? tail[3] ?? tail[4]!) : undefined), counted = n !== undefined && !/^(?:an?|another|second|a second)$/.test(word)
    const bound = Math.min(raw[i + 1]?.start ?? text.length, ...stops.filter((s) => s > r.end))
    const late = stops.some((s) => s < r.start), own = late ? text.slice(r.end, bound).split(',')[0]! : text.slice(r.end, bound), adj = lead?.[2] ?? '', core = /(\d+)[\s-]*cores?\s+$/i.exec(text.slice(prev, r.start))
    const config = configIn(`${core ? `${core[1]} cores, ` : ''}${own}`, r.category === 'any-server' ? 'server' : r.category === 'any-storage' ? 'storage-array' : r.category === 'any-tape' ? 'tape-library' : r.category)
    config.machineType ??= /\b(\d{4}-(?=\d*[A-Z])[0-9A-Z]{3})\b/.exec(text.slice(r.start, r.end))?.[1]
    if (!config.machineType) delete config.machineType
    return {
      ...r, text: text.slice(r.start, r.end), count: Math.min(64, n ?? (r.plural ? 2 : paired ? 2 : 1)), counted, definite: /^(?:the|their|our|its|that|this|both|each|every|the other|other|the second)$/.test(word) || /\b(?:the|their|our)\s+(?:\w+\s+){0,3}$/i.test(text.slice(prev, r.start)), vague: /^(?:an?|another|some)$/.test(word),
      another: /^(?:another|a second|a third|second|third)$/.test(word) || /\b(?:second|another|extra|additional|spare)\b/i.test(adj), stance: stanceOf(text, r.start, r.end, base), config,
    }
  })
}
const isVirtual = (text: string, start: number, end: number) => /\bvirtual(?! i\/o)\b|\bvhmc\b/i.test(text.slice(Math.max(0, start - 24), end + 24))
const tidyLabel = (said: string, label: string) => { const t = said.replace(/(?<=switch|director|box)es$|(?<!i|p|e)s$/i, '').replace(/ies$/, 'y'); return /^[a-z]/.test(t) && !/\d/.test(t) ? label : t }

const near = (d: Draft, cat: string) => (x: DDevice) => {
  const c = d.categoryOf(x) ?? ''
  if (cat === 'any-server') return c === 'server' || c === 'mainframe'
  if (cat === 'any-storage') return c === 'storage-array' || c === 'storage-virtualizer'
  if (cat === 'any-tape') return c === 'tape-library' || c === 'virtual-tape'
  if (cat === 'switch') return /switch|director/.test(c)
  if (cat === 'san-switch') return c === 'san-switch' || c === 'san-director'
  return c === cat
}
const like = (d: Draft, m: MachineMention) => (x: DDevice): boolean => {
  if (m.product) return x.productId === m.product.id || (!x.productId && !!x.candidates?.includes(m.product.id)) || (!x.productId && x.generic === true && d.categoryOf(x) === m.product.category && (d.archOf(x) ?? d.archOfProduct(m.product.id)) === d.archOfProduct(m.product.id))
  if (m.candidates) return x.productId ? m.candidates.includes(x.productId) : x.label === m.label || (x.generic === true && x.category === m.category)
  if (m.generic) {
    if (!near(d, m.category)(x)) return false
    const arch = /power|series|as\/?400/i.test(m.text) ? 'power' : /esx|vmware|vsphere|hyper-v|x86|intel|blade|kvm|nutanix|hci/i.test(m.text) ? 'x86' : undefined
    return !arch || d.archOf(x) === arch
  }
  return x.label === m.label
}
const usedAs = (text: string): string | undefined => (/\b(?:test|qa|uat)\b/i.test(text) ? 'Test' : /\bdev(?:elopment)?\b/i.test(text) ? 'Development' : undefined)

/** What "it", "each" and "that server" point back to. */
export interface Last { server?: DDevice; any?: DDevice; group?: DDevice[]; partitions: DPartition[] }

/** Turns the mentions into machines: the ones already known where they fit, new ones where they do not. */
export function readMachines(d: Draft, s: Sentence, mentions: MachineMention[], last: Last) {
  const refs = siteRefs(d, s.text), made = new Map<MachineMention, DDevice[]>()
  for (const m of mentions) {
    if (m.stance !== 'is') { aside(d, s, m); continue }
    const site = siteAt(refs, s.text, m.start, m.end, s), told = refs.length > 0 || !!s.spot, under = !told && !!s.site && site === s.site
    const got = resolve(d, s, m, site, told || (under && !m.definite), last)
    if (!got.length) continue
    made.set(m, got)
    for (const x of got) {
      const { percent, bare, ...config } = m.config
      if (got.length > 1 && config.serial) delete config.serial
      d.configure(x, config)
      if (config.coresActive !== undefined && x.config.coresInstalled !== undefined && x.config.coresActive! > x.config.coresInstalled) x.config.coresActive = undefined
      if (percent !== undefined) { x.usedPercent ??= percent; if (x.config.usableTB && x.config.usedTB === undefined) x.config.usedTB = +((x.config.usableTB * percent) / 100).toFixed(2) }
      if (bare && config.usableTB && x.config.usableTB === config.usableTB) d.assume(x, 'usableTB', `${config.usableTB} TB usable`, 'the notes give a size without saying raw or usable')
      x.role ??= /\b(?:production|prod)\s+(?:is|runs on|box|server|array)\b/i.test(s.text.slice(0, m.start + 20)) ? 'Production' : usedAs(`${s.text.slice(Math.max(0, m.start - 16), m.start)}`)
    }
    if (m.category === 'tape-library' && last.server && !/librar/i.test(m.text)) for (const x of got) x.beside ??= last.server
    last.any = got[0]; last.group = got
    if (near(d, 'any-server')(got[0]!)) last.server = got[0]
    if (near(d, 'san-switch')(got[0]!) && /\bfor ficon\b|\bficon (?:only|directors?|switch(?:es)?)\b/i.test(s.text)) for (const x of got) x.role ??= 'FICON'
    d.onLine.set(s.line.n, [...(d.onLine.get(s.line.n) ?? []), ...got])
    say(s, describe(d, m, got), ...got)
    s.devices.push(...got.filter((x) => !s.devices.includes(x)))
  }
  return made
}

function resolve(d: Draft, s: Sentence, m: MachineMention, site: DSite | undefined, told: boolean, last: Last): DDevice[] {
  if (m.name) return [d.device({ name: m.name, productId: m.product?.id, label: m.product ? undefined : m.label, category: m.category, site, origin: s.text, line: s.line.n })]
  const all = d.devices.filter(like(d, m)), here = all.filter((x) => x.site === site || !x.site || (!site && x.site === d.home))
  if (m.definite && m.counted && m.count > 1 && here.length < m.count && all.length >= m.count) return all.slice(0, m.count)
  let fits = here.length || told ? here : m.another ? [] : all
  if (m.generic && !fits.length && m.definite) fits = all
  const loose = /^any|^switch$/.test(m.category)
  if (loose) { // "the server", "that box", "storage": only ever a machine already known
    if (m.vague) return []
    if (m.category === 'any-server' && last.server && (!site || last.server.site === site || !told) && !m.plural) return [last.server]
    if (m.category === 'switch' && m.counted && !fits.length) return []
    return m.plural || m.counted ? fits.slice(0, m.counted ? m.count : undefined) : fits.length === 1 ? fits : fits.filter((x) => x === last.any)
  }
  if (m.category === 'unknown' && !m.counted && !m.definite && !/\b(?:has|have|uses?|runs?|on|with)\b/i.test(s.text)) return []
  if (m.another && fits.length) return [...create(d, s, m, site, 1)]
  if (m.product) fits.sort((a, b) => Number(!!b.productId) - Number(!!a.productId))
  if (fits.length >= m.count) {
    const picked = m.generic && m.plural && !m.counted ? fits : pick(d, fits, m, s)
    for (const x of picked) refine(d, x, m, site, s)
    return picked
  }
  if (m.generic && m.definite && !m.counted && !fits.length && /server|storage-array/.test(m.category) && /^(?:the|that|this)\b/i.test(/(\w+)\s+(?:\w+\s+)?$/.exec(s.text.slice(0, m.start))?.[0] ?? '')) return []
  for (const x of fits) refine(d, x, m, site, s)
  return [...fits, ...create(d, s, m, site, m.count - fits.length)]
}
/** When several machines fit one mention, the words around it choose. */
function pick(d: Draft, fits: DDevice[], m: MachineMention, s: Sentence): DDevice[] {
  if (fits.length === m.count) return fits
  const around = s.text.slice(Math.max(0, m.start - 30), m.end + 20).toLowerCase()
  const score = (x: DDevice) => (/\bdr\b|recovery/.test(around) && x.site?.role === 'dr' ? 3 : 0) + (/\bprod/.test(around) && (x.site === d.home || /prod/i.test(`${x.role} ${x.name}`)) ? 2 : 0) + (/\btest\b/.test(around) && /test/i.test(`${x.role} ${x.name}`) ? 3 : 0) + (s.devices.includes(x) ? -1 : 0)
  return [...fits].sort((a, b) => score(b) - score(a)).slice(0, m.count)
}
function refine(d: Draft, x: DDevice, m: MachineMention, site: DSite | undefined, s: Sentence) {
  x.site ??= site; x.origin ??= s.text
  if (m.product && !x.productId) { x.productId = m.product.id; if (!x.named) x.name = d.shortName(m.product.id) ?? x.name; x.label = undefined; x.candidates = undefined; x.generic = false }
}
function create(d: Draft, s: Sentence, m: MachineMention, site: DSite | undefined, n: number): DDevice[] {
  return Array.from({ length: Math.max(0, n) }, () => {
    const x: DDevice = { what: 'device', name: callIt(d, m), named: false, site, productId: m.product?.id, label: m.product ? undefined : m.label ?? m.text, candidates: m.candidates, category: m.product || m.category === 'unknown' ? undefined : m.category, config: {}, assumed: [], origin: s.text, line: s.line.n, generic: m.generic }
    d.devices.push(x)
    if (m.plural && !m.counted) d.assume(x, 'count', `${plural(m.count, x.name)}`, `the notes say "${m.text}" without a number, so two are shown`)
    return x
  })
}
/** The client's own word for it, when that word is a model: "V5030" rather than the family it belongs to. */
function callIt(d: Draft, m: MachineMention): string {
  if (!m.product) return m.label ?? m.text
  const word = m.said.replace(/^(?:IBM|Dell(?: EMC)?|HPE?|Cisco|Lenovo|Pure(?: Storage)?|NetApp|Hitachi|Brocade)\s+/i, '').replace(/\s+(?:hosts?|servers?|box(?:es)?|arrays?|switch(?:es)?|(?:tape )?librar(?:y|ies)|tape|storage|systems?|nodes?)$/i, '').replace(m.plural ? /s$/ : /$^/, '').trim()
  return /\d/.test(word) && word.length < 28 && !/^\d{4}-/.test(word) ? word.replace(/^[a-z](?!\d)/, (c) => c.toUpperCase()) : /^[A-Z][\w -]{2,16}$/.test(word) && !/^(?:Power|Storage|Server)$/.test(word) ? word : d.shortName(m.product.id) ?? m.text
}
function describe(d: Draft, m: MachineMention, got: DDevice[]): string {
  const x = got[0]!, what = m.product?.name ?? (m.generic && got.every((g) => g.productId) ? d.catalog.nameOf(x.productId) : m.label ?? m.text), c = m.config
  const where = [...new Set(got.flatMap((g) => (g.site?.name ? [g.site.name] : [])))], bits = [c.coresInstalled && `${c.coresInstalled} cores`, c.coresActive && `${c.coresActive} active`, c.memoryGB && `${c.memoryGB} GB of memory`, c.usableTB && `${c.usableTB} TB${c.bare ? '' : ' usable'}`, c.percent !== undefined && `${c.percent}% full`, c.drivesInstalled && plural(c.drivesInstalled, 'drive')].filter(Boolean)
  return `${got.length > 1 ? `${got.length} x ` : ''}${what}${where.length ? ` at ${listing(where)}` : ''}${bits.length ? `, ${bits.join(', ')}` : ''}${!x.productId && !m.generic ? (x.candidates?.length ? ' (more than one model fits)' : ' (model not in the library)') : ''}`
}
const WHY: Record<Exclude<Stance, 'is'>, string> = { no: 'Said not to be there, so not drawn', plan: 'Only being considered, so not drawn', was: 'No longer there, so not drawn', maybe: 'In doubt, so not drawn' }
export function aside(d: Draft, s: Sentence, m: { text: string; stance: Stance; product?: Product; label?: string; category?: string }) {
  if (m.stance === 'is' || /^any|^switch$/.test(m.category ?? '')) return
  if (!m.product && d.matcher.isVendor(m.text)) return
  const name = m.product?.name ?? m.label ?? m.text
  d.remarks.push({ topic: name, stance: m.stance, text: s.text, line: s.line.n })
  say(s, `${WHY[m.stance]}: ${name}`)
}
