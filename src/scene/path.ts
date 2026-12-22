import { Curve, Vector3 } from 'three'
import type { Vec3 } from '@/engine/scene'

/** Rounds the corners of a cable route the way a real cable bends. */
export function roundPath(points: Vec3[], radius = 0.07, segments = 5): Vector3[] {
  const p = points.map((v) => new Vector3(...v)).filter((v, i, a) => i === 0 || v.distanceToSquared(a[i - 1]!) > 1e-8)
  if (p.length < 3) return p
  const out: Vector3[] = [p[0]!]
  for (let i = 1; i < p.length - 1; i++) {
    const prev = p[i - 1]!, at = p[i]!, next = p[i + 1]!
    const a = prev.clone().sub(at), b = next.clone().sub(at)
    const r = Math.min(radius, a.length() / 2, b.length() / 2)
    a.setLength(r).add(at); b.setLength(r).add(at)
    for (let s = 0; s <= segments; s++) {
      const t = s / segments, u = 1 - t
      out.push(new Vector3().addScaledVector(a, u * u).addScaledVector(at, 2 * u * t).addScaledVector(b, t * t))
    }
  }
  out.push(p[p.length - 1]!)
  return out
}

/** Straight segments travelled at constant speed. */
export class Polyline extends Curve<Vector3> {
  readonly length: number
  private readonly at: number[] = [0]
  constructor(readonly pts: Vector3[]) {
    super()
    for (let i = 1; i < pts.length; i++) this.at.push(this.at[i - 1]! + pts[i]!.distanceTo(pts[i - 1]!))
    this.length = this.at[this.at.length - 1] ?? 0
  }
  override getPoint(t: number, target = new Vector3()): Vector3 {
    const { pts, at } = this
    if (pts.length === 1 || this.length === 0) return target.copy(pts[0]!)
    const d = Math.min(Math.max(t, 0), 1) * this.length
    let i = 1
    while (i < at.length - 1 && at[i]! < d) i++
    const seg = at[i]! - at[i - 1]! || 1
    return target.lerpVectors(pts[i - 1]!, pts[i]!, (d - at[i - 1]!) / seg)
  }
  override getPointAt(t: number, target?: Vector3): Vector3 { return this.getPoint(t, target) }
}
