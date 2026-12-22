import { useMemo } from 'react'
import { catalog } from '@/catalog/browser'
import type { Environment } from '@/model/environment'
import type { ModelManifest, Scene } from '@/engine/scene'
import { buildScene, completeRacks } from '@/engine/layout'
import { nominalManifest } from '@/engine/models'
import { facilities } from '@/engine/facilities'
import { capabilities, compare, findings, issues, options, type Option } from '@/engine/advice'
import { singlePointsOfFailure } from '@/engine/drills'
import { useStore } from './store'
import { spoken } from './units'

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
/** The same, for results with sentences in them: kept once per unit system. */
function toldPerEnvironment<T>(f: (env: Environment) => T) {
  const plain = perEnvironment(f), told = perEnvironment((env) => spoken(plain(env), true))
  return (env: Environment): T => (useStore.getState().units === 'us' ? told : plain)(env)
}
export const racked = perEnvironment((env) => completeRacks(env, catalog))
export const sceneOf = perEnvironment((env): Scene => buildScene(racked(env), catalog, manifest))
export const findingsOf = toldPerEnvironment((env) => findings(env, catalog, today))
export const issuesOf = toldPerEnvironment((env) => issues(env, catalog, today))
export const optionsOf = toldPerEnvironment((env) => options(env, catalog, today))
export const facilitiesOf = perEnvironment((env) => facilities(racked(env), catalog))
export const capabilitiesOf = perEnvironment((env) => capabilities(env, catalog))
export const weakPointsOf = toldPerEnvironment((env) => singlePointsOfFailure(env, catalog))

/** Applies chosen options in the order they were chosen. One that no longer fits the environment is left out. */
const proposals = new WeakMap<Environment, Map<string, Environment>>()
export function proposalFor(env: Environment, applied: string[]): { env: Environment; used: Option[] } {
  const used = applied.map((id) => optionsOf(env).find((o) => o.id === id)).filter((o): o is Option => !!o)
  const byKey = proposals.get(env) ?? new Map<string, Environment>(), key = used.map((o) => o.id).join('|')
  proposals.set(env, byKey)
  if (!byKey.has(key)) byKey.set(key, used.reduce((e, o) => o.apply(e), env))
  return { env: byKey.get(key)!, used }
}
export function useProposal() {
  const env = useStore((s) => s.env)!, applied = useStore((s) => s.applied), units = useStore((s) => s.units)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => proposalFor(env, applied), [env, applied, units])
}
/** The environment the user is looking at: today's, or the proposed one. */
export function useView(): Environment {
  const env = useStore((s) => s.env)!, proposed = useStore((s) => s.proposed)
  const p = useProposal()
  return proposed ? p.env : env
}
export const useComparison = () => {
  const env = useStore((s) => s.env)!, us = useStore((s) => s.units === 'us'), p = useProposal().env
  return useMemo(() => spoken(compare(env, p, catalog, today), us), [env, p, us])
}
