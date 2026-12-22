import type { DDevice } from '../types'
import type { Format } from './format'

/** Switch output: Brocade and IBM b-type storage switches, and Cisco inventories. */

/** Model numbers a Brocade switch prints, as names. Whether the catalog knows the model is the catalog's business. */
const BROCADE: Record<string, string> = {
  66: 'Brocade 5100', 71: 'Brocade 300', 109: 'Brocade 6510', 118: 'Brocade 6505', 133: 'Brocade 6520', 120: 'Brocade DCX 8510-8', 121: 'Brocade DCX 8510-4', 148: 'Brocade 7840', 162: 'Brocade G620', 183: 'Brocade G620',
  165: 'Brocade X6-4', 166: 'Brocade X6-8', 170: 'Brocade G610', 173: 'Brocade G630', 184: 'Brocade G630', 178: 'Brocade 7810', 179: 'Brocade X7-4', 180: 'Brocade X7-8', 181: 'Brocade G720', 189: 'Brocade G730', 202: 'Brocade X8-4',
}
const san = (c: string) => c.startsWith('san-')

export const switchShow: Format = {
  id: 'brocade-switchshow', title: 'SAN switch: ports',
  end(lines, i) {
    if (!/^\s*switch(?:Name|Type):\s*\S/.test(lines[i]!.text)) return i
    let j = i + 1, last = j
    for (; j < lines.length; j++) {
      const t = lines[j]!.text
      if (!t.trim()) continue
      if (/^\s*switchName:/.test(t)) break
      if (/^\s*(?:switch\w+|zoning|FC Router|Fabric Name|HIF Mode|Allow XISL Use|LS Attributes|FC Router BB Fabric ID|Ge Port\w*|Index\s+(?:Slot\s+)?Port|=+|\d+\s+\d+)/i.test(t)) last = j + 1; else break
    }
    return last
  },
  parse(lines, d, ctx) {
    const get = (k: string) => { const l = lines.find((x) => new RegExp(`^\\s*${k}:`).test(x.text)); return l?.text.slice(l.text.indexOf(':') + 1).trim() }
    const name = get('switchName') ?? ctx.cmd?.host, code = get('switchType')?.split('.')[0] ?? '', model = BROCADE[code]
    const p = model ? d.matcher.best(model, (x) => san(x.category))?.product : undefined
    const sw = d.device({ name, productId: p?.id, label: p ? undefined : model ?? 'Brocade SAN switch', category: 'san-switch', site: ctx.site, origin: `switchshow: ${name ?? model}`, line: lines[0]!.n })
    const ports = lines.filter((l) => /^\s*\d+\s+\d+\s/.test(l.text)), online = ports.filter((l) => /\bOnline\b/.test(l.text))
    const speeds = online.map((l) => +(/\bN?(\d+)G?\b(?=\s+Online)/.exec(l.text)?.[1] ?? 0)).filter(Boolean)
    if (speeds.length) d.switchSpeed.set(sw, Math.max(...speeds))
    const zoning = /\((.+)\)/.exec(get('zoning') ?? '')?.[1]
    d.read(lines[0]!.n, lines[0]!.text, `SAN switch ${sw.name}, ${p?.name ?? model ?? 'model not recognised'}${ports.length ? `, ${online.length} ports in use` : ''}${zoning ? `, zoning ${zoning}` : ''}`, sw)
    if (/off|no effective/i.test(get('zoning') ?? '')) d.ask(4, `${sw.name} shows no active zoning, so every server can see every disk. Is that intended?`)
    for (const l of online) {
      if (/NPIV/.test(l.text)) { d.npivSeen = true; d.read(l.n, l.text, `A port with several virtual logins: a Virtual I/O Server or a FlashSystem`, sw) } else if (/E-Port/.test(l.text)) {
        const other = /"([^"]+)"/.exec(l.text)?.[1]
        d.read(l.n, l.text, other ? `${sw.name} is joined to switch ${other}` : `${sw.name} is joined to another switch`, sw)
        if (other) d.isl.push({ from: sw, to: other, line: l })
      }
    }
  },
}

export const zoneShow: Format = {
  id: 'brocade-zoneshow', title: 'SAN switch: zoning',
  end(lines, i) {
    if (!/^\s*(?:Defined|Effective) configuration:/.test(lines[i]!.text)) return i
    let j = i, last = i
    for (; j < lines.length; j++) { const t = lines[j]!.text; if (!t.trim()) continue; if (/^\s*(?:Defined|Effective) configuration:|^\s*(?:cfg|zone|alias):|^\s{2,}\S|^\t|no configuration defined/.test(t)) last = j + 1; else break }
    return last
  },
  parse(lines, d, ctx) {
    const text = lines.map((l) => l.text).join('\n'), sw = ctx.cmd?.host ? d.device({ name: ctx.cmd.host, category: 'san-switch', label: 'SAN switch', site: ctx.site, line: ctx.cmd.n, origin: ctx.cmd.line }) : undefined
    const aliases = new Set([...text.matchAll(/alias:\s+(\S+)/g)].map((m) => m[1]!)), zones = new Set([...text.matchAll(/zone:\s+(\S+)/g)].map((m) => m[1]!)), cfg = /cfg:\s+(\S+)/.exec(text)?.[1]
    if (/c0:50:76/i.test(text)) d.npivSeen = true // the prefix Power servers give virtual adapters
    d.read(lines[0]!.n, lines[0]!.text, `Zoning${cfg ? ` ${cfg}` : ''}: ${zones.size} zones and ${aliases.size} aliases${/c0:50:76/i.test(text) ? ', with virtual adapters of Power partitions among them' : ''}`, sw)
  },
}

export const ciscoInventory: Format = {
  id: 'cisco-show-inventory', title: 'Cisco: hardware inventory',
  end(lines, i) {
    if (!/^\s*NAME: "[^"]*",\s*DESCR: "/.test(lines[i]!.text)) return i
    let j = i, last = i
    for (; j < lines.length; j++) { const t = lines[j]!.text; if (!t.trim()) continue; if (/^\s*(?:NAME: "|PID: )/.test(t)) last = j + 1; else break }
    return last
  },
  parse(lines, d, ctx) {
    const seen = new Map<string, DDevice>()
    for (let k = 0; k < lines.length; k++) {
      const m = /NAME: "([^"]*)",\s*DESCR: "([^"]*)"/.exec(lines[k]!.text)
      if (!m) continue
      const next = lines.slice(k + 1).find((l) => l.text.trim()), pid = /PID: ([^\s,]*)/.exec(next?.text ?? '')?.[1], serial = /SN: (\S+)/.exec(next?.text ?? '')?.[1]?.replace(/^N\/A$/, '')
      const body = /chassis|^switch \d|^\d+$|stack/i.test(m[1]!) && !/power supply|fan/i.test(m[2]!)
      const l = lines[k]!, text = `${l.text.trim()} ${next?.text.trim() ?? ''}`
      if (!body) { const owner = [...seen.values()].at(-1); d.read(l.n, text, `Part of ${owner?.name ?? 'the switch'}: ${m[1]}`, owner); continue }
      const h = d.matcher.byType(pid) ? { product: d.matcher.byType(pid) } : d.matcher.best(`${pid ?? ''} ${m[2]}`)
      const p = h?.product, sanSwitch = /\bMDS\b|^DS-C/i.test(`${m[2]} ${pid}`), router = /\b(?:ISR|ASR|C8[0-9]{3})/i.test(`${m[2]} ${pid}`)
      const sw = d.device({ name: seen.size ? undefined : ctx.cmd?.host, serial: serial || undefined, productId: p?.id, label: p ? undefined : `Cisco ${pid || m[2]}`, category: sanSwitch ? 'san-switch' : router ? 'router' : 'lan-switch', site: ctx.site, config: { machineType: pid }, origin: text, line: l.n }, new Set(seen.values()))
      seen.set(serial ?? `${k}`, sw)
      d.read(l.n, text, `${sanSwitch ? 'SAN' : router ? 'Router' : 'Network switch'} ${sw.name}, ${p?.name ?? pid ?? m[2]}${serial ? `, serial ${serial}` : ''}`, sw)
    }
  },
}
