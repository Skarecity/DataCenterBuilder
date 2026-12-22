import type { Draft } from '../draft'
import { listing, type Row } from '../table'
import { squash, toTB } from '../text'
import type { DDevice, Line } from '../types'
import type { Context, Format } from './format'

/** Command output from IBM FlashSystem and SAN Volume Controller, which share one command line. */

const head = (re: RegExp): Format['end'] => (lines, i) => (re.test(lines[i]!.text.trim()) ? listing(lines, i).end : i)
const isArray = (c: string) => c === 'storage-array' || c === 'storage-virtualizer'

/** A system known only by the name another array gives it. */
function arrayNamed(d: Draft, name: string, ctx: Context, line: Line): DDevice {
  const known = d.named(name)
  if (known) return known
  const h = d.matcher.scan(name).find((x) => x.products.some((p) => isArray(p.category)))
  const a = d.device({ name, category: 'storage-array', site: ctx.site, ...(h?.product ? { productId: h.product.id } : { label: h ? h.text : 'IBM Storage Virtualize system', candidates: h?.products.map((p) => p.id) }), origin: line.text.slice(0, 160), line: line.n })
  if (h?.product) d.assume(a, 'product', h.product.name, `the model was read from its name, ${name}`)
  return a
}
function current(d: Draft, ctx: Context, line: Line): DDevice {
  if (ctx.cmd?.host) return (d.at.array = arrayNamed(d, ctx.cmd.host, ctx, line))
  if (d.at.array) return d.at.array
  const arrays = d.devices.filter((x) => isArray(d.categoryOf(x) ?? '') && (/\bibm\b/i.test(d.catalog.product(x.productId)?.vendor ?? '') || !x.productId))
  if (arrays.length === 1) return (d.at.array = arrays[0]!)
  const made = d.device({ category: 'storage-array', label: 'IBM Storage Virtualize system', said: 'Storage system', site: ctx.site, origin: line.text.slice(0, 160), line: line.n })
  if (!made.named) d.ask(4, 'Which array did the storage listing come from? It does not say.')
  return (d.at.array = made)
}

export const svSystem: Format = {
  id: 'sv-lssystem', title: 'FlashSystem: system',
  end(lines, i) {
    if (!/^id[:\s]+[0-9A-F]{16}\s*$/i.test(lines[i]!.text.trim()) || !/^name[:\s]/.test(lines[i + 1]?.text.trim() ?? '')) {
      if (!/^(?:code_level|total_mdisk_capacity|space_in_mdisk_grps|product_name)[:\s]+\S/.test(lines[i]!.text.trim())) return i
    }
    let j = i
    while (j < lines.length && /^[a-z]\w*(?:[:\s].*)?$/i.test(lines[j]!.text.trim()) && (/_|^(?:id|name|location|layer|topology|partnership|tier|rc_\w+|localhost)\b/.test(lines[j]!.text.trim().split(/[:\s]/)[0]!) || lines[j]!.text.includes(':'))) j++
    return j
  },
  parse(lines, d, ctx) {
    const v = new Map<string, string>()
    for (const l of lines) { const m = /^\s*(\w+)[:\s]\s*(.*)$/.exec(l.text); if (m && !v.has(m[1]!)) v.set(m[1]!, m[2]!.trim()) }
    const name = v.get('name') ?? ctx.cmd?.host, line = lines[0]!
    const p = d.matcher.best(v.get('product_name') ?? '', (x) => isArray(x.category))?.product
    const a = name || p ? d.device({ name, productId: p?.id, label: p ? undefined : v.get('product_name') ?? 'IBM Storage Virtualize system', category: 'storage-array', site: ctx.site, origin: `lssystem: ${name ?? v.get('product_name')}`, line: line.n }) : current(d, ctx, line)
    d.at.array = a
    const pool = toTB(v.get('total_mdisk_capacity') ?? v.get('space_in_mdisk_grps')), physical = toTB(v.get('physical_capacity')), free = toTB(v.get('physical_free_capacity'))
    if (physical) { a.config.usableTB = physical; a.config.usedTB = free === undefined ? undefined : +(physical - free).toFixed(2); a.config.effectiveTB = pool } else if (pool) { a.config.usableTB = pool; a.config.usedTB = toTB(v.get('total_used_capacity')) }
    const code = v.get('code_level')?.split(' ')[0]
    if (code) a.config.firmware = code
    d.read(line.n, line.text, `Array ${a.name}${p ? `, ${p.name}` : ''}${a.config.usableTB ? `, ${a.config.usableTB} TB usable` : ''}${a.config.usedTB ? `, ${a.config.usedTB} TB used` : ''}${code ? `, code level ${code}` : ''}`, a)
  },
}

export const svEnclosures: Format = {
  id: 'sv-lsenclosure', title: 'FlashSystem: enclosures', end: head(/^id[:,\s]+status[:,\s]+type[:,\s]+managed\b.*product_MTM/),
  parse(lines, d, ctx) {
    const { rows } = listing(lines, 0), control = rows.filter((r) => /control/i.test(r.get('type')))
    const a = d.devices.find((x) => rows.some((r) => r.get('serial_number') && x.config.serial === r.get('serial_number'))) ?? current(d, ctx, lines[0]!)
    d.at.array = a
    for (const r of rows) {
      const mtm = r.get('product_MTM'), serial = r.get('serial_number'), p = d.matcher.byType(mtm)
      if (r === control[0]) { d.identify(a, { serial: a.config.serial ?? serial, productId: p?.id, category: 'storage-array', config: { machineType: mtm } }); if (!a.named && p) a.name = d.shortName(p.id) ?? a.name }
      d.read(r.line.n, r.line.text, `${/control/i.test(r.get('type')) ? 'Control' : 'Expansion'} enclosure of ${a.name}${p ? `, ${p.name}` : `, ${mtm}`}, serial ${serial}`, a)
    }
    if (rows.length > 1) d.configure(a, { notes: `${control.length} control and ${rows.length - control.length} expansion enclosures` })
  },
}

export const svNodes: Format = {
  id: 'sv-lsnodecanister', title: 'FlashSystem: controllers', end: head(/^id[:,\s]+name[:,\s]+UPS_serial_number[:,\s]+WWNN/),
  parse(lines, d, ctx) {
    // the iSCSI name holds a colon, so a colon-separated row has one piece too many just there
    const { rows } = listing(lines, 0, (c, cols) => { const at = cols.indexOf('iscsi_name'), extra = c.length - cols.length; return at < 0 || extra < 1 ? c : [...c.slice(0, at), c.slice(at, at + extra + 1).join(':'), ...c.slice(at + extra + 1)] })
    const called = /2145\.([\w-]+)\.node/i.exec(rows[0]?.get('iscsi_name') ?? '')?.[1], serial = rows[0]?.get('enclosure_serial_number')
    const known = serial ? d.devices.find((x) => x.config.serial === serial) : undefined
    const a = known ?? (called ? d.named(called) : undefined) ?? (called && !ctx.cmd?.host && (!d.at.array || (d.at.array.named && squash(d.at.array.name) !== squash(called))) ? arrayNamed(d, called, ctx, lines[0]!) : current(d, ctx, lines[0]!))
    d.at.array = a
    const type = rows[0]?.get('hardware')
    if (!a.productId && type) { const fits = [...d.catalog.products.values()].filter((p) => p.machineTypes.some((m) => m.endsWith(`-${type}`))); if (fits.length === 1) d.identify(a, { productId: fits[0]!.id }) }
    if (serial) a.config.serial ??= serial
    for (const r of rows) d.read(r.line.n, r.line.text, `Controller ${r.get('name')} of ${a.name}, ${r.get('status') || 'state not given'}`, a)
    if (rows.length > 2) d.configure(a, { notes: `${rows.length} controllers` })
  },
}

export const svPools: Format = {
  id: 'sv-lsmdiskgrp', title: 'FlashSystem: storage pools', end: head(/^id[:,\s]+name[:,\s]+status[:,\s]+mdisk_count/),
  parse(lines, d, ctx) {
    const { rows } = listing(lines, 0), a = current(d, ctx, lines[0]!)
    const parents = rows.filter((r) => !/child/i.test(r.get('type')) && (!r.get('parent_mdisk_grp_name') || r.get('parent_mdisk_grp_name') === r.get('name')))
    const sum = (k: string) => parents.reduce((n, r) => n + (toTB(r.get(k)) ?? 0), 0)
    const total = +sum('capacity').toFixed(2), free = +sum('free_capacity').toFixed(2)
    if (total && a.config.usableTB === undefined) { a.config.usableTB = total; a.config.usedTB = +(total - free).toFixed(2) }
    for (const r of rows) d.read(r.line.n, r.line.text, `Storage pool ${r.get('name')} on ${a.name}: ${r.get('capacity')}, ${r.get('free_capacity')} free`, a)
  },
}

export const svVolumes: Format = {
  id: 'sv-lsvdisk', title: 'FlashSystem: volumes', end: head(/^id[:,\s]+name[:,\s]+IO_group_id[:,\s]+IO_group_name[:,\s]+status[:,\s]+mdisk_grp_id/),
  parse(lines, d, ctx) {
    const { rows } = listing(lines, 0), a = current(d, ctx, lines[0]!)
    for (const r of rows) {
      const receiving = r.get('replication_mode') === 'recovery'
      d.volumes.push({ array: a, name: r.get('name'), tb: toTB(r.get('capacity')), group: r.get('volume_group_name') || undefined, snapshots: +r.get('snapshot_count') || 0, safeguarded: +r.get('safeguarded_snapshot_count') || 0, receiving, line: r.line.n })
      d.read(r.line.n, r.line.text, `Volume ${r.get('name')} on ${a.name}, ${r.get('capacity')}${receiving ? ', a copy arriving from another array' : ''}`, a)
    }
  },
}

const linkKind = (type: string, near: boolean) => (/ipv/i.test(type) ? 'wan' as const : near ? 'fc' as const : 'dark-fibre' as const)

export const svPartners: Format = {
  id: 'sv-lspartnership', title: 'FlashSystem: partner systems', end: head(/^id[:,\s]+name[:,\s]+location[:,\s]+partnership/),
  parse(lines, d, ctx) {
    const { rows } = listing(lines, 0)
    const own = rows.find((r) => r.get('location') === 'local'), a = own ? (d.at.array = arrayNamed(d, own.get('name'), ctx, own.line)) : current(d, ctx, lines[0]!)
    for (const r of rows) {
      const name = r.get('name'), state = r.get('partnership')
      if (r === own) { d.read(r.line.n, r.line.text, `This is ${a.name} itself`, a); continue }
      if (!/^fully_configured$/.test(state)) { // often a leftover from an old migration, so nothing is drawn
        d.ask(6, `${a.name} lists ${name} as a partner, but the pairing is ${state.replace(/_/g, ' ')}. Is ${name} still there, or left over from an old move?`)
        d.read(r.line.n, r.line.text, `Pairing with ${name} is not complete, so it is not drawn`)
        continue
      }
      const b = arrayNamed(d, name, { ...ctx, site: undefined }, r.line)
      if (!d.links.some((l) => l.purpose === 'replication' && [l.a, l.b].includes(a) && [l.a, l.b].includes(b))) d.links.push({ what: 'link', a, b, kind: linkKind(r.get('type'), false), purpose: 'replication', assumed: [], origin: r.line.text, line: r.line.n })
      d.read(r.line.n, r.line.text, `${a.name} is paired with ${b.name} over ${/ipv/i.test(r.get('type')) ? 'an IP network' : 'Fibre Channel'}`, b, d.links.at(-1))
    }
  },
}

export const svRelationships: Format = {
  id: 'sv-lsrcrelationship', title: 'FlashSystem: remote copy', end: head(/^id[:,\s]+name[:,\s]+master_cluster_id[:,\s]+master_cluster_name/),
  parse(lines, d, ctx) {
    const { rows } = listing(lines, 0), groups = new Map<string, Row[]>()
    for (const r of rows) {
      const k = [r.get('master_cluster_name'), r.get('aux_cluster_name'), r.get('copy_type'), r.get('cycling_mode')].join('|')
      groups.set(k, [...(groups.get(k) ?? []), r])
    }
    for (const rs of groups.values()) {
      const r = rs[0]!, live = r.get('primary') !== 'aux'
      const master = arrayNamed(d, r.get('master_cluster_name'), ctx, r.line), aux = arrayNamed(d, r.get('aux_cluster_name'), { ...ctx, site: undefined }, r.line)
      const [from, to] = live ? [master, aux] : [aux, master], sync = /metro/.test(r.get('copy_type')), both = /activeactive|hyperswap/i.test(r.get('copy_type'))
      const volumes = rs.map((x) => x.get(live ? 'master_vdisk_name' : 'aux_vdisk_name')).filter(Boolean)
      const p = d.protect({ name: both ? 'HyperSwap' : sync ? 'Metro Mirror' : `Global Mirror${/multi/.test(r.get('cycling_mode')) ? ' with change volumes' : ''}`, kind: both ? 'active-active' : sync ? 'sync-mirror' : 'async-mirror', reach: d.reach(), from, to, ...(sync || both ? { rpoMin: 0 } : {}), origin: r.line.text.slice(0, 160), line: r.line.n })
      d.copying.set(p, volumes)
      for (const x of rs) d.read(x.line.n, x.line.text, `${p.name} from ${from.name} to ${to.name}: volume ${x.get('master_vdisk_name')}, ${x.get('state').replace(/_/g, ' ')}`, p)
      if (rs.some((x) => /stopped|disconnected|inconsistent|idling/.test(x.get('state')))) d.ask(2, `Some ${p.name} relationships are not running. When did they last copy, and does anyone get told?`)
    }
  },
}

export const svGroups: Format = {
  id: 'sv-lsvolumegroupreplication', title: 'FlashSystem: policy-based replication', end: head(/^id[:,\s]+name[:,\s]+replication_policy_id[:,\s]+replication_policy_name/),
  parse(lines, d, ctx) {
    const { rows } = listing(lines, 0), a = current(d, ctx, lines[0]!)
    for (const r of rows) {
      const ha = r.get('ha_replication_policy_name'), policy = ha || r.get('replication_policy_name')
      if (!policy) { d.read(r.line.n, r.line.text, `Volume group ${r.get('name')} has no replication policy`, a); continue }
      const other = [r.get('location1_system_name'), r.get('location2_system_name')].filter((x) => x && squash(x) !== squash(a.name))[0]
      const p = d.protect({ name: `${ha ? 'Policy-based high availability' : 'Policy-based replication'} (${policy})`, kind: ha ? 'active-active' : 'async-mirror', reach: d.reach(), from: a, to: other ? arrayNamed(d, other, { ...ctx, site: undefined }, r.line) : undefined, ...(ha ? { rpoMin: 0, automated: true } : {}), origin: r.line.text.slice(0, 160), line: r.line.n })
      d.copying.set(p, [...(d.copying.get(p) ?? []), ...d.volumes.filter((v) => v.array === a && v.group === r.get('name')).map((v) => v.name), `group:${r.get('name')}`])
      if (!other) d.ask(3, `Volume groups on ${a.name} use the policy ${policy}. Which array holds the second copy, and where is it?`)
      d.read(r.line.n, r.line.text, `Volume group ${r.get('name')} is ${ha ? 'served by two arrays at once' : 'copied to another array'}, policy ${policy}${r.get('link1_status') ? `, ${r.get('link1_status').replace(/_/g, ' ')}` : ''}`, p)
    }
  },
}
