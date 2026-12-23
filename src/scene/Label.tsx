import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Group, Vector3 } from 'three'

/**
 * Text pinned to a point in the room. The labels share one layer, and when two would collide only the more
 * important one is shown, so a busy hall never turns into a pile of overlapping names.
 */
interface Entry { el: HTMLDivElement; anchor: Group; priority: number; align: 'center' | 'left'; w: number; h: number; at: Vector3; nudge: boolean }
const layers = new WeakMap<HTMLElement, Set<Entry>>()

interface Props { position?: [number, number, number]; className: string; text: string; note?: string; priority?: number; align?: 'center' | 'left'; anchor?: React.RefObject<Group | null>; nudge?: boolean }

export function Label({ position, className, text, note, priority = 1, align = 'center', anchor, nudge = false }: Props) {
  const own = useRef<Group>(null)
  const { gl, invalidate } = useThree()
  const host = gl.domElement.parentElement!
  const el = useMemo(() => {
    const d = document.createElement('div')
    d.className = `pin ${className}`
    const b = document.createElement('b'); b.textContent = text; d.append(b)
    if (note) { const s = document.createElement('span'); s.textContent = note; d.append(s) }
    return d
  }, [className, text, note])
  useEffect(() => {
    const at = anchor?.current ?? own.current
    if (!at) return
    host.append(el)
    const set = layers.get(host) ?? new Set<Entry>()
    layers.set(host, set)
    const entry: Entry = { el, anchor: at, priority, align, w: el.offsetWidth, h: el.offsetHeight, at: new Vector3(), nudge }
    set.add(entry); invalidate()
    void document.fonts?.ready.then(() => { entry.w = el.offsetWidth; entry.h = el.offsetHeight; invalidate() })
    return () => { set.delete(entry); el.remove(); invalidate() }
  }, [el, host, priority, align, anchor, nudge, invalidate])
  return anchor ? null : <group ref={own} position={position} />
}

/** Mount once per canvas: places every label after the camera has moved. */
export function LabelLayer() {
  const { gl, camera, size } = useThree()
  useFrame(() => {
    const set = layers.get(gl.domElement.parentElement!)
    if (!set?.size) return
    camera.updateMatrixWorld()
    const all = [...set]
    for (const e of all) { e.anchor.getWorldPosition(e.at); e.at.project(camera) }
    all.sort((a, b) => b.priority - a.priority || a.at.z - b.at.z)
    const taken: [number, number, number, number][] = []
    for (const e of all) {
      const px = ((e.at.x + 1) / 2) * size.width, free = px - (e.align === 'center' ? e.w / 2 : 0)
      // a name whose place is in view is moved in from the edge instead of being cut
      const x = px >= 0 && px <= size.width ? Math.max(8, Math.min(free, size.width - e.w - 8)) : free, y0 = ((1 - e.at.y) / 2) * size.height - e.h / 2
      const off = e.at.z > 1 || x > size.width || y0 > size.height || x + e.w < 0 || y0 + e.h < 0
      const clear = (y: number) => !taken.some(([a, b, c, d]) => x < c + 4 && x + e.w > a - 4 && y < d + 2 && y + e.h > b - 2)
      const y = (e.nudge ? [0, -1, 1, -2] : [0]).map((n) => y0 + n * (e.h + 3)).find(clear) ?? y0
      const clash = !off && !clear(y)
      e.el.style.visibility = off || clash ? 'hidden' : 'visible'
      if (off || clash) continue
      e.el.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`
      taken.push([x, y, x + e.w, y + e.h])
    }
  })
  return null
}
