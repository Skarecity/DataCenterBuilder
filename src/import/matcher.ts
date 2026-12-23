import type { Catalog } from '@/catalog/load'
import type { Product } from '@/catalog/schema'

/**
 * Finds catalog products in text by name, alias and machine type. Everything it knows comes from the catalog;
 * the only word lists here are of ordinary English, to stop "was" becoming WebSphere Application Server.
 */

export interface Hit {
  start: number; end: number; text: string
  product?: Product // exactly one product fits
  products: Product[] // more than one: "SAN24B" is two generations
  plural: boolean // "S1022s"
  name?: string // the match sits inside a longer machine name: PROD-S924
}

// Aliases that are also everyday words match only in the exact letter case the catalog uses.
const EVERYDAY = new Set(`a able access ad air all an and any app are as at available back backup base bay be big blade box bridge by can canonical case cloud cluster code complete concert
console control core cores data database defender director disk do door drive east edge enterprise epic express fabric fan flash floor flow for form frame free fusion gateway general go green
grid ground group has high home horizon host hub in insights instance is it kube lake large ledger light line link local logic main manager managed master max micro mini mirror mobile model net network
new next no node north not object of off on one open operator operators or oracle out pack park point pool power prism private pro protect public quantum rack ranger red rise robot room row safe
sail scale sentinel server service shared signature site small smart south spare splunk stack standard star storage store stream strip supply switch system tape that the tile time to tower tray trust
turbo two ultra unity up us vault verify view virtual was wave web west who will window windows wire with work world x`.split(/\s+/))
// Never enough on their own to name a product family.
const TOO_GENERAL = new Set([...EVERYDAY].filter((w) => !['concert', 'oracle', 'prism', 'unity', 'windows', 'splunk', 'epic', 'fusion'].includes(w)).concat(`active advanced air-cooled amazon application applications
appliance automatic automation bank banking business capacity chain client computer cooling custom customer diesel distribution edition electronic exchanger fiber fibre fire foundation generation generator generic hardware health
infrastructure integrated intelligent interface library linux management memory microsoft modular module nvme panel perimeter platform policy portal processor product range recovery redundant remote replication resource rest
scale-out security serial series servers smart software solution solutions source standby suite support systems team technology third-party three-phase transfer transit type unit upstream utility version virtualization volume wan
wireless ai aircooled anomaly assure backups branch cabling carrier catalog clean compute container converge coolant copy cross customized datacenter deep direct elastic erp failover fanout flat galaxy geographic geographically homegrown jack
mainframe medical metered middleware midrange migrate migration modernization mpls nested overhead patch perforated racks rackmount rackmounted ready rear single spectrum static switched third third-party three uninterruptible vanilla
virtual virtualio vision warehouse wireless ibm sap cisco dell hpe hitachi vantara red-hat broadcom vmware suse brocade netapp lenovo ladder raised cable`.split(/\s+/)))

/** Makers whose name says what the box is, for equipment the catalog does not hold. An empty entry is a maker of many things. */
const MAKERS: Record<string, string> = {
  emc: 'storage-array', nimble: 'storage-array', equallogic: 'storage-array', compellent: 'storage-array', isilon: 'file-object-storage', synology: 'file-object-storage', qnap: 'file-object-storage', nexsan: 'storage-array', infortrend: 'storage-array', tintri: 'storage-array',
  exagrid: 'backup-appliance', storeonce: 'backup-appliance', datto: 'backup-appliance', unitrends: 'backup-appliance', quantum: 'tape-library', overland: 'tape-library', tandberg: 'tape-library', qualstar: 'tape-library', sonicwall: 'firewall', watchguard: 'firewall', sophos: 'firewall', supermicro: 'server', hp: '', compaq: '', fujitsu: '', huawei: '', netgear: 'lan-switch', ubiquiti: 'lan-switch', eaton: 'power', vertiv: 'power', liebert: 'power',
}

interface Token { key: string; start: number; end: number; runStart: boolean; runEnd: boolean }
const isWord = (c: string | undefined) => !!c && /[A-Za-z0-9]/.test(c)

function tokens(text: string): Token[] {
  const out: Token[] = []
  for (const m of text.matchAll(/[A-Za-z]+|\d+/g)) {
    const start = m.index, end = start + m[0].length
    out.push({ key: m[0].toLowerCase(), start, end, runStart: !isWord(text[start - 1]), runEnd: !isWord(text[end]) })
  }
  return out
}
const keyOf = (s: string) => tokens(s).map((t) => t.key).join('')
/** Names are compared without vendor, brackets or symbols: "IBM Power S1022 (9105-22A)" is "Power S1022". */
const plain = (s: string) => s.replace(/\([^)]*\)/g, ' ').replace(/[®™]/g, '').replace(/\s+/g, ' ').trim()

export class Matcher {
  private readonly full = new Map<string, { products: Set<Product>; spellings: Set<string> }>()
  private readonly family = new Map<string, Set<Product>>()
  private readonly types = new Map<string, Product>()
  private readonly vendors = new Map<string, Set<Product>>()
  private readonly shapes = new Map<string, Map<string, number>>() // vendor|shape -> category counts
  private readonly patterns = new Map<string, Map<string, number>>() // the look of a model code, whoever makes it
  private readonly numbered: { letters: string; n: number; category: string }[] = [] // TS4300 is TS and 4300
  private readonly codes = new Map<string, Product>() // the last letters of a licensed program number
  private readonly long = new Set<string>() // names of one long word, which are the ones people misspell
  private readonly misspelled = new Map<string, string | null>()
  private longest = 1

  constructor(readonly catalog: Catalog) {
    const strong = new Map<string, Product>()
    for (const p of catalog.products.values()) {
      const vendor = plain(p.vendor).split(' ')[0]!.toLowerCase()
      const bare = plain(p.name), noVendor = bare.replace(new RegExp(`^(?:${plain(p.vendor).replace(/[^\w ]/g, '.')}|${vendor.replace(/[^\w]/g, '.')})\\s+`, 'i'), '')
      const noVersion = noVendor.replace(/\s+v?\d+(\.\d+)*[a-z]?$/i, '')
      for (const t of p.machineTypes) this.types.set(t.toUpperCase(), p)
      for (const s of [bare, noVendor, ...(noVersion !== noVendor && /[a-z]{3}/i.test(noVersion) && !/\d/.test(noVersion) ? [noVersion] : []), ...p.aliases, ...p.machineTypes]) {
        if (s !== bare && !p.aliases.includes(s) && /^[a-z][a-z /-]*$/.test(s)) continue // "Manhattan warehouse management" without its maker is any warehouse system
        if (s !== bare && !p.aliases.includes(s) && /^[A-Za-z]{1,2}$/.test(s)) continue // "Maxava HA" without its maker is any kind of high availability
        if (/^\d+$/.test(s) || !/[a-z]/i.test(s)) { if (!/-/.test(s)) continue } // a bare number is never a name
        this.add(s, p)
        if (p.aliases.includes(s) || s === bare) strong.set(keyOf(s), p)
      }
      // "SAP ERP Central Component 6.0 (ECC, ...)": the short form in brackets is what people say. "the ICC product" is 5733-ICC
      if (/^(?:application|database|file-object-storage|ha-dr|backup)$/.test(p.category)) for (const b of p.name.matchAll(/\(([^)]*)\)/g)) for (const w of b[1]!.split(/,\s*|\s+(?:or|and)\s+/)) if (/^[A-Z]{3,4}$/.test(w)) this.add(w, p)
      for (const a of p.aliases) { const code = /^57\d\d-([A-Z]{3})$/.exec(a)?.[1]; if (code && p.category !== 'os') this.codes.set(code, p) }
      for (const w of [...p.aliases, noVendor]) if (/^[a-z]{6,}$/i.test(w) && !EVERYDAY.has(w.toLowerCase()) && !TOO_GENERAL.has(w.toLowerCase())) this.long.add(w.toLowerCase())
      const model = /^FlashSystem (\d{4})$/.exec(noVendor)?.[1]
      if (model) this.add(`FS${model}`, p)
      // "Fortinet 600F" is how people say FortiGate 600F
      for (const a of p.aliases) { const n = /^[A-Za-z]+ (\d{3,4}[A-Z]{1,2})$/.exec(a)?.[1]; if (n) this.add(`${vendor} ${n}`, p) }
      if (vendor.length > 1 && vendor !== 'generic' && vendor !== 'several') this.vendors.set(vendor, (this.vendors.get(vendor) ?? new Set()).add(p))
      this.addFamilies(p, noVendor)
      if (IS_BOX.test(p.category)) for (const w of new Set(p.aliases.flatMap((a) => a.split(/\s+/)).filter((x) => /^[A-Z]{1,4}-?\d{3,5}[A-Za-z]{0,3}$/.test(x)))) for (const k of new Set([pattern(w), pattern(w.replace(/[A-Za-z]+$/, ''))])) { const c = this.patterns.get(k) ?? new Map<string, number>(); c.set(p.category, (c.get(p.category) ?? 0) + 1); this.patterns.set(k, c) }
      if (IS_BOX.test(p.category)) for (const a of p.aliases) { const m = /^([A-Z]{2,})(\d{4})$/.exec(a); if (m) this.numbered.push({ letters: m[1]!, n: +m[2]!, category: p.category }) }
      for (const a of [...p.aliases, ...p.machineTypes]) if (/\d/.test(a) && /^[A-Z][\w-]*$/i.test(a)) {
        const k = `${vendor}|${shape(a)}`, c = this.shapes.get(k) ?? new Map<string, number>()
        c.set(p.category, (c.get(p.category) ?? 0) + 1); this.shapes.set(k, c)
      }
    }
    // an alias a product claims outright beats the same words arrived at by trimming another product's name
    for (const [k, p] of strong) { const e = this.full.get(k); if (e && e.products.size > 1 && [...e.products].filter((x) => strongFor(x, k)).length === 1) e.products = new Set([p]) }
  }

  private add(s: string, p: Product) {
    const n = tokens(s).length, key = keyOf(s)
    if (!key || /^vms?$/.test(key)) return // z/VM is not every VM
    this.longest = Math.max(this.longest, n)
    const e = this.full.get(key) ?? { products: new Set<Product>(), spellings: new Set<string>() }
    e.products.add(p); e.spellings.add(s); this.full.set(key, e)
  }

  /** "SAN24B", "FlashSystem", "JD Edwards": the opening words of several product names. */
  private addFamilies(p: Product, noVendor: string) {
    const maker = new Set(plain(p.vendor).toLowerCase().split(' ')), called = new Set([p.name, ...p.aliases].flatMap((x) => x.toLowerCase().split(/[^a-z0-9]+/)))
    for (const s of new Set([noVendor, plain(p.family), ...p.aliases])) {
      const words = s.split(/[\s,-]+/)
      if (!called.has(words[0]!.toLowerCase().replace(/[^a-z0-9].*$/, ''))) continue // "Credit union core systems" says what it is for, not what it is called
      for (let n = 1; n <= Math.min(words.length, 3); n++) {
        const head = words.slice(0, n)
        const last = head[n - 1]!.toLowerCase()
        if (head.every((w) => TOO_GENERAL.has(w.toLowerCase())) || (n > 1 && TOO_GENERAL.has(last)) || (head.join('').length < 4 && !/^[A-Z]{3}$/.test(head.join('')))) continue
        if (/^\d+$/.test(head[0]!)) continue
        if ((IS_BOX.test(p.category) && head.every((w) => maker.has(w.toLowerCase()))) || (/^[A-Z]+$/i.test(head[n - 1]!) && s.includes(`${head[n - 1]!}-${words[n]}`) && /^\d/.test(words[n]!))) continue // "Palo Alto" is who made it, and "Palo Alto PA" is no more than that. Which one it is comes after. "Oracle" does mean the database
        const k = keyOf(head.join(' '))
        this.family.set(k, (this.family.get(k) ?? new Set()).add(p))
      }
    }
  }

  /** A machine type and model such as 9009-42A. */
  byType(mtm: string | undefined): Product | undefined { return mtm ? this.types.get(mtm.trim().toUpperCase()) : undefined }

  /** The best product for one cell or label. Longest match wins; `want` limits the categories considered. */
  best(text: string, want?: (p: Product) => boolean): Hit | undefined {
    const hits = this.scan(text).filter((h) => (!want || h.products.some(want)) && !(h.product && this.isBladeOf(h.product, h.text)))
    return hits.sort((a, b) => Number(!!b.product) - Number(!!a.product) || (b.end - b.start) - (a.end - a.start))[0]
  }

  scan(text: string): Hit[] {
    const toks = tokens(text), out: Hit[] = []
    const shouting = text.length > 12 && text === text.toUpperCase()
    for (let i = 0; i < toks.length; i++) {
      if (!toks[i]!.runStart) continue
      let { found, last } = this.from(i, toks, text, shouting)
      if (!found) ({ found, last } = this.spoken(i, toks, text, out.at(-1)))
      // "IBM z16 A02": the library may list "IBM z16" and "z16 A02", and the longer of the two is what they own
      const maker = found && toks[i]!.runEnd ? this.vendors.get(toks[i]!.key) : undefined, further = maker && toks[i + 1]?.runStart ? this.from(i + 1, toks, text, shouting) : undefined
      if (found && further?.found && further.found.end > found.end && further.found.products.some((p) => maker!.has(p))) { found = hit(text, found.start, further.found.end, further.found.products, further.found.plural); last = further.last }
      if (found && this.anotherOf(found, text)) { i = last; continue }
      if (found) { const h = this.settle(found, text); if (h.products.length) out.push(h); i = last }
    }
    return joinParts(out, text)
  }

  /** "V7k" is a V7000, and "server 2019" is Windows, unless it is somebody else's server. */
  private spoken(i: number, toks: Token[], text: string, before: Hit | undefined): { found?: Hit; last: number } {
    const at = toks[i]!.start, rest = text.slice(at), k = /^([A-Za-z]{1,4})(\d)k\b/.exec(rest), year = k ? null : /^server (20(?:08|12|16|19|22|25)(?: ?r2)?)\b(?!\s+(?:budget|refresh|project|plan|audit|renewal|migration))/i.exec(rest)
    const e = k ? this.full.get(`${k[1]!.toLowerCase()}${k[2]}000`) : year && !(before && /^\s*$/.test(text.slice(before.end, at))) && !/\b(?:the|sql|exchange|sharepoint|project|web|app\w*|file|print|team|foundation|our|their|dynamics|biztalk|lync|dns|mail)\s+$/i.test(text.slice(0, at)) ? this.full.get(keyOf(`Windows Server ${year[1]}`)) ?? this.full.get('windowsserver') : undefined
    if (!e || e.products.size !== 1) return { last: i }
    const end = at + (k ?? year)![0].length
    return { found: hit(text, at, end, [...e.products], false), last: toks.findLastIndex((t) => t.start < end) }
  }

  /** The longest name that starts at one word. */
  private from(i: number, toks: Token[], text: string, shouting: boolean): { found?: Hit; last: number } {
    let found: Hit | undefined, last = i
    let key = ''
    for (let j = i; j < toks.length && j - i < this.longest + 1; j++) {
      const t = toks[j]!
      if (j > i && t.key === 'model' && t.runStart && t.runEnd && /^\s*\(?$/.test(text.slice(toks[j - 1]!.end, t.start)) && toks[j + 1]) continue // "z15 (Model T02)"
      if (j > i && !/^[\s\-_/.®™]{0,3}$/.test(text.slice(toks[j - 1]!.end, t.start))) break
      key += t.key
      const next = toks[j + 1], tailS = !t.runEnd && next?.key === 's' && next.runEnd && next.start === t.end
      if (!t.runEnd && !tailS) continue
      const end = (tailS ? next!.end : t.end) + Number(text[t.end] === ')' && /\(model /i.test(text.slice(toks[i]!.start, t.end))), raw = text.slice(toks[i]!.start, t.end)
      let e = this.full.get(key), pluralWord = tailS
      if (!e && t.runEnd && key.endsWith('s') && key.length > 4) { e = this.full.get(key.slice(0, -1)); pluralWord = !!e }
      if (e && this.allowed(e.spellings, raw, text, toks[i]!.start, shouting)) {
        found = hit(text, toks[i]!.start, end, [...e.products], pluralWord); last = tailS ? j + 1 : j
        continue
      }
      const slip = !e && !found && j === i && t.runEnd ? this.spelledRight(key) : undefined
      if (slip) { found = hit(text, t.start, t.end, [...this.full.get(slip)!.products], false); last = j; continue }
      const code = !e && !found && j === i && t.runEnd && /^[A-Z]{3}$/.test(raw) && /^\s+(?:product|software|licen[cs]ed program|lpp)\b/i.test(text.slice(t.end)) ? this.codes.get(raw) : undefined
      if (code) { found = hit(text, t.start, t.end, [code], false); last = j; continue }
      const f = this.family.get(key) ?? (t.runEnd && key.endsWith('s') ? this.family.get(key.slice(0, -1)) : undefined)
      if (f && !found?.product && /[A-Z0-9]/.test(raw) && (/\d/.test(raw) || !EVERYDAY.has(raw.toLowerCase()) || /^[A-Z]/.test(raw)) && (raw.length > 3 || /\d/.test(raw))) {
        found = hit(text, toks[i]!.start, end, [...f], tailS || !this.family.has(key)); last = tailS ? j + 1 : j
      }
    }
    return { found, last }
  }

  /** "rubrick", "commvalt", "storwise" would each be one slip away from a name. Only long words, and only slips that leave the first letter alone. */
  private spelledRight(word: string): string | undefined {
    if (word.length < 6 || !/^[a-z]+$/.test(word) || this.family.has(word) || this.vendors.has(word) || REAL_WORDS.has(word)) return undefined
    const had = this.misspelled.get(word)
    if (had !== undefined) return had ?? undefined
    const near = [...this.long].filter((w) => w[0] === word[0] && Math.abs(w.length - word.length) < 2 && oneSlip(word, w) && this.full.get(w)?.products.size === 1)
    this.misspelled.set(word, near.length === 1 ? near[0]! : null)
    return near.length === 1 ? near[0] : undefined
  }

  /** "Veritas" made NetBackup, and "Veritas Cluster Server" is something else: a former maker's name says nothing once another name follows it. */
  private anotherOf(h: Hit, text: string): boolean {
    const word = h.text.toLowerCase(), rest = text.slice(h.end)
    if (/citrix$/.test(word) && /^\s+(?:adc|netscaler|sd-?wan|gateway|sharefile)\b/i.test(rest)) return true // Citrix makes load balancers as well
    if (/proxmox(?: ve)?$/.test(word) && /^\s+(?:backup|mail)\b/i.test(rest)) return true
    return !!h.product && /^[a-z]+$/.test(word) && !this.full.has(keyOf(word)) && !plain(h.product.name).toLowerCase().split(/\W+/).includes(word) && /^\s+[A-Z][A-Za-z]/.test(text.slice(h.end))
  }

  /** "S1022s" is a model of its own and also the plural of S1022. Only the words around it can tell. */
  private settle(h: Hit, text: string): Hit {
    // "DL380 Gen10" is not the Gen11 machine the library holds
    const gen = /^\s*(Gen|G|V|M)\s?(\d{1,2})\b/i.exec(text.slice(h.end)), other = gen && !/\b(?:Gen|G|V|M)\s?\d+$/i.test(h.text) ? h.products.filter((x) => { const own = new RegExp(`\\b${gen[1]}\\w*?\\s?(\\d{1,2})\\b`, 'i').exec(plain(x.name)); return !own || own[1] === gen[2] }) : h.products
    const spelled = /^\s*(?:Gen|G|V|M)\s?\d{1,2}[A-Z]{0,2}\b(?:\s+plus\b)?/i.exec(text.slice(h.end))?.[0], exact = spelled && !h.product && !/\b(?:Gen|G|V|M)\s?\d+$/i.test(h.text) ? [h.text, h.text.replace(/^\S+\s+/, '')].map((x) => [...(this.full.get(keyOf(x + spelled))?.products ?? [])]).find((x) => x.length === 1 && h.products.includes(x[0]!)) : undefined
    if (exact) return { ...h, end: h.end + spelled!.length, text: text.slice(h.start, h.end + spelled!.length), product: exact[0], products: exact } // "HPE DL380 G10" is not the Gen10 Plus
    if (other.length < h.products.length) h = { ...h, products: other, product: other.length === 1 ? other[0] : undefined }
    if (!h.products.length) return h
    const p = h.product
    if (p && /\ds$/.test(h.text)) {
      const shorter = this.full.get(keyOf(h.text.slice(0, -1)))
      const one = shorter?.products.size === 1 ? [...shorter.products][0] : undefined
      const before = text.slice(Math.max(0, h.start - 24), h.start)
      if (one && one !== p && !/\b(an?|one|single|the|1 ?x?)\s+(\S+\s+)?$/i.test(before)) return withName({ ...h, product: one, products: [one, p], plural: true }, text)
    }
    const rest = !p && h.products.length > 1 ? [...(this.full.get(keyOf(h.text.replace(/^\S+\s+/, '')))?.products ?? [])] : []
    if (rest.length === 1 && h.products.includes(rest[0]!)) return withName({ ...h, product: rest[0], products: rest }, text) // "IBM Power S924" means what "Power S924" means
    if (!p && h.products.length > 1) { // "JD Edwards 9.2": the version tells them apart
      const v = /^\s*(?:v|version |release )?([A-Z]?\d+(?:\.\d+)+)\b/i.exec(text.slice(h.end))?.[1]
      const fits = v ? h.products.filter((x) => [x.name, ...x.aliases, ...x.versions.map((y) => y.version)].some((s) => new RegExp(`(^|[^\\d.])${v.replace(/\./g, '\\.')}([^\\d]|$)`, 'i').test(s))) : []
      if (fits.length === 1) return withName({ ...h, product: fits[0], products: fits }, text)
    }
    return withName(h, text)
  }

  private allowed(spellings: Set<string>, raw: string, text: string, at: number, shouting: boolean): boolean {
    const exact = spellings.has(raw)
    const lower = raw.toLowerCase()
    if (/^[a-z ]+$/.test(raw) && /\d\s*[- ]$/.test(text.slice(Math.max(0, at - 3), at)) && raw.includes(' ')) return false // "8 core processor"
    // "AD server" is Active Directory, "the ad server" shows advertisements
    if (raw.split(/[\s/-]+/).some((w) => /^[A-Z]?[a-z]+$/.test(w) && w.length <= 3 && EVERYDAY.has(w.toLowerCase()) && [...spellings].every((s) => s.split(/[\s/-]+/).includes(w.toUpperCase())))) return false
    const single = /^[a-z]+$/i.test(raw)
    if (raw === 'windows' && /^\s+(?:server\b|20\d\d\b|vms?\b|virtual|guests?\b|lpars?\b)/i.test(text.slice(at + 7))) return true
    if (single && EVERYDAY.has(lower)) return exact && !shouting && !(opensSentence(text, at) && /^[A-Z][a-z]/.test(raw) && !/^(Windows|Oracle|Epic|Splunk)$/.test(raw))
    if (raw === 'ECC' && (/\b(?:[GT]B|DDR\d?)\s*$/.test(text.slice(0, at)) || /^\s+(?:memory|ram|dimms?|ddr)/i.test(text.slice(at + 3)))) return false // error correction in memory, not SAP
    if (single && raw.length <= 3) return exact || (raw === lower && [...spellings].some((s) => s.toLowerCase() === lower && s === s.toUpperCase()) && !EVERYDAY.has(lower))
    return true
  }

  /** "R7515" looks like the servers the library holds, "PA-850" like its firewalls. Nothing is said when the pattern fits several kinds. */
  kindOfModel(code: string): string | undefined {
    // "TS3200" sits between the TS4300 and the TS7770, and the TS4300 is nearer
    const [, letters, digits] = /^([A-Za-z]{2,})(\d{4})/.exec(code) ?? [], near = letters ? this.numbered.filter((x) => x.letters === letters.toUpperCase()).sort((a, b) => Math.abs(a.n - +digits!) - Math.abs(b.n - +digits!)) : []
    if (near[0] && new Set(near.map((x) => x.category)).size > 1) return near[0].category
    const seen = this.patterns.get(pattern(code)) ?? this.patterns.get(pattern(code.replace(/[A-Za-z]+$/, ''))), all = [...(seen ?? [])].sort((a, b) => b[1] - a[1]), sum = all.reduce((n, [, k]) => n + k, 0)
    return all[0] && all[0][1] / sum >= 0.75 ? all[0][0] : near[0]?.category
  }
  /** The library lists blades under the chassis they slide into. Eight blades are not eight chassis. */
  isBladeOf(p: Product, words: string): boolean {
    const own = /\b[a-z]*(\d{3,5})\b/i.exec(plain(p.name))?.[1]
    return /\b(?:chassis|enclosure|frame)\b/i.test(p.name) && p.category === 'server' && !/\b(?:chassis|enclosure|frame|series)\b/i.test(words) && /\d{3}/.test(words) && !(own && words.includes(own)) && !p.machineTypes.some((t) => words.toUpperCase().includes(t))
  }

  /** What kind of thing an unrecognised label probably is, judged by the catalog products it resembles. */
  guessCategory(label: string): string | undefined {
    const words = label.split(/[\s,]+/).filter(Boolean)
    const votes = new Map<string, number>()
    const vote = (c: string, n: number) => votes.set(c, (votes.get(c) ?? 0) + n)
    for (const w of words) if (w.length > 3 || /^[A-Z]{3}$/.test(w)) for (const p of this.family.get(keyOf(w)) ?? []) vote(p.category, 1)
    const vendor = words.map((w) => w.toLowerCase()).find((w) => this.vendors.has(w))
    if (!votes.size && vendor) for (const w of words) for (const [c, n] of this.shapes.get(`${vendor}|${shape(w)}`) ?? []) vote(c, n)
    return [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? words.map((w) => MAKERS[w.toLowerCase()]).find(Boolean) ?? words.map((w) => (/\d{3}/.test(w) ? this.kindOfModel(w) : undefined)).find(Boolean)
  }
  /** The one thing a maker is known for, when it is known for one thing. */
  makes(word: string): string | undefined { return MAKERS[word.toLowerCase()] || undefined }
  isVendor(word: string): boolean { return this.vendors.has(word.toLowerCase()) || word.toLowerCase() in MAKERS }
}

/** "Pure Storage FlashArray//X70" is one machine said in three words the library knows separately. */
function joinParts(hits: Hit[], text: string): Hit[] {
  const out: Hit[] = []
  for (const h of hits) {
    const a = out.at(-1), both = a && !a.name && !h.name && /^[\s/-]*(?:storage|emc)?\s*$/i.test(text.slice(a.end, h.start)) ? a.products.filter((p) => h.products.includes(p)) : []
    // "Cisco UCS C220": the maker's line, then the model. The model is what they own
    if (a && a.product && h.product && !a.name && a.product.vendor === h.product.vendor && !/\d/.test(a.text) && /\d/.test(h.text) && /^ $/.test(text.slice(a.end, h.start)) && IS_BOX.test(a.product.category) && IS_BOX.test(h.product.category)) { out[out.length - 1] = { ...h, start: a.start, text: text.slice(a.start, h.end) }; continue }
    if (a && both.length && (!a.product || !h.product)) out[out.length - 1] = hit(text, a.start, h.end, both, h.plural); else out.push(h)
  }
  return out
}
const IS_BOX = /^(?:server|mainframe|storage-|file-object|san-|lan-|tape-library|virtual-tape|backup-appliance|router|firewall)/
const strongFor = (p: Product, key: string) => p.aliases.some((a) => keyOf(a) === key) || keyOf(plain(p.name)) === key
/** Short prefixes say little, so the number of digits counts; "PA-" and "SR" speak for themselves. */
/** Ordinary words that happen to be one letter away from a product. */
const REAL_WORDS = new Set('instant instants citric spunk veritable coherent cohesive comprised mirrored'.split(' '))
/** One letter dropped, added, doubled or swapped with its neighbor, or k, c and ck mixed up. A plural is not a slip. */
function oneSlip(a: string, b: string): boolean {
  if (a === `${b}s` || b === `${a}s`) return false
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  const x = a.slice(i), y = b.slice(i)
  return a.length === b.length ? (x.slice(2) === y.slice(2) && x[0] === y[1] && x[1] === y[0]) || (x.slice(1) === y.slice(1) && /^(?:ck|kc|sz|zs|iy|yi|ei|ie|ae|ea)$/.test(`${x[0]}${y[0]}`)) : a.length > b.length ? x.slice(1) === y : x === y.slice(1)
}
const pattern = (s: string) => s.replace(/\d+/, (n) => (/^[A-Z]{2,}/.test(s) ? '#' : '#'.repeat(n.length)))
const shape = (s: string) => s.toUpperCase().replace(/\d/g, '#')
const opensSentence = (text: string, at: number) => /(^|[.!?:]\s+|^\s*[-*]\s*)$/.test(text.slice(0, at))
const hit = (text: string, start: number, end: number, products: Product[], plural: boolean): Hit => ({ start, end, text: text.slice(start, end), products, product: products.length === 1 ? products[0] : undefined, plural })

/** Widens a match to the machine name around it: "PROD-S924" is a machine called that, not just an S924. */
function withName(h: Hit, text: string): Hit {
  let s = h.start, e = h.end
  while (s > 0 && /[\w-]/.test(text[s - 1]!)) s--
  while (e < text.length && /[\w-]/.test(text[e]!)) e++
  if (s === h.start && e === h.end) return h
  const whole = text.slice(s, e).replace(/^-+|-+$/g, ''), rest = whole.replace(h.text, '')
  // "Catalyst 9300-48P" is the 48-port version, not a switch somebody called that
  if (s === h.start && h.product && /^(?:lan|san)-/.test(h.product.category) && /^-\d{2}[A-Z]{1,4}(?:-[A-Z0-9]{1,4})*$/.test(rest)) return { ...h, end: e, text: text.slice(s, e) }
  const looksNamed = /[A-Za-z0-9]/.test(rest) && (rest === rest.toUpperCase() || whole === whole.toLowerCase()) && !/^-?(based|attached|class|like|style|era|only|side|level|\d+)$/i.test(rest)
  return looksNamed ? { ...h, start: s, end: e, name: whole } : h
}

const made = new WeakMap<Catalog, Matcher>()
export function matcherFor(catalog: Catalog): Matcher {
  const known = made.get(catalog) ?? new Matcher(catalog)
  made.set(catalog, known)
  return known
}
