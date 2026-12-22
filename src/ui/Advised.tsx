import { useEffect, useState, type ReactNode } from 'react'
import { catalog } from '@/catalog/browser'
import { optionsInSteps, type Progress } from '@/engine/advice'
import type { Environment } from '@/model/environment'
import { today } from './derive'

/**
 * Every idea is tried out on the whole client to see what it settles. For most clients that is over before anyone notices.
 * For one with hundreds of machines it takes a while, and then the page stays alive and says how far it is.
 */
interface Job { steps: Generator<Progress, unknown>; at: Progress | null; ready: boolean }
const jobs = new WeakMap<Environment, Job>()

function jobFor(env: Environment): Job {
  let job = jobs.get(env)
  if (!job) { job = { steps: optionsInSteps(env, catalog, today), at: null, ready: false }; jobs.set(env, job); run(job, 250) }
  return job
}
/** Works until the time is up or the work is done. */
export function run(job: Job, ms: number) {
  for (const end = performance.now() + ms; !job.ready && performance.now() < end;) { const s = job.steps.next(); if (s.done) job.ready = true; else job.at = s.value }
}

export function Advised({ env, children }: { env: Environment; children: ReactNode }) {
  const job = jobFor(env), [, redraw] = useState(0)
  useEffect(() => {
    if (job.ready) return
    let timer = setTimeout(function next() { run(job, 40); redraw((n) => n + 1); if (!job.ready) timer = setTimeout(next, 0) }, 0)
    return () => clearTimeout(timer)
  }, [job])
  if (job.ready) return children
  const { done, of } = job.at ?? { done: 0, of: 1 }
  return <div className="empty"><h2>Trying out each idea on this client</h2>
    <p>Every proposal is applied to a copy of the environment, and every failure is played through again, to see what it really changes. With this many machines that takes a moment.</p>
    <progress value={done} max={of} aria-label="Ideas tried" /><p className="soft small">{done} of {of} tried</p></div>
}
