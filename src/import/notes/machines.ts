import type { Product } from '@/catalog/schema'
import type { Draft } from '../draft'
import { listing, plural } from '../text'
import type { DDevice, DPartition, DSite } from '../types'
import { CHANGED, GREW, reviseMachine } from './later'
import type { MachineMention } from './mentions'
import { siteAt, siteRefs } from './places'
import { say, type Sentence } from './sentences'
import { portions, shareOut, spread } from './shares'
import type { Stance } from './stance'

export { isMachine } from './mentions'

/** What becomes of the machines a sentence mentions: the ones already known where they fit, new ones where they do not. */

const near = (d: Draft, cat: string) => (x: DDevice) => {
  const c = d.categoryOf(x) ?? ''
  if (cat === 'any-server') return c === 'server' || c === 'mainframe'
  if (cat === 'any-storage') return c === 'storage-array' || c === 'storage-virtualizer'
  if (cat === 'any-tape') return c === 'tape-library' || c === 'virtual-tape'
  if (cat === 'switch') return /switch|director/.test(c)
  if (cat === 'san-switch') return c === 'san-switch' || c === 'san-director'
  return c === cat
}
/** An iSeries and a p740 are two machines, and so are two machine types. */
const seriesOf = (t: string) => (/\bi\s?series\b|\bas\/?400\b|\bsystem i\b/i.test(t) ? 'i' : /\bp\s?series\b|\bsystem p\b|\bp[57]\d\d\b|\brs\/?6000\b/i.test(t) ? 'p' : undefined)
const clash = (m: MachineMention, x: DDevice) => {
  const type = x.config.machineType, a = seriesOf(m.text), b = seriesOf(`${x.label ?? ''} ${x.name}`)
  return (!!type && !!m.product?.machineTypes.length && !m.product.machineTypes.includes(type)) || (!!type && !!m.config.machineType && type !== m.config.machineType) || (!!a && !!b && a !== b)
}
const like = (d: Draft, m: MachineMention) => (x: DDevice): boolean => {
  if (clash(m, x)) return false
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
export interface Last { server?: DDevice; any?: DDevice; group?: DDevice[]; partitions: DPartition[]; sites?: DSite[]; spoke?: DPartition[]; talked?: string }

/** Turns the mentions into machines: the ones already known where they fit, new ones where they do not. */
export function readMachines(d: Draft, s: Sentence, mentions: MachineMention[], last: Last) {
  const refs = siteRefs(d, s.text), made = new Map<MachineMention, DDevice[]>()
  // "Both are Dell R760" describes the machines just named
  const same = /^\W*(?:both|they|these|those|all(?: of them| \w+)?)\s+(?:\w+\s+)?are\b/i.test(s.text) ? mentions.find((m) => m.product && !m.name && m.stance === 'is') : undefined
  const open = same ? [...(d.onLine.get(s.line.n) ?? []), ...(d.onLine.get(s.line.n - 1) ?? [])].filter((x, i, a) => a.indexOf(x) === i && !x.productId && d.is(x, same.category)) : []
  if (same && open.length) { for (const x of open) { refine(d, x, same, undefined, s); d.configure(x, { machineType: same.config.machineType }) } say(s, `${open.map((x) => x.name).join(', ')}: ${same.product!.name}`, ...open); s.devices.push(...open); return made }
  if (s.base === 'is' && mentions.every((m) => m.generic) && shareOut(s, refs, last)) return made
  for (const m of mentions) {
    if (m.stance !== 'is') { aside(d, s, m); continue }
    const blades = m.product && d.matcher.isBladeOf(m.product, m.text) ? m.count : 0
    if (blades) { m.said = 'blade chassis'; m.config = { notes: `${blades} x ${m.text.replace(/^Cisco |^HPE? |^Dell |s$/g, '')}${/^\s*\([^)]*\)/.exec(s.text.slice(m.end))?.[0] ?? ''} blades` }; m.count = 1; m.plural = false }
    const site = siteAt(d, refs, s.text, m.start, m.end, s), told = refs.length > 0 || !!s.spot, under = !told && !!s.site && site === s.site
    const each = spread(d, s, m, refs, last), share = each?.count ?? m.count, parted = each ? undefined : portions(s, m, refs, mentions)
    const nth = (i: number): MachineMention => (m.names ? { ...m, names: m.names.slice(i * share, (i + 1) * share) } : m)
    const got = parted ? parted.flatMap(([x, n]) => resolve(d, s, { ...m, count: n, counted: true, plural: n > 1 }, x, true, last)) : each ? each.sites.flatMap((x, i) => resolve(d, s, { ...nth(i), count: share, plural: share > 1 }, x, true, last)) : resolve(d, s, m, site, told || (under && !m.definite), last)
    if (!got.length) continue
    made.set(m, got)
    ;(s.spans ??= []).push({ start: m.start, end: m.end, devices: got })
    for (const x of got) {
      const { percent: full, bare, ...config } = m.config
      const fullAt = full === undefined || got.length < 2 ? -1 : s.text.slice(m.end).search(/\d+\s*(?:%|percent)/) + m.end, whose = refs.findLast((r) => r.start >= m.end && r.start < fullAt)?.site, percent = whose && x.site !== whose ? undefined : full // "200TB each, Leeds is 71% full"
      if (percent === undefined && full !== undefined) delete config.usedTB
      if (got.length > 1 && config.serial) delete config.serial
      const kept = reviseMachine(d, x, config, percent, !!bare, CHANGED.test(s.text), GREW.test(s.text))
      if (!kept) delete m.config.usableTB // "10TB" beside an array of known size is not its size
      d.configure(x, config)
      if (config.coresActive !== undefined && x.config.coresInstalled !== undefined && x.config.coresActive! > x.config.coresInstalled) x.config.coresActive = undefined
      if (percent !== undefined) { x.usedPercent ??= percent; if (x.config.usableTB && x.config.usedTB === undefined) x.config.usedTB = +((x.config.usableTB * percent) / 100).toFixed(2) }
      if (bare && config.usableTB && x.config.usableTB === config.usableTB) d.assume(x, 'usableTB', `${config.usableTB} TB usable`, 'the notes give a size without saying raw or usable')
      x.role ??= /\b(?:production|prod)\s+(?:is|runs on|box|server|array)\b/i.test(s.text.slice(0, m.start + 20)) ? 'Production' : usedAs(`${s.text.slice(Math.max(0, m.start - 16), m.start)}`)
    }
    if (m.category === 'tape-library') {
      const lto = m.generic ? /\bLTO[\s-]?(\d+)\s+(?:\w+\s+){0,2}$/i.exec(s.text.slice(0, m.start))?.[1] : undefined
      for (const x of got) { if (lto) d.configure(x, { notes: `LTO-${lto}` }); if (!/librar/i.test(m.text)) x.beside ??= serverAbove(d, s, last, site) }
    }
    if (blades) for (const x of got) { d.assume(x, 'count', `one chassis for ${blades === 1 ? 'the blade' : `the ${blades} blades`}`, 'the text counts the blades, not the chassis they slide into'); d.ask(4, `How many chassis hold the ${m.config.notes!.replace(/^\d+ x /, '')}? With one, its failure takes every blade with it.`) }
    last.any = got[0]; last.group = got
    if (near(d, 'any-server')(got[0]!)) { last.server = got[0]; last.talked = s.text }
    if (near(d, 'san-switch')(got[0]!) && /\bfor ficon\b|\bficon (?:only|directors?|switch(?:es)?)\b/i.test(s.text)) for (const x of got) x.role ??= 'FICON'
    d.onLine.set(s.line.n, [...(d.onLine.get(s.line.n) ?? []), ...got])
    say(s, describe(d, m, got), ...got)
    s.devices.push(...got.filter((x) => !s.devices.includes(x)))
  }
  return made
}

/** The server a drive is listed with: on the same line, or the one described just above it with no other equipment in between. */
function serverAbove(d: Draft, s: Sentence, last: Last, site: DSite | undefined): DDevice | undefined {
  const isServer = (y: DDevice) => d.is(y, 'server', 'mainframe'), here = (d.onLine.get(s.line.n) ?? []).findLast(isServer)
  if (here) return here
  const above = [...d.onLine].filter(([n]) => n < s.line.n && n >= s.line.n - 2).sort((a, b) => b[0] - a[0])[0]?.[1]
  return above?.length === 1 && isServer(above[0]!) && above[0] === last.server && (!site || !above[0]!.site || above[0]!.site === site) ? above[0] : undefined
}

function resolve(d: Draft, s: Sentence, m: MachineMention, site: DSite | undefined, told: boolean, last: Last): DDevice[] {
  if (m.names?.length) { // "2x S1022, names PWR1 and PWR2"
    const taken = new Set<DDevice>(m.another ? d.devices : [])
    for (const name of m.names) for (const x of resolve(d, s, { ...m, names: undefined, name, count: 1 }, site, told, last)) taken.add(x)
    const got = [...taken].filter((x) => m.names!.includes(x.name)), rest = m.counted ? m.count - got.length : 0
    return rest > 0 ? [...got, ...create(d, s, m, site, rest)] : got
  }
  if (m.name) {
    const plain = m.category === 'any-server' ? { category: 'server', label: 'Server' } : m.category === 'any-storage' ? { category: 'storage-array', label: 'Storage array' } : m.category === 'any-tape' ? { category: 'tape-library', label: 'Tape library' } : { category: m.category, label: m.label }
    return [d.device({ name: m.name, productId: m.product?.id, label: m.product ? undefined : plain.label, category: plain.category, site, origin: s.text, line: s.line.n }, m.another ? new Set(d.devices) : undefined)]
  }
  // "veeam to the nas": the Synology named a moment ago
  if (m.definite && /\b(?:nas|filers?)$/i.test(m.said) && d.devices.some((x) => d.is(x, 'file-object-storage'))) m.category = 'file-object-storage'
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
  // "12 ESXi hosts. Dell R750, 512GB each": the model of all of those just counted
  if (m.product && !m.counted && !m.vague && fits.length > 1 && fits.every((x) => x.generic && !x.productId && x.origin === fits[0]!.origin && x.line !== undefined && s.line.n - x.line < 2)) { for (const x of fits) refine(d, x, m, site, s); return fits }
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
  if (m.product && !x.productId) { x.productId = m.product.id; if (!x.named) x.name = callIt(d, m) || x.name; x.label = undefined; x.candidates = undefined; x.generic = false }
}
function create(d: Draft, s: Sentence, m: MachineMention, at: DSite | undefined, n: number): DDevice[] {
  // "Global Mirror between the arrays", when two sites are described: one array at each
  const own = d.sites.filter((x) => x.kind !== 'cloud'), split = n === 2 && m.generic && m.definite && own.length === 2 && /\b(?:between|across)\s+(?:the\s+|both\s+|two\s+)*$/i.test(s.text.slice(0, m.start))
  return Array.from({ length: Math.max(0, n) }, (_, k) => {
    const site = split ? own[k] : at
    const x: DDevice = { what: 'device', name: callIt(d, m), named: false, site, productId: m.product?.id, label: m.product ? undefined : m.label ?? m.text, candidates: m.candidates, category: m.product || m.category === 'unknown' ? undefined : m.category, config: {}, assumed: [], origin: s.text, line: s.line.n, generic: m.generic }
    d.devices.push(x)
    if (m.plural && !m.counted) d.assume(x, 'count', `${plural(m.count, x.name)}`, `the notes say "${m.text}" without a number, so two are shown`)
    return x
  })
}
/** The client's own word for it, when that word is a model: "V5030" rather than the family it belongs to. */
function callIt(d: Draft, m: MachineMention): string {
  if (!m.product) return m.label ?? m.text
  const word = m.said.replace(/\s*\(?\bmodel\s+([\w-]+)\)?/i, ' $1').replace(/^(?:IBM|Dell(?: EMC)?|HPE?|Cisco|Lenovo|Pure(?: Storage)?|NetApp|Hitachi|Brocade)\s+/i, '').replace(/\s+(?:hosts?|servers?|box(?:es)?|arrays?|switch(?:es)?|(?:tape )?librar(?:y|ies)|tape|storage|systems?|nodes?)$/i, '').replace(m.plural ? /s$/ : /$^/, '').trim()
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
