import type { ReactNode } from 'react'
import { catalog } from '@/catalog/browser'
import { optionsInSteps } from '@/engine/advice'
import type { Environment } from '@/model/environment'
import { today } from './derive'
import { stepped } from './steps'

/** Every idea is tried out on the whole client to see what it settles. `options` answers at once when this is done. */
const useAdvice = stepped((env) => optionsInSteps(env, catalog, today), 250)

export function Advised({ env, children }: { env: Environment; children: ReactNode }) {
  const job = useAdvice(env)
  if (job.ready) return children
  const { done, of } = job.at ?? { done: 0, of: 0 }
  return <div className="empty"><h2>Trying out each idea on this client</h2>
    <p>Every proposal is applied to a copy of the environment, and every failure is played through again, to see what it really changes. With this many machines that takes a moment.</p>
    {of ? <><progress value={done} max={of} aria-label="Ideas tried" /><p className="soft small">{done} of {of} tried</p></> : <><progress aria-label="Looking through the machines" /><p className="soft small">Looking through the machines first</p></>}</div>
}
