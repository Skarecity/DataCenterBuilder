import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { Edges, useTexture } from '@react-three/drei'
import { Color, Group, Mesh, MeshStandardMaterial, SRGBColorSpace, Vector3 } from 'three'
import type { SceneDevice, SceneRack } from '@/engine/scene'
import { Label } from './Label'
import { ModelBoundary } from './ModelBoundary'
import { Shade } from './Room'
import { faceUrl, useClosedModel, useOpenModel, type OpenPart } from './useModel'

export type DeviceState = 'normal' | 'failed' | 'affected' | 'new' | 'removed' | 'faded'
export const STATE_COLOR: Record<Exclude<DeviceState, 'normal'>, string> = { failed: '#d5281b', affected: '#e08a00', new: '#00a5b0', removed: '#7d8b91', faded: '#e9eded' }
const SELECT = '#101617'
const ease = (t: number) => 1 - Math.pow(1 - t, 3)

function Shell({ size, color, opacity = 0.95 }: { size: [number, number, number]; color: string; opacity?: number }) {
  return <mesh position={[0, size[1] / 2, -size[2] / 2]}><boxGeometry args={size} /><meshStandardMaterial color={color} roughness={0.6} metalness={0.3} transparent={opacity < 1} opacity={opacity} /></mesh>
}

/** Far away: a box wearing photographs of its own front and rear. */
function Faced({ d }: { d: SceneDevice }) {
  const [front, rear] = useTexture([faceUrl(d.model, 'front'), faceUrl(d.model, 'rear')], (t) => { for (const x of Array.isArray(t) ? t : [t]) { x.colorSpace = SRGBColorSpace; x.anisotropy = 8 } })
  const [w, h, depth] = d.size
  return <>
    <mesh position={[0, h / 2, -depth / 2]} castShadow><boxGeometry args={[w * 0.93, h * 0.985, depth * 0.995]} /><meshStandardMaterial color="#2a3134" roughness={0.6} metalness={0.4} /></mesh>
    <mesh position={[0, h / 2, 0.001]}><planeGeometry args={[w, h]} /><meshStandardMaterial map={front} transparent roughness={0.5} metalness={0.1} /></mesh>
    <mesh position={[0, h / 2, -depth - 0.001]} rotation-y={Math.PI}><planeGeometry args={[w, h]} /><meshStandardMaterial map={rear} transparent roughness={0.5} metalness={0.1} /></mesh>
  </>
}

function Closed({ model }: { model: string }) {
  const parts = useClosedModel(model)
  return <>{parts.map((p, i) => <mesh key={i} geometry={p.geometry} material={p.material} castShadow receiveShadow />)}</>
}

interface OpenProps { model: string; amount: number; part: string | null; onPart: (id: string | null, component?: string, label?: string) => void }

/** The machine opened up. Parts glide out along their own service direction. */
function Opened({ model, amount, part, onPart }: OpenProps) {
  const { root, parts } = useOpenModel(model)
  const { invalidate } = useThree()
  const at = useRef(0)
  const [hover, setHover] = useState<OpenPart | null>(null)
  const world = useMemo(() => new Vector3(), [])
  useFrame((_, dt) => {
    const goal = amount
    if (Math.abs(at.current - goal) < 0.0005) return
    at.current += (goal - at.current) * Math.min(1, dt * 5)
    const t = ease(Math.min(1, at.current))
    for (const p of parts) p.node.position.set(p.home[0] + p.explode[0] * t, p.home[1] + p.explode[1] * t, p.home[2] + p.explode[2] * t)
    invalidate()
  })
  useEffect(() => { // tint the chosen part and its siblings of the same kind
    const chosen = parts.find((p) => p.id === part)
    const undo: (() => void)[] = []
    for (const p of parts) {
      const strength = p.id === part || p.id === hover?.id ? 0.55 : chosen && p.component === chosen.component ? 0.2 : 0
      if (!strength) continue
      p.node.traverse((o) => {
        const m = o as Mesh
        if (!m.isMesh) return
        const old = m.material as MeshStandardMaterial
        const lit = old.clone(); lit.emissive = new Color('#00a5b0'); lit.emissiveIntensity = strength; lit.emissiveMap = null
        m.material = lit; undo.push(() => { m.material = old; lit.dispose() })
      })
    }
    invalidate()
    return () => undo.forEach((f) => f())
  }, [parts, part, hover, invalidate])
  const find = (e: ThreeEvent<PointerEvent | MouseEvent>) => parts.find((p) => p.id === e.object.userData.partId)
  const shown = hover ?? parts.find((p) => p.id === part), guides = useMemo(() => guideParts(parts), [parts])
  if (shown) shown.node.getWorldPosition(world)
  return <>
    <primitive object={root}
      onPointerMove={(e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); const p = find(e) ?? null; if (p !== hover) setHover(p) }}
      onPointerOut={() => setHover(null)}
      onClick={(e: ThreeEvent<MouseEvent>) => { if (e.delta > 4) return; e.stopPropagation(); const p = find(e); onPart(p ? p.id : null, p?.component, p?.label) }} />
    {amount > 0 && guides.map((g) => g.part !== shown && <PartTag key={`kind-${g.part.id}`} part={g.part} text={g.name} quiet />)}
    {shown && <PartTag key={shown.id} part={shown} />}
  </>
}
/** What to call each kind of part when the whole machine is laid out. */
const KIND_NAMES: Record<string, string> = {
  processor: 'Processors', memory: 'Memory', drive: 'Drives', fan: 'Fans', psu: 'Power supplies', adapter: 'Adapters', controller: 'Controller', battery: 'Batteries',
  asic: 'Switching chip', optics: 'Ports', management: 'Management', robotics: 'Robot', 'tape-drive': 'Tape drives', 'tape-media': 'Cartridges', accelerator: 'Accelerators', cooling: 'Cooling', expansion: 'Expansion',
}
/** One part of each kind carries its name: the middle one, so the name sits over the group. */
const guideParts = (parts: OpenPart[]) => Object.entries(KIND_NAMES).flatMap(([kind, name]) => { const of = parts.filter((p) => p.component === kind); return of.length ? [{ part: of[Math.floor((of.length - 1) / 2)]!, name: of.length === 1 && name.endsWith('s') && kind !== 'processor' ? of[0]!.label : name }] : [] })

function PartTag({ part, text, quiet }: { part: OpenPart; text?: string; quiet?: boolean }) {
  const ref = useRef<Group>(null)
  const { size, center } = useMemo(() => {
    const m = part.node as Mesh; const c = new Vector3(), s = new Vector3()
    m.traverse((o) => { const g = (o as Mesh).geometry; if (g) { g.computeBoundingBox(); g.boundingBox!.getCenter(c); g.boundingBox!.getSize(s) } })
    return { size: s, center: c }
  }, [part])
  useFrame(() => ref.current?.position.set(part.node.position.x + center.x, part.node.position.y + center.y + size.y / 2 + 0.02, part.node.position.z + center.z))
  return <><group ref={ref} /><Label anchor={ref} nudge={quiet} priority={quiet ? 4 : 9} className={quiet ? 'part-tag quiet' : 'part-tag'} text={text ?? part.label} /></>
}

export interface MachineProps {
  d: SceneDevice
  near: boolean
  dark?: boolean
  state: DeviceState
  selected: boolean
  open: boolean
  slideOut: boolean
  part: string | null
  onPick?: (id: string) => void
  onPart?: OpenProps['onPart']
}

export function Machine({ d, near, dark, state, selected, open, slideOut, part, onPick, onPart }: MachineProps) {
  const group = useRef<Group>(null)
  const { invalidate } = useThree()
  const slide = useRef(0)
  const wantSlide = slideOut ? d.size[2] + 0.22 : 0
  useFrame((_, dt) => {
    if (!group.current || Math.abs(slide.current - wantSlide) < 0.0005) return
    slide.current += (wantSlide - slide.current) * Math.min(1, dt * 4)
    if (Math.abs(slide.current - wantSlide) < 0.0005) slide.current = wantSlide
    group.current.position.set(d.position[0] + Math.sin(d.rotationY) * slide.current, d.position[1], d.position[2] + Math.cos(d.rotationY) * slide.current)
    invalidate()
  })
  const [w, h, depth] = d.size
  const stand = <Shell size={[w, h, depth]} color="#343c40" />
  const detailed = near || open || !d.rackId
  return (
    <group ref={group} position={d.position} rotation-y={d.rotationY} onClick={open ? undefined : (e) => { if (e.delta > 4) return; e.stopPropagation(); onPick?.(d.deviceId) }}>
      <ModelBoundary key={`${d.model}/${open}/${detailed}`} fallback={stand}>
        {open && onPart ? <Opened model={d.model} amount={1} part={part} onPart={onPart} /> : detailed ? <Closed model={d.model} /> : <Faced d={d} />}
      </ModelBoundary>
      {dark && <Shade size={[w, h, depth]} at={[0, h / 2, -depth / 2]} />}
      {!open && (state !== 'normal' || selected) && (
        <mesh position={[0, h / 2, -depth / 2]} raycast={() => null} scale={1.012} renderOrder={8}>
          <boxGeometry args={[w, h, depth]} />
          <meshBasicMaterial color={state === 'normal' ? '#ffffff' : STATE_COLOR[state]} transparent opacity={state === 'normal' ? 0 : state === 'faded' ? 0.72 : state === 'failed' ? 0.5 : 0.26} depthWrite={false} />
          {state !== 'faded' && <Edges lineWidth={selected ? 3 : 2} color={state === 'normal' ? SELECT : STATE_COLOR[state]} />}
        </mesh>
      )}
    </group>
  )
}

/** Frame, rails and side panels. The door is left open so the client sees their own equipment. */
export function RackFrame({ r, dark, selected, glass, onPick, showName, rear }: { r: SceneRack; dark: boolean; rear?: boolean; selected: boolean; glass?: boolean; showName: boolean; onPick?: (id: string) => void }) {
  const [w, h, d] = r.size
  const post = 0.045, c = dark ? '#1a1f21' : '#20272a'
  const pick = (e: ThreeEvent<MouseEvent>) => { if (e.delta > 4 || !onPick) return; e.stopPropagation(); onPick(r.rackId) }
  return (
    <group position={r.position} rotation-y={r.rotationY} onClick={pick}>
      {[[-1, 0], [1, 0], [-1, 1], [1, 1]].map(([x, z], i) => <mesh key={i} position={[(x! * (w - post)) / 2, h / 2, z ? -d + post / 2 : -post / 2]} castShadow><boxGeometry args={[post, h, post]} /><meshStandardMaterial color={c} roughness={0.5} metalness={0.5} /></mesh>)}
      {[0.025, h - 0.015].map((y) => <mesh key={y} position={[0, y, -d / 2]} castShadow receiveShadow><boxGeometry args={[w, y < 0.1 ? 0.05 : 0.03, d]} /><meshStandardMaterial color={c} roughness={0.5} metalness={0.5} /></mesh>)}
      {[-1, 1].map((s) => <mesh key={s} position={[(s * (w - 0.004)) / 2, h / 2, -d / 2]} castShadow={!glass}><boxGeometry args={[0.004, h - 0.08, d - post * 2]} /><meshStandardMaterial key={glass ? 'glass' : 'steel'} color={c} roughness={0.55} metalness={0.4} transparent={glass} opacity={glass ? 0.1 : 1} depthWrite={!glass} /></mesh>)}
      {selected && <mesh position={[0, h / 2, -d / 2]} raycast={() => null}><boxGeometry args={[w + 0.01, h + 0.01, d + 0.01]} /><meshBasicMaterial transparent opacity={0} depthWrite={false} /><Edges lineWidth={2.5} color={SELECT} /></mesh>}
      {showName && <Label position={[0, h + 0.06, rear ? -d : 0]} className="rack-tag" text={r.name} />}
    </group>
  )
}
