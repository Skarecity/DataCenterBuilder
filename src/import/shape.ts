import { z } from 'zod'
import { Environment } from '@/model/environment'

/** The environment's shape as plain data, taken from the schema itself so the two cannot drift apart. */
export interface Shape {
  type?: string | string[]; enum?: unknown[]; const?: unknown; properties?: Record<string, Shape>; required?: string[]; items?: Shape
  minimum?: number; maximum?: number; exclusiveMinimum?: number; minItems?: number; minLength?: number; default?: unknown
}
let made: Shape | undefined
export const shape = (): Shape => (made ??= z.toJSONSchema(Environment, { io: 'input' }) as Shape)

/** `{ id: string, role: "production" | "dr", location?: string }`: the short form used in the instructions for an assistant. */
export function written(s: Shape, depth = 0): string {
  if (s.const !== undefined) return JSON.stringify(s.const)
  if (s.enum) return s.enum.map((x) => JSON.stringify(x)).join(' | ')
  if (s.type === 'array') { const inner = written(s.items ?? {}, depth + 1); return s.items?.type === 'object' || !/[|]/.test(inner) ? `${inner}[]` : `(${inner})[]` }
  if (s.properties) return `{ ${Object.entries(s.properties).map(([k, v]) => `${k}${s.required?.includes(k) ? '' : '?'}: ${written(v, depth + 1)}`).join(', ')} }`
  return s.type === 'integer' ? 'whole number' : String(s.type ?? 'any')
}
