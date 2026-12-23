import type { DrillResult } from '@/engine/drills'
import { span } from './bits'

/** The worst answer across applications, which is the one an executive hears. An application that nothing can bring back is never hidden behind one that comes back in an hour. */
export function worst(r: DrillResult, of: 'rto' | 'rpo', names: Record<string, string>): string {
  const hit = r.workloads.filter((w) => w.status !== 'unaffected' && w.status !== 'degraded')
  if (!hit.length) return r.workloads.some((w) => w.mayStop) ? 'May stop' : of === 'rto' ? 'No stop' : 'None'
  const who = (ws: typeof hit) => (ws.length === hit.length ? '' : ws.length === 1 ? ` for ${names[ws[0]!.workloadId] ?? 'one application'}` : ` for ${ws.length} of ${hit.length} applications`)
  const lost = hit.filter((w) => w.status === 'down' && !w.recovery)
  if (lost.length) return `${of === 'rto' ? 'No way back' : 'All of it'}${who(lost)}`
  // A time for work that has nowhere to run would be a promise nobody can keep.
  const homeless = of === 'rto' ? hit.filter((w) => w.recovery?.fits === false) : [], rest = hit.filter((w) => !homeless.includes(w)), time = (w: (typeof hit)[number]) => w.recovery?.[of === 'rto' ? 'rtoMin' : 'rpoMin']
  const open = rest.filter((w) => w.recovery && !time(w)), known = rest.flatMap((w) => time(w) ?? []).sort((a, b) => b.max - a.max)[0]
  if (!known && !homeless.length) return 'Not known'
  const more = of === 'rto' && rest.some((w) => w.recovery && time(w) && (w.recovery.atLeast || !w.recovery.complete))
  const said = [known && (known.max === 0 ? 'None' : `${span(known)}${more ? ', or longer' : ''}`), homeless.length && `no machine with room${who(homeless)}`, open.length && `not known${who(open)}`].filter(Boolean).join('; ')
  return said[0]!.toUpperCase() + said.slice(1)
}
