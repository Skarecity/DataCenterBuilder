import { useEffect, useMemo } from 'react'
import type { ThreeEvent } from '@react-three/fiber'
import { BufferGeometry, Color, TubeGeometry } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { CableKind, SceneCable } from '@/engine/scene'
import { CABLES } from './palette'
import { Polyline, roundPath } from './path'

interface Props {
  cables: SceneCable[]
  kinds: readonly CableKind[]
  radius: number
  lit?: Set<string> // cable ids that stay bright while the rest fade
  dead?: Set<string>
  onPick?: (cable: SceneCable) => void
}

function build(list: SceneCable[], radius: number) {
  const geos: BufferGeometry[] = [], ends: number[] = []
  let total = 0
  for (const c of list) {
    const pts = roundPath(c.points)
    if (pts.length < 2) continue
    const g = new TubeGeometry(new Polyline(pts), Math.min(pts.length * 2, 160), radius, 6)
    geos.push(g); total += g.getIndex()!.count / 3; ends.push(total)
  }
  return geos.length ? { geometry: mergeGeometries(geos, false)!, ends } : null
}

function Strands({ list, kind, radius, opacity, dead, onPick }: { list: SceneCable[]; kind: CableKind; radius: number; opacity: number; dead?: boolean; onPick?: Props['onPick'] }) {
  const made = useMemo(() => build(list, radius), [list, radius])
  useEffect(() => () => made?.geometry.dispose(), [made])
  const color = useMemo(() => (dead ? new Color('#596267') : new Color(CABLES[kind].color)), [dead, kind])
  if (!made) return null
  const pick = (e: ThreeEvent<MouseEvent>) => {
    if (!onPick || e.faceIndex == null || e.delta > 4) return
    e.stopPropagation()
    const c = list[made.ends.findIndex((end) => e.faceIndex! < end)]
    if (c) onPick(c)
  }
  return (
    <mesh geometry={made.geometry} onClick={pick}>
      <meshStandardMaterial color={color} roughness={0.55} metalness={0} transparent={opacity < 1} opacity={opacity} depthWrite={opacity === 1} />
    </mesh>
  )
}

export function Cables({ cables, kinds, radius, lit, dead, onPick }: Props) {
  const groups = useMemo(() => {
    const m = new Map<string, { kind: CableKind; state: 'on' | 'faded' | 'dead'; list: SceneCable[] }>()
    for (const c of cables) {
      if (!kinds.includes(c.kind) && !lit?.has(c.id)) continue
      const state = dead?.has(c.id) ? 'dead' : lit && !lit.has(c.id) ? 'faded' : 'on'
      const k = `${c.kind}/${state}`
      const g = m.get(k) ?? { kind: c.kind, state, list: [] }
      g.list.push(c); m.set(k, g)
    }
    return [...m.entries()]
  }, [cables, kinds, lit, dead])
  return <>{groups.map(([k, g]) => <Strands key={k} list={g.list} kind={g.kind} radius={radius} opacity={g.state === 'on' ? 1 : g.state === 'dead' ? 0.35 : 0.14} dead={g.state === 'dead'} onPick={onPick} />)}</>
}
