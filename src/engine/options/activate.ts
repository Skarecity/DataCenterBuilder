import type { Device, Partition } from '@/model/environment'
import { isComputeHa, isContinuous } from '../drills-protection'
import { carries, type Ctx } from '../findings/context'
import { count, list, num } from '../findings/text'
import { sleeper, wake } from './place'
import type { Proposal } from './types'
import { few, names, what } from './words'

/** Servers that are meant to take over, are too small as they run now, and have the missing cores inside, switched off. */
function short(c: Ctx): { d: Device; parts: Partition[] }[] {
  const out = new Map<string, { d: Device; parts: Partition[] }>()
  const add = (d: Device, parts: Partition[]) => { const had = out.get(d.id); if (!had) out.set(d.id, { d, parts }); else had.parts = [...new Set([...had.parts, ...parts])] }
  for (const x of c.env.protections.filter((p) => isComputeHa(p) || isContinuous(p))) {
    const covered = c.important.filter((p) => c.protections(p).includes(x))
    for (const from of new Set(covered.map((p) => p.deviceId))) {
      const host = c.devices.get(from)!, arch = c.arch(host), parts = covered.filter((p) => p.deviceId === from)
      if (arch !== 'power' && arch !== 'z') continue
      if (isComputeHa(x)) { // one obvious partner only: with several, the load is spread and none needs to carry all of it
        const partners = x.toDeviceId ? [c.devices.get(x.toDeviceId)].filter((d): d is Device => !!d) : [...new Set(covered.map((p) => p.deviceId))].filter((d) => d !== from).map((d) => c.devices.get(d)!)
        const d = partners[0]
        if (partners.length === 1 && d && c.arch(d) === arch && !carries(c, d, parts) && carries(c, { ...d, config: { ...d.config, coresActive: undefined } }, parts)) add(d, parts)
        continue
      }
      const site = c.targetSite(x, parts[0]!), together = covered.filter((p) => c.arch(c.hostOf(p)) === arch && c.siteOf(p)?.id !== site?.id), d = site && site.id !== c.siteOf(host)?.id && !c.env.devices.some((o) => o.siteId === site.id && c.isServer(o) && c.arch(o) === arch && carries(c, o, together)) ? sleeper(c, site.id, arch, together) : undefined
      if (d) add(d, together)
    }
  }
  return c.env.devices.flatMap((d) => out.get(d.id) ?? [])
}

export function activate(c: Ctx): Proposal[] {
  const all = short(c)
  if (!all.length) return []
  const parts = [...new Set(all.flatMap((x) => x.parts))], ds = all.map((x) => x.d)
  return [{
    id: 'activate-cores', area: 'capacity', effort: 'days', vendorNeutral: false, products: [...new Set(ds.map((d) => c.product(d)?.id).filter((x): x is string => !!x))], title: `Switch on cores that are already inside ${few(ds)}`,
    pitch: `${list(ds.map((d) => `${d.name} has ${num(d.config.coresInstalled!)} cores, of which ${count(d.config.coresActive!, 'is', 'are')} active`))}. Activating more makes room for ${what(c, parts)} on the day another machine is lost.`,
    gains: ['No new machine, no rack space and no migration.', 'It can be ordered and switched on within days, while everything runs.'],
    tradeoffs: ['An activation belongs to that machine. It rarely moves to the next one.', 'Software that is priced by active cores or by capacity costs more from the same day, even while the cores sit idle.', 'Memory may have to be activated as well.'],
    prerequisites: [{ text: `The maker confirms that activations are still sold for ${names(ds)}.`, met: 'unknown' }, { text: 'Software vendors have said what the extra cores do to their licences.', met: 'unknown' }], disruption: 'None.',
    alternatives: ['Capacity that is switched on only for a test or a disaster, where the maker offers it. It costs less, for a limited number of days, and has to be under contract beforehand', 'Agree which systems run slowly or wait during a takeover, and write it down'],
    build(b) { for (const x of all) wake(b, x.d.id, b.parts(x.parts.map((p) => p.id))) },
  }]
}
