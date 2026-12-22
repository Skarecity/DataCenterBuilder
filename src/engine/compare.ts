import type { Catalog } from '@/catalog/load'
import { CAPABILITIES, type CapabilityId } from '@/catalog/registry'
import type { Environment } from '@/model/environment'
import { capabilities } from './capabilities'
import type { DrillResult, Fault } from './drills'
import { facilities } from './facilities'
import { contextFor, raise } from './findings'
import type { Finding } from './findings/types'
import { hardFaults, survivor } from './options'

export interface Footprint { watts: number; rackUnits: number; kg: number; /** Some figures are missing, so the real total is higher. */ partial: boolean }
export interface Comparison {
  capabilities: { id: CapabilityId; label: string; before: boolean; after: boolean; by: string[] }[]
  findings: { closed: Finding[]; remaining: Finding[]; added: Finding[] }
  drills: { label: string; fault: Fault; before: DrillResult; after: DrillResult }[]
  facilities: { siteId: string; name: string; before?: Footprint; after?: Footprint }[]
  devices: { added: string[]; removed: string[] }
}

function footprints(env: Environment, catalog: Catalog): Map<string, Footprint> {
  return new Map(facilities(env, catalog).map((s) => [s.siteId, { watts: s.watts, rackUnits: s.rackUnitsUsed, kg: s.kg, partial: s.unknownPower.length > 0 || s.unknownWeight.length > 0 }]))
}

/**
 * Today beside a proposal: what it can do, what is settled, how the four hard days would go, and what the rooms have to
 * carry. Nothing is claimed here that the same rules and drills do not show for each side on its own.
 */
export function compare(before: Environment, after: Environment, catalog: Catalog, today: string): Comparison {
  const a = contextFor(before, catalog, today), b = contextFor(after, catalog, today), had = capabilities(before, catalog), has = capabilities(after, catalog)
  const open = (fs: Finding[]) => fs.filter((f) => f.severity !== 'strength'), was = open(raise(a)), is = open(raise(b)), known = new Set(was.map((f) => f.id))
  const kept = new Map(was.map((f) => [f.id, survivor(f, is, known)])), remaining = new Set([...kept.values()].filter((f): f is Finding => !!f).map((f) => f.id))
  const sites = [footprints(before, catalog), footprints(after, catalog)] as const, names = new Map([...before.sites, ...after.sites].map((s) => [s.id, s.name]))
  // A machine that was replaced keeps its id, and is still one box out and one box in.
  const model = (env: Environment) => new Map(env.devices.map((d) => [d.id, d.productId])), old = model(before), now = model(after)
  return {
    capabilities: (Object.keys(CAPABILITIES) as CapabilityId[]).map((id) => ({ id, label: CAPABILITIES[id], before: !!had.get(id)?.have, after: !!has.get(id)?.have, by: (has.get(id)?.have ? has : had).get(id)?.by ?? [] })),
    findings: { closed: was.filter((f) => !kept.get(f.id)), remaining: is.filter((f) => remaining.has(f.id)), added: is.filter((f) => !remaining.has(f.id)) },
    // A machine can only be lost on both sides if it is there on both sides.
    drills: hardFaults(a).filter(({ fault }) => !('id' in fault) || fault.kind !== 'device' || b.devices.has(fault.id)).map(({ label, fault }) => ({ label, fault, before: a.drill(fault), after: b.drill(fault) })),
    facilities: [...names].flatMap(([siteId, name]) => { const x = sites[0].get(siteId), y = sites[1].get(siteId); return x || y ? [{ siteId, name, ...(x ? { before: x } : {}), ...(y ? { after: y } : {}) }] : [] }),
    devices: { added: [...now].filter(([id, p]) => !old.has(id) || old.get(id) !== p).map(([id]) => id), removed: [...old].filter(([id, p]) => !now.has(id) || now.get(id) !== p).map(([id]) => id) },
  }
}
