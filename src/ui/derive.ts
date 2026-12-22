import { useMemo } from 'react'
import { catalog } from '@/catalog/browser'
import type { Environment } from '@/model/environment'
import type { ModelManifest, Scene } from '@/engine/scene'
import { buildScene, completeRacks } from '@/engine/layout'
import { nominalManifest } from '@/engine/models'
import { facilities } from '@/engine/facilities'
import { capabilities, clashes, compare, findings, issuesInSteps, options, type Clash, type Option } from '@/engine/advice'
import { weakPoint, weakPointsInSteps, type WeakPoint } from '@/engine/drills'
import { useStore } from './store'
import { stepped, type Job } from './steps'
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
const useIssueJob = stepped((env) => issuesInSteps(env, catalog, today))
/** Undefined while a very large client is still being looked through. */
export const useIssues = (env: Environment) => useTold(useIssueJob(env))
export const optionsOf = toldPerEnvironment((env) => options(env, catalog, today))
export const facilitiesOf = toldPerEnvironment((env) => facilities(racked(env), catalog))
export const capabilitiesOf = perEnvironment((env) => capabilities(env, catalog))
const useWeakJob = stepped((env) => weakPointsInSteps(env, catalog))
/** Everything that stops an application when it fails alone. Undefined while a very large client is still being tried out. */
export const useWeakPoints = (env: Environment) => useTold(useWeakJob(env))
/** The answer for one machine, which is quick for any client. */
const single = perEnvironment(() => new Map<string, WeakPoint | undefined>())
export function useWeakPoint(env: Environment, id: string): WeakPoint | undefined {
  const us = useStore((s) => s.units === 'us'), known = single(env)
  if (!known.has(id)) known.set(id, env.workloads.length ? weakPoint(env, catalog, { kind: 'device', id }) : undefined)
  const w = known.get(id)
  return us && w ? spoken(w, true) : w
}
function useTold<T>(job: Job<T>): T | undefined {
  const us = useStore((s) => s.units === 'us')
  return useMemo(() => (job.ready && us ? spoken(job.value!, true) : job.value), [job, job.ready, job.value, us])
}

/** Applies chosen options in the order they were chosen. One that no longer fits the environment is left out. */
interface Proposed { env: Environment; /** Chosen changes that cannot both be true of one machine. */ clashes: Clash[] }
const proposals = new WeakMap<Environment, Map<string, Proposed>>()
export function proposalFor(env: Environment, applied: string[]): Proposed & { used: Option[] } {
  const used = applied.map((id) => optionsOf(env).find((o) => o.id === id)).filter((o): o is Option => !!o)
  const byKey = proposals.get(env) ?? new Map<string, Proposed>(), key = used.map((o) => o.id).join('|')
  proposals.set(env, byKey)
  if (!byKey.has(key)) { const made = used.reduce((e, o) => o.apply(e), env); byKey.set(key, { env: made, clashes: clashes(env, used, made) }) }
  return { ...byKey.get(key)!, used }
}
/** "With “Put a server at Dayton” chosen as well, Power S814 becomes a Power S1122 here, not a Power S1112." */
export function clashText(x: Clash, used: Option[]): string {
  const short = (id: string) => catalog.nameOf(id).replace(/\s*\(.*$/, ''), by = used.find((o) => o.id === x.byId)
  return `With ${by ? `“${by.title}”` : 'the other changes'} chosen as well, ${x.name} ${x.got ? `becomes ${short(x.got)}` : 'goes'}, and not ${short(x.wanted)}.`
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
