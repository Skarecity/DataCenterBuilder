import type { Draft } from '../draft'
import { pairs } from '../table'
import { splitRow, toGB } from '../text'
import type { DDevice, DPartition, Line } from '../types'
import type { Command } from '../command'
import { osLevel, osProduct, setPurpose, type Context, type Format } from './format'

/** IBM Hardware Management Console listings: servers, partitions, processors and memory. */

type Rec = { line: Line; get(k: string): string }
const MTM_SERIAL = /(?:^|[,:;\s])(\d{4}-[0-9A-Z]{3})[,:;*\s]+([0-9A-Z]{7})\b/

function records(lines: Line[], cmd?: Command): Rec[] {
  if (/^[^,]*\w=/.test(lines[0]?.text.trim().replace(/^"/, '') ?? '')) return lines.map((line) => { const m = pairs(line.text); return { line, get: (k: string) => m.get(k) ?? '' } })
  const cols = cmd?.fields ?? []
  return lines.filter((l) => l.text.trim() !== cols.join(cmd?.delim)).map((line) => { const c = splitRow(line.text, cmd?.delim ?? ','); return { line, get: (k: string) => { const i = cols.indexOf(k); return i < 0 ? '' : c[i] ?? '' } } })
}
const whileMatching = (re: RegExp) => (lines: Line[], i: number) => { let j = i; while (j < lines.length && re.test(lines[j]!.text)) j++; return j }
/** Values only, from a command with -F. They run until a blank line or a line with the wrong number of cells. */
const bare = (kind: RegExp) => (lines: Line[], i: number, cmd?: Command) => {
  if (!cmd?.fields || !kind.test(cmd.line)) return i
  let j = i
  while (j < lines.length && splitRow(lines[j]!.text, cmd.delim).length === cmd.fields.length && lines[j]!.text.trim()) j++
  return j
}
const either = (...ends: Format['end'][]): Format['end'] => (lines, i, cmd) => { for (const f of ends) { const e = f(lines, i, cmd); if (e > i) return e } return i }
const known = (s: string) => (/^(?:unknown|unavailable|null|none|not available)?$/i.test(s.trim()) ? '' : s.trim())

/** The console itself, when a prompt shows its name. */
function consoleOf(d: Draft, ctx: Context, managed: DDevice[]) {
  if (!ctx.cmd?.host) return
  const p = d.matcher.best('HMC', (x) => x.category === 'management-console')?.products.find((x) => x.category === 'management-console')
  const hmc = d.device({ name: ctx.cmd.host, category: 'management-console', label: 'Hardware Management Console', site: ctx.site, origin: ctx.cmd.line, line: ctx.cmd.n })
  hmc.hosts = [...new Set([...(hmc.hosts ?? []), ...managed.map((m) => m.name)])]
  if (p && !hmc.productId) d.ask(7, `Which HMC model is ${hmc.name}, or is it a virtual appliance?`)
  d.read(ctx.cmd.n, ctx.cmd.line, `Management console ${hmc.name}`, hmc)
}

/** The server a listing belongs to: named in the command, else shown by a partition's serial number, else the last one listed. */
function systemFor(d: Draft, ctx: Context, serials: string[], line: Line): DDevice {
  if (ctx.cmd?.on && !ctx.cmd.on.includes('*')) return (d.at.system = d.device({ name: ctx.cmd.on, category: 'server', site: ctx.site, ...(d.named(ctx.cmd.on) ? {} : readType(d, ctx.cmd.on)), origin: ctx.cmd.line, line: ctx.cmd.n }))
  for (const s of serials) { const hit = d.devices.find((x) => x.config.serial && s.startsWith(x.config.serial)); if (hit) return (d.at.system = hit) }
  if (d.at.system) return d.at.system
  const power = d.devices.filter((x) => d.archOf(x) === 'power')
  if (power.length) { if (power.length > 1) d.ask(4, `Which server do the partitions starting with "${line.text.slice(0, 30)}" run on? The listing does not name it.`); return (d.at.system = power[0]!) }
  const made = d.device({ category: 'server', label: 'IBM Power server', said: 'Power server', site: ctx.site, origin: line.text, line: line.n })
  d.assume(made, 'product', 'IBM Power server, model not given', 'only IBM Power servers are managed by an HMC')
  return (d.at.system = made)
}
/** The console shows a Linux kernel, not a release. SUSE writes its release into the kernel number: 150500 is 15 SP5. */
const linuxLevel = (v: string): string | undefined => { if (!/linux/i.test(v)) return undefined; const m = /-(1[2-9])0?(\d)00\./.exec(v); return m ? `${m[1]}${+m[2]! ? ` SP${m[2]}` : ''}` : /\s(\d{1,2}(?:\.\d+)?)$/.exec(v)?.[1] ?? '' }
const readType = (d: Draft, name: string) => { const h = d.matcher.scan(name)[0]; return h?.product?.category === 'server' ? { productId: h.product.id } : { label: 'IBM Power server' } }

export const hmcSystems: Format = {
  id: 'hmc-lssyscfg-sys', title: 'HMC: managed systems',
  end: either(whileMatching(/(?:^|,|")(?:type_model=)[^,]+.*\bserial_num=|\bserial_num=.*type_model=/), bare(/-r\s+sys/), (lines, i) => {
    let j = i
    while (j < lines.length && MTM_SERIAL.test(lines[j]!.text) && /^[^\s,:]+[,:;]\d{4}-/.test(lines[j]!.text.trim())) j++
    return j
  }),
  parse(lines, d, ctx) {
    const seen = new Set<DDevice>()
    for (const r of records(lines, ctx.cmd)) {
      const loose = MTM_SERIAL.exec(r.line.text)
      const mtm = r.get('type_model') || loose?.[1], serial = r.get('serial_num') || loose?.[2]
      const name = r.get('name') || (loose ? r.line.text.trim().split(/[,:;]/)[0]! : '')
      const p = d.matcher.byType(mtm), asAddress = /^\d+(?:\.\d+){3}$/.test(name)
      if (!name && !serial) { d.skip(r.line.n, r.line.text); continue }
      const s = d.device({ name: asAddress ? undefined : name, serial, productId: p?.id, label: p ? undefined : `IBM Power ${mtm ?? 'server'}`, category: 'server', site: ctx.site, config: { machineType: mtm }, origin: r.line.text.slice(0, 160), line: r.line.n }, seen)
      seen.add(s)
      const state = r.get('state')
      if (/no connection/i.test(state)) d.ask(6, `The HMC cannot reach ${asAddress ? `the ${s.name} at ${name}` : s.name}. Is that server still in use?`)
      if (/power off/i.test(state)) d.configure(s, { notes: 'Powered off when the listing was made' })
      d.at.system = s
      d.read(r.line.n, r.line.text, `Server ${s.name}, ${p ? p.name : mtm ?? 'type not given'}${serial ? `, serial ${serial}` : ''}${state && !/operating/i.test(state) ? `, state ${state.toLowerCase()}` : ''}`, s)
    }
    consoleOf(d, ctx, [...seen])
    if (seen.size > 1) d.at.system = undefined
  },
}

export const hmcPartitions: Format = {
  id: 'hmc-lssyscfg-lpar', title: 'HMC: partitions',
  end: either(whileMatching(/\blpar_env=(?:aixlinux|os400|vioserver)/), bare(/-r\s+lpar/)),
  parse(lines, d, ctx) {
    const recs = records(lines, ctx.cmd), sys = systemFor(d, ctx, recs.map((r) => r.get('logical_serial_num')).filter(Boolean), lines[0]!)
    for (const r of recs) {
      const name = r.get('name') || r.get('lpar_name')
      if (!name) { d.skip(r.line.n, r.line.text); continue }
      const env = r.get('lpar_env'), version = known(r.get('os_version'))
      const p = d.partition({ name, device: sys, kind: env === 'vioserver' ? 'vios' : 'lpar', origin: r.line.text.slice(0, 160), line: r.line.n })
      p.kind = env === 'vioserver' ? 'vios' : 'lpar'
      const words = env === 'vioserver' ? 'VIOS' : env === 'os400' ? 'IBM i' : /aix/i.test(version) ? 'AIX' : version
      if (words) p.osId ??= osProduct(d, words)
      if (words && !p.osId) p.osLabel ??= words
      if (env === 'aixlinux' && !p.osId) p.osLabel ??= 'AIX or Linux' // the console does not know which
      d.settle(p, 'osVersion', linuxLevel(version) ?? osLevel(version), 'level')
      setPurpose(p)
      const off = /not activated|shut/i.test(r.get('state'))
      d.read(r.line.n, r.line.text, `Partition ${name} on ${sys.name}${words ? `, ${words}${p.osVersion ? ` ${p.osVersion}` : ''}` : ''}${off ? ', switched off' : ''}`, p)
    }
    consoleOf(d, ctx, [sys])
  },
}

/** Resource lines carry only the partition name, so they join on it. */
function owner(d: Draft, ctx: Context, name: string, line: Line): DPartition {
  const sys = ctx.cmd?.on ? systemFor(d, ctx, [], line) : d.at.system
  return d.findPartition(name, sys) ?? d.findPartition(name) ?? d.partition({ name, device: sys ?? systemFor(d, ctx, [], line), origin: line.text.slice(0, 160), line: line.n })
}

export const hmcProcessors: Format = {
  id: 'hmc-lshwres-proc', title: 'HMC: processors per partition',
  end: either(whileMatching(/\blpar_name=.*\bcurr_proc_mode=/), bare(/lshwres\s+-r\s+proc/)),
  parse(lines, d, ctx) {
    for (const r of records(lines, ctx.cmd)) {
      const name = r.get('lpar_name')
      if (!name) { d.skip(r.line.n, r.line.text); continue }
      const p = owner(d, ctx, name, r.line), ded = /^ded/.test(r.get('curr_proc_mode')), procs = +r.get('curr_procs'), units = +r.get('curr_proc_units')
      const cores = ded ? procs : units
      if (cores > 0) {
        p.cores = cores; p.mode = ded ? 'dedicated' : /^uncap/.test(r.get('curr_sharing_mode')) ? 'uncapped' : 'capped'
        if (!ded && procs) p.virtualProcessors = procs
      }
      setPurpose(p)
      d.read(r.line.n, r.line.text, cores > 0 ? `${p.name} has ${cores} cores, ${p.mode}${p.virtualProcessors ? `, ${p.virtualProcessors} virtual processors` : ''}` : `${p.name} is switched off`, p)
    }
  },
}
export const hmcMemory: Format = {
  id: 'hmc-lshwres-mem', title: 'HMC: memory per partition',
  end: either(whileMatching(/\blpar_name=.*\bcurr_mem=\d+/), bare(/lshwres\s+-r\s+mem/)),
  parse(lines, d, ctx) {
    for (const r of records(lines, ctx.cmd)) {
      const name = r.get('lpar_name')
      if (!name) { d.skip(r.line.n, r.line.text); continue }
      const p = owner(d, ctx, name, r.line), mb = +r.get('curr_mem')
      if (mb > 0) p.memoryGB = toGB(String(mb), 'mb')
      d.read(r.line.n, r.line.text, mb > 0 ? `${p.name} has ${p.memoryGB} GB of memory` : `${p.name} is switched off`, p)
    }
  },
}
export const hmcCapacity: Format = {
  id: 'hmc-lshwres-proc-sys', title: 'HMC: processors and memory installed',
  end: whileMatching(/\bconfigurable_sys_(?:proc_units|mem)=/),
  parse(lines, d, ctx) {
    for (const r of records(lines, ctx.cmd)) {
      const s = systemFor(d, ctx, [], r.line), installed = +r.get('installed_sys_proc_units'), active = +r.get('configurable_sys_proc_units'), mem = +r.get('installed_sys_mem')
      if (installed) { s.config.coresInstalled = installed; if (active) s.config.coresActive = active }
      if (mem) s.config.memoryGB = toGB(String(mem), 'mb')
      d.read(r.line.n, r.line.text, `${s.name}: ${[installed && `${installed} cores installed${active ? `, ${active} active` : ''}`, mem && `${s.config.memoryGB} GB of memory`].filter(Boolean).join(', ')}`, s)
    }
  },
}
