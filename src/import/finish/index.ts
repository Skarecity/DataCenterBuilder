import type { Draft } from '../draft'
import type { DDevice, DSite } from '../types'
import { cableLan, cableSan, cableSites } from './cabling'
import { placeApps, settleCopies, settleTests } from './coverage'
import { purposeOf } from '../formats/format'
import { familyOf } from '../notes/techniques'
import { listing } from '../text'
import { workFromNotes } from './jobs'
import { settleDistances } from './distance'
import { settleEditions } from './editions'
import { nameApart, settleSites } from './sites'
import { attachStorage } from './storage'

/** Fills in what any such data center must have, and records each guess. It never adds a second of anything, a backup, a copy or a test. */
export function finish(d: Draft): DSite {
  const main = settleSites(d)
  for (const p of d.partitions) {
    if (p.kind === 'lpar' && p.named && !p.osId && !p.osLabel && /vio(?:s|\d|$|-|_)/i.test(p.name)) { p.kind = 'vios'; d.assume(p, 'kind', 'a Virtual I/O Server', 'its name says so') }
    p.purpose ??= p.kind === 'vios' ? 'infrastructure' : purposeOf(p.name)
    if (!p.purpose && p.device?.site?.role === 'dr') { p.purpose = 'dr'; d.assume(p, 'purpose', 'there for recovery', `${p.device.site.name} is the recovery site`) }
  }
  housePartitions(d, main)
  nameApart(d)
  for (const x of d.devices) if (!x.productId && x.generic && x.config.machineType) d.ask(3, `${x.name} is given as machine type ${x.config.machineType}, which is not in the library. Is that right, and how old is it?`)
  workFromNotes(d)
  placeApps(d)
  addVios(d)
  attachStorage(d)
  settleEditions(d)
  settleCopies(d, main)
  settleDistances(d, main)
  cableSan(d)
  cableLan(d)
  cableSites(d, main)
  settleTests(d)
  for (const x of d.devices) if (x.config.coresActive !== undefined && x.config.coresInstalled !== undefined && x.config.coresActive > x.config.coresInstalled) x.config.coresActive = undefined
  return main
}

/** Every partition runs on something. When the listing does not say what, use the only server there is, or show one that is marked as a guess. */
function housePartitions(d: Draft, main: DSite) {
  const lost = d.partitions.filter((p) => !p.device)
  for (const arch of ['power', 'x86'] as const) {
    const mine = lost.filter((p) => (p.kind === 'vm' || familyOf(d, p) === 'windows') === (arch === 'x86'))
    if (!mine.length) continue
    const servers = d.devices.filter((x) => d.is(x, 'server') && (d.archOf(x) ?? arch) === arch)
    let host: DDevice | undefined = servers.length === 1 ? servers[0] : undefined
    if (host) for (const p of mine) d.assume(p, 'device', host.name, `it is the only ${arch === 'power' ? 'Power server' : 'server'} described`)
    else {
      host = { what: 'device', name: arch === 'power' ? 'Power server' : 'Server', named: false, site: main, label: arch === 'power' ? 'IBM Power server' : 'Server', category: 'server', config: {}, assumed: [], origin: mine[0]!.origin, line: mine[0]!.line, generic: true }
      d.devices.push(host)
      d.assume(host, 'product', 'a server with no model shown', `the text does not say which server ${mine.length === 1 ? `${mine[0]!.name} runs` : `${mine.length} partitions run`} on`)
      d.ask(2, `Which server ${mine.length === 1 ? 'does' : 'do'} ${mine.slice(0, 3).map((p) => p.name).join(', ')}${mine.length > 3 ? ' and the others' : ''} run on?`)
    }
    for (const p of mine) p.device = host
  }
}

/** NPIV only works through a Virtual I/O Server. When none is mentioned one is shown, never two, because two would hide a weakness. */
function addVios(d: Draft) {
  if (!d.npivSeen || d.partitions.some((p) => p.kind === 'vios')) return
  const on = d.devices.filter((x) => d.archOf(x) === 'power' && !d.is(x, 'cloud-compute') && x.site?.role === 'production' && d.partitions.some((p) => p.device === x && p.kind === 'lpar'))
  for (const x of on) {
    const p = d.partition({ said: `${x.name} VIOS`, device: x, kind: 'vios' })
    p.osId = d.matcher.best('VIOS')?.product?.id; p.purpose = 'infrastructure'
    d.assume(p, 'name', `one Virtual I/O Server on ${x.name}`, 'NPIV is described, and it only works through a Virtual I/O Server')
  }
  if (on.length) d.ask(3, `${on.length === 1 ? `Does ${on[0]!.name}` : `Do ${listing(on.map((x) => x.name))} each`} have two Virtual I/O Servers? With one, updating it stops every partition that depends on it.`)
}
