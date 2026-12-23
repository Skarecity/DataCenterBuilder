import type { Draft } from '../draft'
import { csv } from '../table'
import { delimiter, num, squash, toGB } from '../text'
import type { DDevice, DSite, Line } from '../types'
import { osLevel, osProduct, purposeOf, shortHost, type Context, type Format } from './format'

/** VMware inventories exported by RVTools: one row per virtual machine, one row per host. */

const cell = (name: string) => String.raw`"?${name}"?\s*[,;\t]\s*`
const VM_HEAD = new RegExp(String.raw`^\uFEFF?"?(?:VM|VM Name)"?\s*[,;\t](?=.*(?:Powerstate|Power state))(?=.*(?:CPUs|Memory|OS according|Host|Cluster))`, 'i')
const HOST_HEAD = new RegExp(String.raw`^\uFEFF?${cell('Host')}(?=.*(?:CPU Model|# ?CPU|ESX Version))`, 'i')
const until = (re: RegExp): Format['end'] => (lines, i) => { const t = lines[i]!.text, by = delimiter(t); return re.test(t) && by ? csv(lines, i, by).end : i }

const siteFor = (d: Draft, ctx: Context, name: string, line: Line): DSite | undefined => (name ? d.findSite(name) ?? d.site({ name: tidy(name), origin: name, line: line.n }) : ctx.site)
/** "DC-Harbour" is a name for software. "Harbour" is what people call the place. */
const tidy = (s: string) => s.replace(/^(?:DC|Datacenter|Data ?cent(?:er|re))[-_ ]+(?=\S{3})/i, '').replace(/[_]/g, ' ')

/** Versions and products from the operating system names VMware uses. */
export function guestOs(d: Draft, text: string, cache: Map<string, { osId?: string; osVersion?: string }>) {
  const had = cache.get(text)
  if (had) return had
  const clean = text.replace(/\(\d+-bit\)|or later/gi, '').trim()
  const version = /(\d{4}(?: R2)?)/.exec(clean)?.[1] ?? osLevel(clean) ?? /(?:Linux|Enterprise|Server|AIX)\s+(\d+)\b/i.exec(clean)?.[1]
  const desktop = /windows (?:7|8|10|11|xp|vista)\b/i.test(clean)
  const made = { osId: clean && !desktop ? osProduct(d, clean) : undefined, osVersion: version }
  cache.set(text, made)
  return made
}

export const rvHosts: Format = {
  id: 'rvtools-vhost', title: 'RVTools: hosts', end: until(HOST_HEAD),
  parse(lines, d, ctx) {
    const vsphere = d.matcher.best('vSphere', (p) => p.category === 'hypervisor')?.product
    for (const r of csv(lines, 0, delimiter(lines[0]!.text)!).rows) {
      const name = shortHost(r.get('Host', 'Name'))
      if (!name) continue
      const site = siteFor(d, ctx, r.get('Datacenter'), r.line), vendor = r.get('Vendor').replace(/,? Inc\.?$/i, ''), model = r.get('Model')
      const h = d.matcher.best(`${vendor} ${model}`, (p) => p.category === 'server') ?? d.matcher.best(model, (p) => p.category === 'server')
      const label = model ? (model.toLowerCase().includes(vendor.toLowerCase()) ? model : `${vendor} ${model}`).trim() : 'VMware host'
      const s = d.device({
        name, serial: r.get('Service tag', 'Serial number') || undefined, productId: h?.product?.id, label: h?.product ? undefined : label, category: 'server', site, origin: `RVTools host ${name}: ${label}`, line: r.line.n,
        config: { coresInstalled: num(r.get('# Cores', 'Cores')), memoryGB: toGB(r.get('# Memory', 'Memory') || undefined, 'mb') },
      })
      const esx = osLevel(r.get('ESX Version'))
      if (vsphere) d.install({ productId: vsphere.id, version: esx, on: { kind: 'device', at: s }, origin: r.get('ESX Version') || undefined, line: r.line.n })
      s.config.notes ??= r.get('Cluster') ? `VMware cluster ${r.get('Cluster')}` : undefined
      d.read(r.line.n, r.line.text.slice(0, 400), `VMware host ${name}, ${h?.product?.name ?? label}${s.config.coresInstalled ? `, ${s.config.coresInstalled} cores` : ''}${s.config.memoryGB ? `, ${s.config.memoryGB} GB` : ''}${esx ? `, ESXi ${esx}` : ''}`, s)
    }
  },
}

export const rvMachines: Format = {
  id: 'rvtools-vinfo', title: 'RVTools: virtual machines', end: until(VM_HEAD),
  parse(lines, d, ctx) {
    const oses = new Map<string, { osId?: string; osVersion?: string }>(), hosts = new Map<string, DDevice>(), sites = new Map<string, DSite | undefined>()
    const { rows } = csv(lines, 0, delimiter(lines[0]!.text)!), here = new Set<string>()
    for (const r of rows) {
      const name = r.get('VM', 'VM Name')
      if (!name) continue
      if (/^true$/i.test(r.get('Template'))) { d.read(r.line.n, r.line.text.slice(0, 400), `${name} is a template, not a running machine, so it is left out`); continue }
      const dc = r.get('Datacenter')
      if (!sites.has(dc)) sites.set(dc, siteFor(d, ctx, dc, r.line))
      const site = sites.get(dc), hostName = shortHost(r.get('Host')) || r.get('Cluster') || 'VMware host'
      let host = hosts.get(`${dc}|${hostName}`)
      if (!host) {
        host = d.device({ name: hostName, category: 'server', label: 'VMware host', site, origin: `RVTools: host ${hostName}`, line: r.line.n })
        hosts.set(`${dc}|${hostName}`, host)
      }
      const twin = here.has(`${squash(name)}|${hostName}`)
      const p = twin ? newTwin(d, name, host) : d.partition({ name, device: host, kind: 'vm', origin: `RVTools: ${name} on ${hostName}`, line: r.line.n })
      here.add(`${squash(name)}|${hostName}`)
      p.kind = 'vm'
      const os = guestOs(d, r.get('OS according to the VMware Tools') || r.get('OS according to the configuration file') || r.get('OS'), oses)
      p.osId ??= os.osId; p.osVersion ??= os.osVersion; if (!os.osId) p.osLabel ??= r.get('OS according to the configuration file') || undefined
      p.virtualProcessors ??= num(r.get('CPUs')); p.memoryGB ??= toGB(r.get('Memory') || undefined, 'mb')
      const mib = num(r.get('Total disk capacity MiB', 'Provisioned MiB', 'Provisioned MB', 'Provisioned MiB'))
      if (mib) p.diskTB ??= +((mib * 1.048576) / 1e6).toFixed(2)
      p.datastore ??= /^\[([^\]]+)\]/.exec(r.get('Path'))?.[1]
      p.purpose ??= purposeOf(name) ?? purposeOf(r.get('Folder').split('/').pop() ?? '')
      const off = /off/i.test(r.get('Powerstate', 'Power state')), note = r.get('Annotation').replace(/\s+/g, ' ')
      p.note ??= note || undefined; p.off = off
      d.read(r.line.n, r.line.text.slice(0, 400), `Virtual machine ${name} on ${host.name}${off ? ', powered off' : ''}${note ? `. Note: ${note.slice(0, 80)}` : ''}`, p)
    }
  },
}
function newTwin(d: Draft, name: string, host: DDevice) {
  const p = d.partition({ device: host, kind: 'vm', said: name })
  p.named = true
  return p
}
