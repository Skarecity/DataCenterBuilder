import type { Draft } from '../draft'
import { csv, makeRow, type Row, type Table } from '../table'
import { cap, delimiter, expandRange, num, splitRow, toCount, toGB, toTB } from '../text'
import type { DDevice, DeviceConfig, DPartition, DSite, Line } from '../types'
import { configIn } from '../notes/figures'
import { appOn } from '../notes/apps'
import { copyOnRow, readCopies } from '../notes/copies'
import { copiesIn } from '../notes/techniques'
import { partitionsOnRow, versionAfter } from '../notes/partitions'
import { stanceOf } from '../notes/stance'
import { osLevel, osProduct, purposeOf, setPurpose, type Format } from './format'

/** Asset lists from spreadsheets. Headings are hints: every company names and orders them differently. */

const COLUMNS: [string, RegExp][] = [
  ['name', /^(?:name|host ?name|device(?: name)?|ci(?: name)?|system(?: name)?|asset(?: name)?|server(?: name)?|equipment|node|lpar(?: name)?|partition(?: name)?|vm(?: name)?|item|host)$/],
  ['host', /^(?:host|runs on|on|on server|host server|physical host|parent|frame|cec|managed system|server|hosted on|physical server)$/],
  ['category', /^(?:category|type|class|asset (?:class|type|category)|device type|ci type|kind|component)$/],
  ['vendor', /^(?:manufacturer|vendor|make|oem|brand|mfr)$/],
  ['model', /^(?:model|product|description|model id|product name|model name|hardware|platform|make ?\/ ?model|make and model|model ?\/ ?product|what(?: (?:is it|it is))?)$/],
  ['mtm', /^(?:machine type|mtm|type-model|type model|type\/model|machine type[ /-]*model|part (?:number|no\.?)|sku|mt-?m)$/],
  ['serial', /^(?:serial(?: ?(?:number|no\.?|#))?|s\/n|sn|service tag)$/],
  ['site', /^(?:location|site|data ?cent(?:er|re)|dc|building|room|city|facility|where(?: (?:is it|it is))?)$/],
  ['rack', /^(?:rack|cabinet|rack id|rack name)$/], ['u', /^(?:u(?: ?position)?|ru|unit|u location|elevation|rack u(?:nit)?|position)$/],
  ['qty', /^(?:qty|quantity|count|units|number|#|no\.?)$/],
  ['os', /^(?:os(?: ?\/ ?firmware)?|operating system|os (?:version|level)|version|code level|firmware|software level|os and level|software)$/],
  ['cores', /^(?:(?:cpu |installed |total )?cores(?: installed)?|cpus?|processors|cores ?\/ ?cpu)$/], ['active', /^(?:active cores|cores active|activated cores|licen[cs]ed cores|cores activated)$/],
  ['memory', /^(?:memory|ram|mem)(?: ?\(?(?<mu>gb|tb|mb)\)?)?$/],
  ['usable', /^(?:usable|capacity|storage|usable capacity|size|disk|raw)(?: ?\(?(?<uu>gb|tb|pb)\)?)?$/], ['used', /^(?:used|used capacity|allocated|consumed|in use|utili[sz]ation|full|% ?(?:used|full))(?: ?\(?(?:gb|tb|pb|%)\)?)?$/],
  ['role', /^(?:role|environment|env|function|purpose|tier|usage|used for)$/], ['app', /^(?:application|applications|app|apps|workload|business service|service|business application)$/],
  ['notes', /^(?:notes?|comments?|remarks?|details?|configuration|config|specs?|description)$/],
  ['status', /^(?:(?:asset |life ?cycle |operational |install )?(?:status|state)|life ?cycle(?: stage)?|disposition)$/],
  ['ignore', /^(?:asset (?:tag|id|number|no)|id|support end|warranty(?: end)?|maintenance(?: expiry| end)?|end of support|contract(?: end)?|purchase(?:d| date)?|install(?:ed)?(?: date)?|ip(?: address)?|mac(?: address)?|owner|contact|cost cent(?:er|re)|po(?: number)?)$/],
]
const clean = (h: string) => h.replace(/^\uFEFF/, '').replace(/[_]/g, ' ').replace(/\*/g, '').trim().toLowerCase()

type Field = { key: string; unit?: string }
/** Which column holds what. "Host" beside "Name" means the machine something runs on. */
function headings(cells: string[]): (Field | null)[] {
  const taken = new Set<string>(), names = cells.map(clean)
  const own = names.some((n) => /^(?:name|lpar|lpar name|partition|partition name|vm|vm name|host ?name|item|ci name|asset name|device|device name)$/.test(n))
  return names.map((h) => {
    for (const [key, re] of COLUMNS) {
      if ((key !== 'ignore' && taken.has(key)) || (key === 'name' && own && /^(?:host|server|system|node)$/.test(h))) continue
      const m = re.exec(h)
      if (m) { taken.add(key); return { key, unit: m.groups?.mu ?? m.groups?.uu ?? (/tb/.test(h) ? 'tb' : /gb/.test(h) ? 'gb' : undefined) } }
    }
    return null
  })
}
const isHeading = (cells: string[]) => { const keys = headings(cells).filter(Boolean).map((f) => f!.key); return keys.length >= 3 && ['name', 'model', 'category', 'mtm'].some((k) => keys.includes(k)) && ['model', 'category', 'serial', 'mtm', 'os', 'site', 'host', 'app', 'role'].filter((k) => keys.includes(k)).length >= 1 && (keys.length >= 5 || keys.length >= cells.filter(Boolean).length / 2) }

function read(lines: Line[], i: number): Table | null {
  const text = lines[i]!.text, by = delimiter(text)
  if (by) return isHeading(splitRow(text, by)) ? csv(lines, i, by, true) : null
  const cols = text.trim().split(/\s{2,}/)
  if (cols.length < 3 || !isHeading(cols)) return null
  const at = cols.reduce<number[]>((a, c) => [...a, text.indexOf(c, (a.at(-1) ?? -1) + 1)], []), rows: Row[] = []
  let j = i + 1
  for (; j < lines.length; j++) { // columns kept apart by spaces
    const t = lines[j]!.text
    if (!t.trim()) break
    if (/^[\s\-=+|]+$/.test(t)) continue
    const parts = t.trim().split(/\s{2,}/)
    if (parts.length < 2) break
    rows.push(makeRow(cols, lines[j]!, parts.length === cols.length ? parts : at.map((s, k) => t.slice(s, at[k + 1]).trim())))
  }
  return { cols, rows, end: j }
}

const KINDS: [RegExp, string][] = [
  [/\b(?:lpar|partition|vm|virtual machine|virtual server|guest|vios)\b/, 'partition'], [/\b(?:application|app|workload|erp|database|business service)\b/, 'application'], [/\b(?:software|licen[cs]e|middleware|operating system)\b/, 'software'], [/\bcloud\b/, 'cloud'],
  [/mainframe/, 'mainframe'], [/\bhmc\b|management|console/, 'management-console'], [/virtual tape|\bvtl\b/, 'virtual-tape'], [/tape/, 'tape-library'], [/backup|dedup/, 'backup-appliance'], [/director/, 'san-director'], [/\bsan\b|fib(?:er|re) channel|fc switch/, 'san-switch'],
  [/firewall/, 'firewall'], [/load.?balanc|\badc\b/, 'load-balancer'], [/router|wan/, 'router'], [/network|switch|lan/, 'lan-switch'], [/dwdm|optical/, 'wan-optical'], [/\bups\b|pdu|power dist|generator/, 'power'], [/cooling|crac/, 'cooling'],
  [/storage|array|san|disk|nas/, 'storage-array'], [/server|host|compute|frame|blade|node/, 'server'],
]
const kindOf = (s: string) => KINDS.find(([re]) => re.test(s.toLowerCase()))?.[1]
const PLACE_ROLE: [RegExp, DSite['role']][] = [[/\bdr\b|disaster|recovery|standby/i, 'dr'], [/\bprod(?:uction)?\b|\bprimary\b/i, 'production']]

export const assetList: Format = {
  id: 'csv-asset-inventory', title: 'Asset list',
  end(lines, i) { const t = read(lines, i); return t && t.rows.length ? t.end : i },
  parse(lines, d, ctx) {
    const t = read(lines, 0)!, fields = headings(t.cols), later: (() => void)[] = []
    kindsNotNames(fields, t.rows)
    const roles = new Map<DSite, Set<string>>()
    for (const r of t.rows) {
      if (r.cells.every((c) => !c || /^[-:=\s]+$/.test(c))) continue
      const get = (key: string) => { const i = fields.findIndex((f) => f?.key === key); return i < 0 ? '' : (r.cells[i] ?? '').trim().replace(/^(?:n\/?a|-|none|tbd|unknown)$/i, '') }
      const unit = (key: string) => fields.find((f) => f?.key === key)?.unit
      const left = away(get('status'), get('notes'))
      if (left) { d.read(r.line.n, r.line.text, left === 'was' ? 'No longer in use, so not drawn' : 'Not there yet, so not drawn'); continue }
      const kind = kindOf(get('category')), place = kind === 'cloud' ? '' : get('site'), site = place ? d.findSite(place) ?? d.site({ name: place, origin: place, line: r.line.n }) : ctx.site
      if (site && place) { const role = PLACE_ROLE.find(([re]) => re.test(place))?.[1]; if (role && !site.roleSaid) { site.role = role; site.roleSaid = true } roles.set(site, (roles.get(site) ?? new Set()).add(get('role').toLowerCase())) }
      const row: Cells = { r, get, unit, site }
      if (kind === 'partition' || (!kind && get('host') && !get('model'))) later.push(() => partitionRow(d, row))
      else if (kind === 'application' || kind === 'software') later.push(() => softwareRow(d, row, kind))
      else if (kind === 'cloud') cloudRow(d, row)
      else { const made = deviceRow(d, row, kind), notes = get('notes'); if (made.length && notes) later.push(() => copiesOnRow(d, notes, r.line, made)) }
    }
    later.forEach((f) => f())
    for (const [s, said] of roles) if (!s.roleSaid) { // the role column says what the site is for
      const all = [...said].filter(Boolean)
      if (all.length && all.every((x) => /\bdr\b|disaster|recover/.test(x))) { s.role = 'dr'; s.roleSaid = true } else if (all.some((x) => /^prod/.test(x))) { s.role = 'production'; s.roleSaid = true }
    }
  },
}

/** A row for something that has been switched off, or that has not arrived, says so in its status or at the start of its remark. */
function away(status: string, notes: string): 'was' | 'plan' | null {
  if (GONE.test(status) || /^(?:absent|missing)$/i.test(status)) return 'was'
  if (/^(?:on order|ordered|planned|proposed|quoted|budgeted|requested|to be (?:bought|purchased|installed))\b/i.test(status)) return 'plan'
  return GONE.test(notes) || /\b(?:waiting (?:on|for)|awaiting) (?:pick ?up|collection|disposal|removal)\b/i.test(notes) ? 'was' : /^(?:on order|planned|proposed|not (?:yet )?(?:delivered|installed|arrived))\b/i.test(notes) ? 'plan' : null
}
const GONE = /^(?:(?:was|has been|been|now|already) )?(?:de-?com(?:m|mission(?:ed)?)?|retired|disposed(?: of)?|scrapped|sold|recycled|removed|returned|written off|end of life, removed|switched off|powered off|out of (?:service|use)|no longer (?:in use|used)|gone)\b(?!\s+(?:from|to|as|soon|next)\b)/i

/** A column headed "Asset" that says only "Server", "Storage", "Server" holds kinds of machine, not their names. */
function kindsNotNames(fields: (Field | null)[], rows: Row[]) {
  const i = fields.findIndex((f) => f?.key === 'name')
  if (i < 0 || fields.some((f) => f?.key === 'category')) return
  const said = rows.map((r) => (r.cells[i] ?? '').trim()).filter(Boolean)
  if (said.length > 1 && new Set(said).size < said.length && said.every((v) => !/[\d_]/.test(v) && !!kindOf(v))) fields[i] = { key: 'category' }
}

interface Cells { r: Row; get(key: string): string; unit(key: string): string | undefined; site?: DSite }

/** "MIMIX target", "Veeam repo", "BRMS" beside a machine: read once every machine in the list is known, so the other end can be found. */
function copiesOnRow(d: Draft, text: string, line: Line, devices: DDevice[]) {
  const hits = d.matcher.scan(text)
  if (!copiesIn(d, text, hits, 'is').some((m) => m.layer !== 'copy' && m.stance === 'is')) return // copies inside one array are read with the row itself
  const before = new Set(d.protections)
  readCopies(d, { text, line, to: line.n, base: 'is', site: devices[0]!.site, said: [], objects: [], devices, partitions: d.partitions.filter((p) => devices.includes(p.device!) && p.kind !== 'vios') }, hits, {})
  const x = devices[0]!
  for (const p of d.protections) {
    if (before.has(p)) continue
    // "MIMIX target" and "Veeam repo" say that this machine receives the copy
    if (/\b(?:target|standby|replica|secondary)\b/i.test(text) && (!p.from || p.from === x) && !p.to && p.kind !== 'backup-tape') {
      const other = d.devices.find((y) => y !== x && y.site !== x.site && y.category === x.category && d.archOf(y) === d.archOf(x))
      if (!other) continue
      const runs = d.partitions.filter((y) => y.device?.site === other.site && y.kind !== 'vios' && d.archOf(y.device!) === d.archOf(x))
      p.from = other; p.to = x; p.toSite = x.site; p.reach = runs.length ? { ...p.reach, partitions: runs, devices: [], said: true } : { ...p.reach, devices: [other], said: true }
    } else if (/\brepo(?:sitory)?\b/i.test(text) && /^backup-/.test(p.kind)) { p.kind = 'backup-disk'; p.to = x; p.assumed = p.assumed.filter((a) => a.field !== 'to'); p.reach = { ...p.reach, devices: p.reach.devices.filter((y) => y !== x) }; p.name = p.name.replace(/ to tape$/i, ' to disk') }
  }
}

function deviceRow(d: Draft, { r, get, unit, site }: Cells, kind?: string): DDevice[] {
  const model = get('model'), vendor = get('vendor'), words = model.toLowerCase().includes(vendor.toLowerCase()) ? model : `${vendor} ${model}`.trim()
  const want = (c: string) => !kind || c === kind || (kind === 'server' && /server|mainframe/.test(c)) || (/storage|san-|lan-|router/.test(kind) && c.split('-')[0] === kind.split('-')[0])
  const found = d.matcher.byType(get('mtm')) ?? d.matcher.best(words, (p) => want(p.category) || !kind)?.product ?? (model ? undefined : d.matcher.best(get('name'), (p) => want(p.category))?.product)
  const said = shortModel(d, model, vendor)
  const many = d.matcher.best(words, (p) => want(p.category)), label = words || get('category') || get('name')
  if (!label && !found) { d.skip(r.line.n, r.line.text); return [] }
  const hit = found && rating(words) && rating(found.name) && rating(words) !== rating(found.name) ? undefined : found, category = found?.category ?? kind ?? d.matcher.guessCategory(label)
  if (!hit && !kind && !category && !get('serial')) { d.skip(r.line.n, r.line.text); return [] }
  const qty = Math.max(1, toCount(get('qty')) ?? 1), names = expandRange(get('name')), n = Math.min(64, Math.max(qty, names.length))
  const notes = get('notes'), inWords = configIn(notes, category), os = get('os')
  const storage = category === 'storage-array' || category === 'storage-virtualizer', server = category === 'server' || category === 'mainframe'
  const usable = storage || !server ? toTB(get('usable'), unit('usable')) : undefined, used = get('used')
  const config: DeviceConfig = {
    machineType: get('mtm') || undefined, coresInstalled: num(get('cores')), coresActive: num(get('active')), memoryGB: get('memory') ? toGB(get('memory'), unit('memory')) : undefined, usableTB: usable,
    usedTB: /%/.test(used) && usable ? +((usable * num(used)!) / 100).toFixed(2) : toTB(used || undefined), ...Object.fromEntries(Object.entries(inWords).filter(([k, v]) => v !== undefined && (k !== 'coresInstalled' || !get('cores')))), notes: notes || undefined,
  }
  const inNotes = os ? undefined : d.matcher.scan(notes).find((h) => h.product?.category === 'hypervisor' && stanceOf(notes, h.start, h.end) === 'is'), hyper = inNotes?.product ?? d.matcher.best(os, (p) => p.category === 'hypervisor')?.product, runs = hyper ? undefined : osProduct(d, os)
  if (os && !runs && !hyper) config.firmware = os
  const made: DDevice[] = [], known = new Set<DDevice>()
  for (let k = 0; k < n; k++) {
    const own = names.length === n ? names[k] : n > 1 && names[0] ? `${names[0]}-${k + 1}` : names[0]
    const x = d.device({ name: own || undefined, said, serial: k === 0 && get('serial') && !/e\+/i.test(get('serial')) ? get('serial') : undefined, productId: hit?.id, label: hit ? undefined : label, candidates: !hit && many && many.products.length > 1 ? many.products.map((p) => p.id) : undefined, category, site, config, role: get('role') || undefined, origin: r.line.text, line: r.line.n }, known)
    known.add(x); made.push(x)
    const u = num(get('u').split(/[-\u2013]/)[0])
    if (get('rack') && site) { x.rack ??= d.rack(get('rack'), site); if (u && Number.isInteger(u) && u > 0) x.u ??= n > 1 && !/-/.test(get('u')) ? undefined : u + k * Math.max(1, Math.round(d.catalog.product(x.productId)?.physical?.rackUnits ?? 1)) }
    if (hyper) d.install({ productId: hyper.id, version: inNotes ? versionAfter(notes, inNotes) : osLevel(os) ?? (/\d+(?:\.\d+)?/.exec(os)?.[0]), on: { kind: 'device', at: x }, origin: r.line.text, line: r.line.n })
    if (runs) hostPartition(d, x, runs, os, get('role'), r.line)
    if (get('app')) appOn(d, get('app'), d.partitions.filter((p) => p.device === x && p.kind !== 'vios'), x, r.line, r.line.text)
  }
  const also: string[] = hyper ? [`running ${hyper.name}`] : []
  if (made.length > 1 && server && !os && !hyper) { // the same system on each of them
    const h = d.matcher.scan(notes).find((y) => y.product?.category === 'os' && stanceOf(notes, y.start, y.end) === 'is')
    if (h?.product) { for (const x of made) hostPartition(d, x, h.product.id, versionAfter(notes, h) ? `${h.text} ${versionAfter(notes, h)}` : h.text, notes, r.line); also.push(`running ${h.product.name}`) }
  }
  if (made.length === 1 && notes) { copyOnRow(d, notes, r.line, made[0]!); if (server && !os) also.push(...partitionsOnRow(d, notes, r.line, made[0]!)) }
  if (site && /ups/i.test(`${label} ${get('category')}`)) site.ups = true
  if (site && /generator/i.test(`${label} ${get('category')}`)) site.generator = true
  if (/e\+/i.test(get('serial'))) d.ask(8, `The serial number of ${made[0]!.name} was turned into a number by the spreadsheet. What is it really?`)
  d.read(r.line.n, r.line.text, `${made.length > 1 ? `${made.length} x ` : ''}${hit?.name ?? label}${site ? ` at ${site.name}` : ''}${made.length === 1 && made[0]!.named ? `, called ${made[0]!.name}` : ''}${also.map((x) => `. ${cap(x)}`).join('')}`, ...made)
  return made
}

/** "Power S1024" in the model column is what the client calls it when the row gives no name. */
function shortModel(d: Draft, model: string, vendor: string): string | undefined {
  const t = model.replace(new RegExp(`^(?:${vendor.replace(/[^\w ]/g, '.') || 'IBM'}|IBM)\\s+`, 'i'), '').replace(/^Power (?=[A-Z]\d)/, '').replace(/\s*\([^)]*\)/g, '').trim()
  return /\d/.test(t) && t.length < 28 && !/^\d{4}-/.test(t) && !d.matcher.byType(t) ? t : undefined
}
/** A 40 kW UPS is not the 100 kW one the library holds. */
const rating = (t: string) => /(\d+(?:\.\d+)?)\s*k(?:VA|W)\b/i.exec(t)?.[1]

/** A server row that names an operating system: the server runs it directly, or holds one partition with it. */
function hostPartition(d: Draft, x: DDevice, osId: string, os: string, role: string, line: Line) {
  const power = d.archOf(x) === 'power', p = d.partitions.find((q) => q.device === x && q.kind !== 'vios') ?? d.partition({ name: undefined, said: x.name, device: x, kind: power ? 'lpar' : 'bare-metal', origin: line.text, line: line.n })
  p.osId ??= osId; p.osVersion ??= versionIn(os)
  p.purpose ??= purposeOf(role) ?? purposeOf(x.name)
}
const versionIn = (os: string) => osLevel(os) ?? /\b(\d+(?: ?SP\d+)?(?: R2)?)\b/.exec(os.replace(/\(\d+-bit\)/, ''))?.[1]

function partitionRow(d: Draft, { r, get, unit, site }: Cells) {
  const name = get('name'), on = get('host')
  if (!name) { d.skip(r.line.n, r.line.text); return }
  const known = on ? d.named(on) ?? d.device({ name: on, category: 'server', label: 'Server', site, origin: r.line.text, line: r.line.n }) : undefined
  const os = get('os') || get('model'), vios = /vios|virtual i\/o/i.test(`${os} ${get('category')} ${name}`), x86 = known && d.archOf(known) === 'x86'
  const host = known ?? d.devices.find((x) => (!site || x.site === site) && d.archOf(x) === (/ibm i|aix|vios|os\/400/i.test(os) ? 'power' : 'x86')) ?? d.device({ category: 'server', label: 'Server', said: 'Server', site, origin: r.line.text, line: r.line.n })
  const p: DPartition = d.partition({ name, device: host, kind: vios ? 'vios' : /\bvm\b|virtual machine/i.test(get('category')) || x86 ? 'vm' : 'lpar', origin: r.line.text, line: r.line.n })
  if (vios) p.kind = 'vios'
  p.osId ??= osProduct(d, vios ? 'VIOS' : os); if (!p.osId && os) p.osLabel ??= os
  d.settle(p, 'osVersion', versionIn(os), 'level')
  p.cores ??= num(get('active') || get('cores')); p.memoryGB ??= get('memory') ? toGB(get('memory'), unit('memory')) : undefined; p.diskTB ??= toTB(get('usable') || undefined, unit('usable'))
  p.purpose ??= purposeOf(get('role')); setPurpose(p)
  if (get('app')) appOn(d, get('app'), [p], host, r.line, r.line.text)
  if (get('notes')) appOn(d, get('notes'), [p], host, r.line, r.line.text, true)
  for (const h of d.matcher.scan(`${get('app')} ${get('notes')}`)) if (h.product?.category === 'container-platform') { d.install({ productId: h.product.id, on: { kind: 'partition', at: p }, origin: r.line.text, line: r.line.n }); if (p.kind !== 'vios') p.kind = 'container-node' }
  d.read(r.line.n, r.line.text, `${p.kind === 'vm' ? 'Virtual machine' : p.kind === 'vios' ? 'Virtual I/O Server' : 'Partition'} ${name} on ${host.name}${p.osVersion ? `, ${d.catalog.product(p.osId)?.name ?? os} ${p.osVersion}` : ''}`, p)
}

function softwareRow(d: Draft, { r, get, site }: Cells, kind: string) {
  const words = [get('model'), get('name'), get('notes')].filter(Boolean).join(' '), on = get('host'), p = on ? d.findPartition(on) : undefined, dev = on && !p ? d.named(on) : undefined
  if (kind === 'application' && (p || dev)) { const w = appOn(d, words, p ? [p] : [], dev ?? p!.device!, r.line, r.line.text); if (w.length) { d.read(r.line.n, r.line.text, `${w.map((x) => x.name).join(', ')} on ${on}`, ...w); return } }
  const h = d.matcher.best(words)
  if (!h && !get('name')) { d.skip(r.line.n, r.line.text); return }
  const s = d.install({ productId: h?.product?.id, label: h?.product ? undefined : get('model') || get('name'), version: osLevel(`${get('os')} ${words}`), on: p ? { kind: 'partition', at: p } : dev ? { kind: 'device', at: dev } : site ? { kind: 'site', at: site } : { kind: 'environment' }, origin: r.line.text, line: r.line.n })
  d.read(r.line.n, r.line.text, `Software: ${h?.product?.name ?? cap(s.label ?? words)}`, s)
}

function cloudRow(d: Draft, { r, get }: Cells) {
  const h = d.matcher.best(`${get('model')} ${get('name')} ${get('vendor')}`, (p) => p.category.startsWith('cloud')), region = get('site')
  const dr = /\bdr\b|recover/i.test(`${get('role')} ${get('notes')}`), name = h?.product ? `${h.text}${region && !h.text.includes(region) ? ` ${region}` : ''}` : get('name') || get('model')
  const s = (region ? d.sites.find((x) => x.name === region && x.kind === 'cloud') : undefined) ?? d.site({ name, kind: 'cloud', role: dr ? 'dr' : 'cloud', providerId: h?.product?.id, region: region || undefined, origin: r.line.text, line: r.line.n })
  const made = h?.product?.category === 'cloud-compute' ? d.device({ name: get('name') || h.text, productId: h.product.id, site: s, origin: r.line.text, line: r.line.n }) : undefined
  d.read(r.line.n, r.line.text, `Cloud location ${s.name}${dr ? ', used for recovery' : ''}`, s, made)
}
