import { useMemo } from 'react'
import { catalog } from '@/catalog/browser'
import type { Environment } from '@/model/environment'
import type { ModelManifest, Scene } from '@/engine/scene'
import { buildScene, completeRacks } from '@/engine/layout'
import { nominalManifest } from '@/engine/models'
import { facilities } from '@/engine/facilities'
import { capabilities, compare, findings, options, type Option } from '@/engine/advice'
import { singlePointsOfFailure } from '@/engine/drills'
import { useStore } from './store'

let manifest: ModelManifest = nominalManifest()
export const getManifest = () => manifest

/** Real port positions and parts from the Blender build. Without it the nominal shapes still work. */
export async function loadManifest() {
  try {
    const r = await fetch(`${import.meta.env.BASE_URL}models/manifest.json`)
    if (r.ok) manifest = { ...manifest, ...((await r.json()) as ModelManifest) }
  } catch { /* nominal shapes are good enough to keep working */ }
}

export const today = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` })()

/** Each result is computed once per environment object and kept as long as that object lives. */
function perEnvironment<T>(f: (env: Environment) => T) {
  const cache = new WeakMap<Environment, { v: T }>()
  return (env: Environment): T => {
    const hit = cache.get(env)
    if (hit) return hit.v
    const v = f(env); cache.set(env, { v }); return v
  }
}
export const racked = perEnvironment((env) => completeRacks(env, catalog))
export const sceneOf = perEnvironment((env): Scene => buildScene(racked(env), catalog, manifest))
export const findingsOf = perEnvironment((env) => findings(env, catalog, today))
export const optionsOf = perEnvironment((env) => options(env, catalog, today))
export const facilitiesOf = perEnvironment((env) => facilities(racked(env), catalog))
export const capabilitiesOf = perEnvironment((env) => capabilities(env, catalog))
export const weakPointsOf = perEnvironment((env) => singlePointsOfFailure(env, catalog))

/** Applies chosen options in the order they were chosen. */
const proposals = new WeakMap<Environment, Map<string, { env: Environment; used: Option[] }>>()
export function proposalFor(env: Environment, applied: string[]): { env: Environment; used: Option[] } {
  const byKey = proposals.get(env) ?? new Map<string, { env: Environment; used: Option[] }>()
  proposals.set(env, byKey)
  const key = applied.join('|')
  const hit = byKey.get(key)
  if (hit) return hit
  let next = env
  const used: Option[] = [], known = new Map(optionsOf(env).map((o) => [o.id, o]))
  for (const id of applied) { const o = known.get(id); if (o) { next = o.apply(next); used.push(o) } }
  const made = { env: next, used }
  byKey.set(key, made)
  return made
}
export function useProposal() {
  const env = useStore((s) => s.env)!, applied = useStore((s) => s.applied)
  return useMemo(() => proposalFor(env, applied), [env, applied])
}
/** The environment the user is looking at: today's, or the proposed one. */
export function useView(): Environment {
  const env = useStore((s) => s.env)!, proposed = useStore((s) => s.proposed)
  const p = useProposal()
  return proposed ? p.env : env
}
export const useComparison = () => {
  const env = useStore((s) => s.env)!, p = useProposal()
  return useMemo(() => compare(env, p.env, catalog, today), [env, p])
}
