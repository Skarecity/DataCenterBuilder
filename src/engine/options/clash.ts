import type { Environment } from '@/model/environment'
import type { Option } from './types'

/** Two chosen changes that disagree about one machine. The proposal can hold only one successor for it. */
export interface Clash { optionId: string; deviceId: string; name: string; /** What this change asks for on its own. */ wanted: string; /** What the proposal holds. Missing when the machine is gone. */ got?: string; /** The other change. */ byId?: string }

export function clashes(env: Environment, used: Option[], result: Environment): Clash[] {
  if (used.length < 2) return []
  const products = (e: Environment) => new Map(e.devices.map((d) => [d.id, d.productId])), end = products(result), alone = used.map((o) => ({ o, after: products(o.apply(env)) }))
  return env.devices.flatMap((d) => {
    const asks = alone.filter((x) => x.after.get(d.id) !== d.productId)
    if (asks.length < 2) return []
    return asks.flatMap(({ o, after }): Clash[] => {
      const wanted = after.get(d.id), got = end.get(d.id)
      if (!wanted || wanted === got) return []
      return [{ optionId: o.id, deviceId: d.id, name: d.name, wanted, got, byId: asks.find((x) => x.o !== o && x.after.get(d.id) === got)?.o.id }]
    })
  })
}
