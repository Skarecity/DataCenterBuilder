import { useEffect, useState } from 'react'
import type { Progress } from '@/engine/advice'
import type { Environment } from '@/model/environment'

/**
 * Work that is over before anyone notices for most clients, and takes a while for one with hundreds of machines.
 * It runs in short turns, so the page stays alive and can say how far it is. Done once per environment object.
 */
export interface Job<T> { steps: Generator<Progress, T>; at: Progress | null; value?: T; ready: boolean }

/** Works until the time is up or the work is done. */
export function run<T>(job: Job<T>, ms: number) {
  for (const end = performance.now() + ms; !job.ready && performance.now() < end;) { const s = job.steps.next(); if (s.done) { job.value = s.value; job.ready = true } else job.at = s.value }
}

/** `first` is how long the screen may wait at once: long enough that a usual client never sees a half-filled page. */
export function stepped<T>(begin: (env: Environment) => Generator<Progress, T>, first = 200) {
  const jobs = new WeakMap<Environment, Job<T>>()
  return function useJob(env: Environment): Job<T> {
    let job = jobs.get(env)
    if (!job) { job = { steps: begin(env), at: null, ready: false }; jobs.set(env, job); run(job, first) }
    const [, redraw] = useState(0), now = job
    useEffect(() => {
      if (now.ready) return
      let timer = setTimeout(function next() { run(now, 40); redraw((n) => n + 1); if (!now.ready) timer = setTimeout(next, 0) }, 0)
      return () => clearTimeout(timer)
    }, [now])
    return job
  }
}
