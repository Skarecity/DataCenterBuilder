import type { Product } from '@/catalog/schema'
import type { Draft } from '../draft'
import type { Hit } from '../matcher'
import { osLevel } from '../formats/format'
import { squash } from '../text'
import type { DDevice, DPartition, DWorkload, Line, Tier } from '../types'
import { stanceOf, type Stance } from './stance'

/** Business applications and databases, and which part of the job each partition does. */

const RUNS = new Set(['application', 'database', 'middleware'])
export const isApp = (p: Product) => RUNS.has(p.category)

/** Kinds of system people name without naming a product. The client's own word becomes the label. */
const PLAIN: [RegExp, string][] = [
  [/\bwarehouse management(?: system)?\b|\bWMS\b/, 'Warehouse management'], [/\bpayroll\b/i, 'Payroll'], [/\bCRM\b/, 'CRM'], [/\b(?:EMR|EHR|electronic (?:health|medical) records?)\b/, 'Electronic health records'],
  [/\bMES\b|\bmanufacturing execution\b/, 'Manufacturing execution'], [/\bpoint of sale\b|\bPOS\b/, 'Point of sale'], [/\be-?commerce\b|\bweb ?(?:store|shop)\b/i, 'Web store'], [/\bbilling\b(?! (?:cycle|address))/i, 'Billing'], [/\bclaims(?: system| processing)?\b/i, 'Claims'],
  [/\bgeneral ledger\b|\bfinance system\b/i, 'Finance system'], [/\bdata warehouse\b/i, 'Data warehouse'], [/\bfile (?:server|shares?|services?)\b/i, 'File services'], [/\bExchange\b(?! rate)|\be-?mail server\b/, 'Email'], [/\bCitrix\b(?!\s+(?:ADC|NetScaler|SD-?WAN|Gateway))/i, 'Citrix'], [/\bSharePoint\b/i, 'SharePoint'],
  [/\bEDI\b/, 'EDI'], [/\border entry\b/i, 'Order entry'], [/\bPACS\b/, 'Medical imaging (PACS)'], [/\b(?:card|payments?) (?:processing|switch|system|authori[sz]ation)\b/i, 'Card and payment processing'], [/\bonline banking\b/i, 'Online banking'], [/\bmobile banking\b/i, 'Mobile banking'],
  [/\bSAP\b/, 'SAP'], [/\bSQL Server\b/i, 'Microsoft SQL Server'], [/\bERP\b/, 'ERP'], [/\bSolution Manager\b/, 'SAP Solution Manager'],
]

/** JDEWEB01, ORADB2, TORS4APP1: names often say which part of the job a partition does. */
export const tierOf = (name: string): Tier => (/web|www|jas|portal/i.test(name) ? 'web' : /db|ora|sql|hana|data/i.test(name) ? 'db' : /app|ent|batch|ascs/i.test(name) ? 'app' : 'all')

export interface AppMention { start: number; end: number; text: string; product?: Product; candidates?: string[]; name: string; version?: string; tier: Tier; stance: Stance; kind: 'app' | 'database' | 'middleware' }

/** A name for the screen: the product without its version or bracketed history. */
export const appName = (p: Product) => p.name.replace(/\([^)]*\)/g, ' ').trim().replace(/\s+v?\d+(?:\.\d+)+[a-z]?\b.*$/i, '').replace(/\s+A\d\.\d$/, '').replace(/ platform$/, '').replace(/ on IBM i$/, '').replace(/^IBM (?=MQ|WebSphere)/, '').replace(/\s+/g, ' ').trim()

/** A shorter name that still says which product it is: "JD Edwards" will do for EnterpriseOne, "Jack Henry" will not do for Symitar, because that is only who makes it. */
export function briefName(d: Draft, a: Pick<AppMention, 'product' | 'name' | 'text'>): string {
  const p = a.product
  if (!p) return a.name
  const words = appName(p).replace(/^SAP /, '').split(' '), own = new Set(a.text.toLowerCase().split(/[\s/]+/)), maker = p.vendor.toLowerCase()
  if (p.aliases.includes(words[0]!) && d.matcher.scan(words[0]!)[0]?.product === p) return words[0]!
  for (let n = 2; n < words.length; n++) {
    const said = words.slice(0, n).join(' ')
    if (maker.startsWith(said.toLowerCase()) || /^\d/.test(words[n]!) || words.slice(n).some((w) => own.has(w.toLowerCase()))) continue
    // the short form has to be a name people use, or the name of the whole line, which the library opens with its main product
    if (d.matcher.scan(said).some((h) => h.end === said.length && (h.products.length > 1 ? h.products[0] === p : h.product === p && p.aliases.some((x) => squash(x) === squash(h.text))))) return said
  }
  return words.join(' ')
}

/** Which tier: "JDE web tier", "Oracle database on ORA1", "app servers". */
export function tierNear(text: string, start: number, end: number): Tier {
  const near = `${text.slice(Math.max(0, start - 14), start)} | ${text.slice(end, end + 30).split(/[,;.()]| on /)[0]}`
  if (/\b(?:web|html|front[- ]?end|portal|presentation|jas)\b/i.test(near)) return 'web'
  if (/\b(?:database|db|data ?base|data tier)\b/i.test(near)) return 'db'
  if (/\b(?:app(?:lication)? (?:tier|servers?|layer|lpars?|partitions?|vms?|nodes?)|logic|batch|enterprise server|central services|ascs|scs|dialog)\b/i.test(near)) return 'app'
  return 'all'
}
/** "the JDE web and logic servers" names two kinds of server at once. */
export function tiersAfter(text: string, end: number): { word: string; tier: Tier }[] {
  const m = /^\s+((?:(?:web|html|logic|app(?:lication)?|batch|enterprise|report(?:ing)?)(?:\s*(?:,|and|&|\/|\+)\s*)?)+)\s*(?:servers?|tiers?|vms?|machines?|layers?)\b/i.exec(text.slice(end))
  return m ? [...m[1]!.matchAll(/web|html|logic|app(?:lication)?|batch|enterprise|report(?:ing)?/gi)].map((w) => ({ word: w[0].toLowerCase(), tier: /web|html/i.test(w[0]) ? 'web' : 'app' })) : []
}

export function appVersion(text: string, h: Hit): string | undefined {
  const at = text.slice(h.start, h.end + 26)
  const tail = at.slice(Math.max(0, h.text.search(/\s[vA-Z]?\d/) < 0 ? h.text.length : h.text.search(/\s[vA-Z]?\d/)))
  const m = /^[\s,(]*(?:enterpriseone |database |release |version |rel\.? |v|r)?\s*(A?\d+(?:\.\d+)*(?:[a-z]\b)?(?: ?R2)?(?:\s*(?:SPS?|EHP|TL|TR|FP)\s?\d+)?)(?!\.?\d|[\w%]|\s*(?:x|TB|GB|MB|cores?|c|LPARs?|partitions?|VMs?|users?|years?|days?|hours?|hrs?|min\w*|servers?|sites?|km|miles?|nodes?|databases|instances?)\b)/i.exec(tail)
  if (m && /^\s*,/.test(tail) && !/^\s*(?:$|[,.;)])/.test(tail.slice(m[0].length))) return undefined // "Oracle, 2 Windows VMs"
  return m?.[1]?.replace(/\s+/g, ' ')
}

export function appsIn(d: Draft, text: string, hits: Hit[] = d.matcher.scan(text), base: Stance = 'is'): AppMention[] {
  const out: AppMention[] = []
  for (const h of hits) {
    const app = h.product ? isApp(h.product) : h.products.every(isApp)
    if (!app || h.name) continue
    const p = h.product ?? h.products.find((x) => d.workloads.some((w) => w.productId === x.id)), cat = (p ?? h.products[0]!).category
    out.push({ start: h.start, end: h.end, text: h.text, product: p, candidates: p ? undefined : h.products.map((x) => x.id), name: p ? appName(p) : h.text, version: p ? appVersion(text, h) : undefined, tier: tierNear(text, h.start, h.end), stance: stanceOf(text, h.start, h.end, base), kind: cat === 'application' ? 'app' : cat as 'database' | 'middleware' })
  }
  for (const [re, name] of PLAIN) {
    const m = re.exec(text)
    if (!m || hits.some((h) => h.start < m.index + m[0].length && h.end > m.index)) continue
    if (name === 'SAP' && out.some((x) => /^sap/.test(x.product?.id ?? ''))) continue
    if (name === 'ERP' && out.some((x) => x.kind === 'app')) continue
    const sap = name === 'SAP' ? d.workloads.filter((w) => /^sap\b/i.test(d.catalog.product(w.productId)?.vendor ?? '')).map((w) => d.catalog.product(w.productId)!) : []
    if (sap.length === 1) { out.push({ start: m.index, end: m.index + 3, text: m[0], product: sap[0], name: appName(sap[0]!), tier: tierNear(text, m.index, m.index + 3), stance: stanceOf(text, m.index, m.index + 3, base), kind: 'app' }); continue }
    out.push({ start: m.index, end: m.index + m[0].length, text: m[0], name, tier: tierNear(text, m.index, m.index + m[0].length), stance: stanceOf(text, m.index, m.index + m[0].length, base), kind: name === 'Microsoft SQL Server' ? 'database' : 'app' })
  }
  // "Oracle" beside a job it does means the database
  for (const h of hits) if (/^oracle$/i.test(h.text) && !h.product && !out.some((x) => x.start === h.start)) {
    const db = h.products.find((p) => p.category === 'database')
    if (db && !/^\s*(?:cloud|linux|ebs|e-business|fusion|erp|apps|applications|licen[cs])/i.test(text.slice(h.end))) out.push({ start: h.start, end: h.end, text: h.text, product: db, name: appName(db), version: appVersion(text, h), tier: 'db', stance: stanceOf(text, h.start, h.end, base), kind: 'database' })
  }
  return out.sort((a, b) => a.start - b.start)
}
/** What a database or web server is there for, in the client's words: "Oracle 19c for the clinical records system". */
export function jobAfter(d: Draft, text: string, end: number): string | undefined {
  const m = /^[\s\w.]{0,14}?\s(?:for|behind|supporting|under)\s+(?:the |our |their |all )?([A-Za-z][A-Za-z &\/-]{2,44}?)(?:\s+(?:systems?|applications?|apps?|platform|databases?))?(?=[.,;(]|$|\s(?:on|with|which|and it|and [A-Z]|is|runs?|are|at|in)\b)/.exec(text.slice(end)), said = m?.[1]?.trim()
  if (!said || said.split(/\s+/).length > 5 || d.matcher.scan(said).length || /^(?:production|prod|test\w*|dev\w*|dr|ha|now|years?|backups?|reporting|everything|it|them|us|both|each|this|that|free|sale|support|maintenance|about|over|more)\b/i.test(said)) return undefined
  return said.replace(/^[a-z]/, (c) => c.toUpperCase())
}

/** Whether the library allows this product on the partition's operating system. Core banking on z/OS is not the IBM i product of that name. */
function fitsOs(d: Draft, product: Product, p: DPartition): boolean {
  const os = p.osId ? d.catalog.nameOf(p.osId) : '', list = product.compat.filter((c) => d.catalog.product(c.with)?.category === 'os')
  if (!os || list.some((c) => c.with === p.osId && c.support !== 'unsupported')) return true
  if (/\bIBM i\b/.test(product.name)) return /\bIBM i\b/.test(os)
  if (/\bz\/(?:OS|VM|VSE)\b/.test(os) && product.compat.some((c) => c.support !== 'unsupported' && d.catalog.product(c.with)?.category === 'mainframe')) return true // it runs on IBM Z, whatever system is listed
  return !(/\bz\/(?:OS|VM|VSE)\b/.test(os) && (list.length > 0 || /\b(?:Windows|UNIX|LUW)\b/.test(product.name)))
}
export function fitted(d: Draft, a: AppMention, parts: DPartition[]): AppMention {
  if (!a.product || parts.every((p) => fitsOs(d, a.product!, p))) return a
  // "Db2" on a z/OS partition is the product called Db2 for z/OS, when the library has one
  const systems = [...new Set(parts.map((p) => (p.osId ? d.catalog.nameOf(p.osId).replace(/^IBM\s+/, '') : '')))], own = systems.length === 1 && systems[0] ? d.matcher.scan(`${a.text} for ${systems[0]}`)[0]?.product : undefined
  if (own && own !== a.product && own.category === a.product.category && parts.every((p) => fitsOs(d, own, p))) return { ...a, product: own, name: appName(own) }
  return { ...a, product: undefined, name: a.kind === 'app' ? a.name : a.text }
}
/** Records one application on the partitions that run it. Databases and middleware count as software until nothing else claims the partition. */
export function placeApp(d: Draft, a: AppMention, parts: DPartition[], line: Line, origin: string): DWorkload | undefined {
  a = fitted(d, a, parts)
  const version = a.version
  for (const p of parts) if (a.product && (version || a.kind !== 'app')) d.install({ productId: a.product.id, version, on: { kind: 'partition', at: p }, origin, line: line.n }); else if (!a.product && a.kind !== 'app') d.install({ label: a.name, version, on: { kind: 'partition', at: p }, origin, line: line.n })
  if (a.kind !== 'app') return undefined
  const w = d.workload(a.name, a.product?.id, a.candidates)
  w.origin ??= origin; w.line ??= line.n
  for (const p of parts) d.join(w, p, a.tier)
  return w
}

/** For a table cell that names applications: attaches each to the row's partition, or to one that stands for the whole server. */
export function appOn(d: Draft, text: string, parts: DPartition[], device: DDevice, line: Line, origin: string, onlyKnown = false): DWorkload[] {
  const said = appsIn(d, text).filter((a) => a.stance === 'is' && (!onlyKnown || a.product))
  if (!said.length && !onlyKnown && /[a-z]{3}/i.test(text) && !/^(?:yes|no|n\/a|none|various|multiple|all)$/i.test(text.trim())) {
    if (d.matcher.scan(text).length) return []
    said.push({ start: 0, end: text.length, text, name: text.trim(), tier: 'all', stance: 'is', kind: 'app' })
  }
  if (!said.length) return []
  const on = parts.length ? parts : [standIn(d, device, line, origin)]
  return said.map((a) => placeApp(d, a.tier === 'all' && on.length === 1 && on[0]!.named ? { ...a, tier: tierOf(on[0]!.name) } : a, on, line, origin)).filter((w): w is DWorkload => !!w)
}

/** A partition nobody named, but which must exist because something runs on the machine. */
export function standIn(d: Draft, device: DDevice, line: Line, origin: string, own?: string): DPartition {
  const had = own ? undefined : d.partitions.find((p) => p.device === device && !p.named && p.kind !== 'vios')
  if (had) return had
  const arch = d.archOf(device), p = d.partition({ said: own ?? `${device.name} partition`, device, kind: d.hypervised.has(device) ? 'vm' : arch === 'x86' ? 'bare-metal' : d.is(device, 'cloud-compute') ? 'cloud-instance' : 'lpar', origin, line: line.n })
  d.assume(p, 'name', p.name, `nobody named the partition on ${device.name}`)
  return p
}
export { osLevel }
