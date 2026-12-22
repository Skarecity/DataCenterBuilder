import type { DrillResult } from '@/engine/drills'
import { span } from './bits'

/** The worst answer across applications, which is the one an executive hears. An application that nothing can bring back is never hidden behind one that comes back in an hour. */
export function worst(r: DrillResult, of: 'rto' | 'rpo', names: Record<string, string>): string {
  const hit = r.workloads.filter((w) => w.status !== 'unaffected' && w.status !== 'degraded')
  if (!hit.length) return r.workloads.some((w) => w.mayStop) ? 'May stop' : of === 'rto' ? 'No stop' : 'None'
  const lost = hit.filter((w) => w.status === 'down' && !w.recovery)
  if (lost.length) {
    const who = hit.length === 1 ? '' : lost.length === hit.length ? '' : lost.length === 1 ? ` for ${names[lost[0]!.workloadId] ?? 'one application'}` : ` for ${lost.length} of ${hit.length} applications`
    return `${of === 'rto' ? 'No way back' : 'All of it'}${who}`
  }
  const known = hit.flatMap((w) => { const x = w.recovery?.[of === 'rto' ? 'rtoMin' : 'rpoMin']; return x ? [x] : [] }).sort((a, b) => b.max - a.max)[0]
  if (!known) return 'Not known'
  const open = hit.some((w) => w.recovery && (!w.recovery[of === 'rto' ? 'rtoMin' : 'rpoMin'] || (of === 'rto' && (w.recovery.atLeast || w.recovery.fits === false || !w.recovery.complete))))
  return open ? `${span(known)}, or ${of === 'rto' ? 'longer' : 'more'}` : known.max === 0 ? 'None' : span(known)
}
