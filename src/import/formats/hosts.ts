import { toGB, toTB } from '../text'
import type { Line } from '../types'
import { osLevel, osProduct, setPurpose, type Format } from './format'
import type { Draft } from '../draft'
import type { DDevice } from '../types'

/** IBM i screens and AIX commands: output from inside a partition, which also names the server under it. */

const until = (lines: Line[], i: number, mine: RegExp): number => {
  let j = i, last = i
  for (; j < lines.length; j++) { const t = lines[j]!.text; if (!t.trim()) continue; if (mine.test(t)) last = j + 1; else break }
  return last
}
const serverOf = (d: Draft, mtm: string | undefined, serial: string | undefined, line: Line, ctx: { site?: DDevice['site'] }): DDevice => {
  const p = d.matcher.byType(mtm)
  return d.device({ serial, productId: p?.id, label: p ? undefined : mtm ? `IBM Power ${mtm}` : 'IBM Power server', said: p ? undefined : mtm ? `Power ${mtm}` : 'Power server', category: 'server', site: ctx.site, config: { machineType: mtm }, origin: line.text, line: line.n })
}

export const ibmiFixes: Format = {
  id: 'ibmi-dspptf-wrkhdwrsc', title: 'IBM i: release and hardware',
  end(lines, i) {
    if (!/Display PTF Status|Work with (?:Processor|Storage|Communication) Resources|Release of base option/.test(lines[i]!.text)) return i
    return until(lines, i, /Display PTF Status|Work with .* Resources|System:|\. :|\.\s*:|^\s*\d+=|Type options|^\s*(?:Opt|PTF)\b|^\s*T[LC]\d{5}|^\s+(?:[A-Z]{2,}\d*\s+){1,2}|Temporarily|Permanently|Superseded|IPL|^\s*F\d+=|Bottom|More\.\.\./)
  },
  parse(lines, d, ctx) {
    const text = lines.map((l) => l.text).join('\n'), name = /System:\s+(\S+)/.exec(text)?.[1] ?? ctx.cmd?.host
    const box = /^\s*CEC\d+\s+(\d{4}-[0-9A-Z]{3})/m.exec(text)?.[1]
    if (!name) { for (const l of lines) d.skip(l.n, l.text); return }
    const at = (re: RegExp) => lines.find((l) => re.test(l.text)) ?? lines[0]!
    const known = d.findPartition(name), typeLine = at(/CEC\d+/)
    const p = known ?? d.partition({ name, device: serverOf(d, box, undefined, typeLine, ctx), origin: at(/System:/).text.trim(), line: at(/System:/).n })
    p.osId ??= osProduct(d, 'IBM i')
    const release = /Release of base option[ .]*:\s*(V\dR\dM?\d?)/.exec(text)?.[1]
    if (release) { d.settle(p, 'osVersion', osLevel(release), 'IBM i'); const l = at(/Release of base/); d.read(l.n, l.text, `${name} runs IBM i ${osLevel(release)}`, p) }
    if (box && p.device) d.read(typeLine.n, typeLine.text, `${name} runs on a ${d.matcher.byType(box)?.name ?? `machine of type ${box}`}`, p.device)
    if (/\b290A\b/.test(text)) p.via = 'vscsi'
    setPurpose(p)
  },
}

export const ibmiStatus: Format = {
  id: 'ibmi-dspsyssts', title: 'IBM i: system status',
  end(lines, i) {
    if (!/(?:Display|Work with) System Status|% system ASP used/.test(lines[i]!.text)) return i
    return until(lines, i, /System Status|\d\d\/\d\d\/\d\d|[ .]:|^\s*(?:Sys|Pool)\s|^\s*\d+\s+[\d.]+\s|\.\s*:/)
  },
  parse(lines, d, ctx) {
    const text = lines.map((l) => l.text).join('\n')
    const name = /System Status\s+(\S+)/.exec(text)?.[1] ?? /System:\s+(\S+)/.exec(text)?.[1] ?? ctx.cmd?.host
    if (!name) { for (const l of lines) d.skip(l.n, l.text); return }
    const p = d.findPartition(name) ?? d.partition({ name, origin: lines[0]!.text.trim(), line: lines[0]!.n })
    p.osId ??= osProduct(d, 'IBM i')
    setPurpose(p)
    const size = toTB(/System ASP[ .]*:\s*([\d.]+\s*[MGT])/.exec(text)?.[1] ?? /Total aux stg[ .]*:\s*([\d.]+\s*[MGT])/.exec(text)?.[1]), used = /% system ASP used[ .]*:\s*([\d.]+)/.exec(text)?.[1]
    if (size) p.diskTB = +size.toFixed(2)
    const l = lines.find((x) => /System ASP|Total aux/.test(x.text)) ?? lines[0]!
    d.read(l.n, l.text, `${name} has ${size ? `${p.diskTB} TB of disk` : 'its disk size not shown'}${used ? `, ${Math.round(+used)}% full` : ''}`, p)
    if (used && +used >= 80) d.ask(4, `${name} has used ${Math.round(+used)}% of its disk. What happens when it fills, and is more on order?`)
  },
}

export const aixConfig: Format = {
  id: 'aix-prtconf', title: 'AIX: partition configuration',
  end(lines, i) {
    if (!/^\s*(?:System Model|Machine Serial Number|Processor Type): /.test(lines[i]!.text)) return i
    return until(lines, i, /^[A-Z][\w\- ]{2,40}:(?:\s|$)|^\t\S|^\s+(?:Host Name|IP Address|Sub Netmask|Gateway|Name Server|Domain Name|Total Paging|Percent Used)|^(?:Network|Paging Space|Volume Groups) Information|^=+|PV_NAME|^hdisk|INSTALLED RESOURCE|^[+*-] \w/)
  },
  parse(lines, d, ctx) {
    const get = (k: string) => { const l = lines.find((x) => x.text.trim().startsWith(`${k}:`)); return l ? l.text.trim().slice(k.length + 1).trim() : undefined }
    const mtm = /IBM,(\S+)/.exec(get('System Model') ?? '')?.[1], serial = get('Machine Serial Number'), name = get('Host Name') ?? /^\d+\s+(\S+)/.exec(get('LPAR Info') ?? '')?.[1] ?? ctx.cmd?.host
    const line = lines[0]!, s = serverOf(d, mtm, serial, line, ctx)
    const fw = /(FW[\d.]+)/.exec(get('Firmware Version') ?? '')?.[1] ?? get('Platform Firmware level')
    d.configure(s, { firmware: fw })
    d.read(line.n, line.text, `Server ${s.name}${serial ? `, serial ${serial}` : ''}${fw ? `, firmware ${fw}` : ''}`, s)
    if (!name) return
    const p = d.partition({ name, device: s, origin: `prtconf: ${name}`, line: line.n })
    p.device = s
    p.osId ??= osProduct(d, 'AIX')
    p.memoryGB ??= toGB(get('Memory Size'), 'mb')
    const procs = +(get('Number Of Processors') ?? 0)
    if (procs && p.virtualProcessors === undefined && p.cores === undefined) p.virtualProcessors = procs
    setPurpose(p)
    d.at.system = s
    const l = lines.find((x) => /LPAR Info|Host Name/.test(x.text)) ?? line
    d.read(l.n, l.text, `Partition ${name} on ${s.name}, AIX${p.memoryGB ? `, ${p.memoryGB} GB of memory` : ''}`, p)
  },
}

export const aixLevel: Format = {
  id: 'aix-oslevel', title: 'AIX: exact level',
  end(lines, i, cmd) {
    const level = /^\s*\d{4}-\d\d(?:-\d\d(?:-\d{4})?)?\s*$/
    if (level.test(lines[i]!.text) && /^\s*(?:5300|6100|7100|7200|7300)/.test(lines[i]!.text)) return i + 1
    return cmd && /hostname/.test(cmd.line) && /^\s*[\w.-]+\s*$/.test(lines[i]!.text) && level.test(lines[i + 1]?.text ?? '') ? i + 2 : i
  },
  parse(lines, d, ctx) {
    const level = lines.at(-1)!, version = osLevel(level.text), name = lines.length > 1 ? lines[0]!.text.trim() : ctx.cmd?.host
    if (!name) {
      const bare = d.partitions.filter((p) => p.osId === osProduct(d, 'AIX') && !p.osVersion)
      if (bare.length === 1) { bare[0]!.osVersion = version; d.read(level.n, level.text, `${bare[0]!.name} runs AIX ${version}`, bare[0]) } else { d.ask(5, `Which partition runs AIX ${version}? The level was pasted without a host name.`); d.read(level.n, level.text, `AIX ${version}, but not on which partition`) }
      return
    }
    const p = d.findPartition(name) ?? d.partition({ name, origin: `${name}: ${level.text.trim()}`, line: level.n })
    p.osId ??= osProduct(d, 'AIX')
    if (p.osVersion && version?.startsWith(p.osVersion)) p.osVersion = version; else d.settle(p, 'osVersion', version, 'AIX')
    setPurpose(p)
    d.read(level.n, level.text, `${name} runs AIX ${version}`, p)
  },
}
