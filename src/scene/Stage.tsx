import { useEffect, useMemo, useRef } from 'react'
import { Canvas, useThree } from '@react-three/fiber'
import { CameraControls, Environment, Lightformer } from '@react-three/drei'
import { NeutralToneMapping, Vector3 } from 'three'
import type { CableKind, Scene, SceneCable } from '@/engine/scene'
import { Cables } from './Cables'
import { Label, LabelLayer } from './Label'
import { Machine, RackFrame, type DeviceState } from './Machines'
import { useModelsMissing } from './ModelBoundary'
import { Packet, deviceCentre, type Leg } from './Packet'
import { Rooms } from './Room'

export type Focus =
  | { kind: 'all' }
  | { kind: 'site'; id: string }
  | { kind: 'rack'; id: string }
  | { kind: 'device'; id: string }
  | { kind: 'devices'; ids: string[] }

export interface StageProps {
  scene: Scene
  focus: Focus
  side: 'front' | 'rear'
  selected: string | null
  opened: string | null
  part: string | null
  kinds: readonly CableKind[]
  darkSites?: Set<string>
  states?: Map<string, DeviceState>
  litCables?: Set<string>
  deadCables?: Set<string>
  journey?: { leg: Leg | undefined; playing: boolean; color: string; carrying: boolean; follow: boolean; onDone: () => void }
  onSite?: (id: string) => void
  onRack?: (id: string) => void
  onDevice?: (id: string) => void
  onCable?: (c: SceneCable) => void
  onPart?: (id: string | null, component?: string, label?: string) => void
  onAway?: () => void
}

/** Where to stand for a given subject. Kept as plain geometry so every screen frames things the same way. */
function frame(scene: Scene, focus: Focus, side: 'front' | 'rear', opened: string | null): { points: Vector3[]; dir: Vector3 } {
  const points: Vector3[] = []
  const add = (p: Vector3, half: Vector3) => { for (let i = 0; i < 8; i++) points.push(new Vector3(p.x + (i & 1 ? 1 : -1) * half.x, p.y + (i & 2 ? 1 : -1) * half.y, p.z + (i & 4 ? 1 : -1) * half.z)) }
  const flip = side === 'rear' ? -1 : 1
  if (focus.kind === 'device') {
    const d = scene.devices.find((x) => x.deviceId === focus.id)
    if (d) {
      const f = new Vector3(Math.sin(d.rotationY), 0, Math.cos(d.rotationY))
      const c = deviceCentre(d)
      if (opened === d.deviceId) {
        if (d.rackId) c.addScaledVector(f, d.size[2] + 0.22)
        c.y += d.size[1] * 0.9
        const r = Math.max(d.size[0], d.size[2]) * (d.rackId ? 0.82 : 0.75)
        add(c, new Vector3(r, Math.max(d.size[1], 0.25), r))
        return { points, dir: f.clone().multiplyScalar(flip).add(new Vector3(f.z * 0.75, 0.72, -f.x * 0.75)) }
      }
      if (!d.rackId) {
        add(c, new Vector3(d.size[0] / 2, d.size[1] / 2, d.size[2] / 2).multiplyScalar(1.12))
        return { points, dir: f.multiplyScalar(flip).add(new Vector3(f.z * 0.5, 0.42, -f.x * 0.5)) }
      }
      const r = Math.max(d.size[0], d.size[1]) * 0.62
      add(c.addScaledVector(f, (d.size[2] / 2) * flip), new Vector3(r, d.size[1] * 0.7, r))
      return { points, dir: f.multiplyScalar(flip).add(new Vector3(f.z * 0.35, 0.22, -f.x * 0.35)) }
    }
  }
  if (focus.kind === 'rack') {
    const r = scene.racks.find((x) => x.rackId === focus.id)
    if (r) {
      const f = new Vector3(Math.sin(r.rotationY), 0, Math.cos(r.rotationY))
      const c = new Vector3(...r.position).addScaledVector(f, side === 'rear' ? -r.size[2] : 0)
      c.y += r.size[1] / 2
      add(c, new Vector3(0.42, r.size[1] / 2 + 0.06, 0.42))
      return { points, dir: f.multiplyScalar(flip).add(new Vector3(f.z * 0.28, 0.1, -f.x * 0.28)) }
    }
  }
  if (focus.kind === 'devices') {
    for (const id of focus.ids) { const d = scene.devices.find((x) => x.deviceId === id); if (d) add(deviceCentre(d), new Vector3(0.55, 0.45, 0.55)) }
    if (points.length) return { points, dir: new Vector3(0.3, 0.3, flip) }
  }
  for (const s of scene.sites) {
    if (focus.kind === 'site' && s.siteId !== focus.id) continue
    add(new Vector3(s.origin[0], s.origin[1] + 1.0, s.origin[2]), new Vector3(s.size[0] / 2 + 0.1, 1.0, s.size[2] / 2 + 0.6))
  }
  const several = focus.kind === 'all' && scene.sites.length > 1
  return { points, dir: several ? new Vector3(0.2, 0.62, flip) : new Vector3(0.5, 0.56, flip) }
}

/** The closest standing point, looking along `dir`, from which every point is still in the picture. */
export function fit(points: Vector3[], dir: Vector3, fov: number, aspect: number, margin = 1.06) {
  const back = dir.clone().normalize(), right = new Vector3(0, 1, 0).cross(back).normalize(), up = back.clone().cross(right)
  const tv = Math.tan(fov / 2) / margin, th = tv * aspect
  let l = -Infinity, r = -Infinity, t = -Infinity, b = -Infinity, near = -Infinity
  for (const p of points) {
    const x = p.dot(right), y = p.dot(up), z = p.dot(back)
    r = Math.max(r, x + z * th); l = Math.max(l, -x + z * th); t = Math.max(t, y + z * tv); b = Math.max(b, -y + z * tv); near = Math.max(near, z)
  }
  const z = Math.max((r + l) / (2 * th), (t + b) / (2 * tv), near + 0.4)
  const eye = right.clone().multiplyScalar((r - l) / 2).addScaledVector(up, (t - b) / 2).addScaledVector(back, z)
  const middle = points.reduce((s, p) => s + p.dot(back), 0) / points.length
  return { eye, target: eye.clone().addScaledVector(back, middle - z) }
}

function Rig({ scene, focus, side, opened }: { scene: Scene; focus: Focus; side: 'front' | 'rear'; opened: string | null }) {
  const ref = useRef<CameraControls>(null)
  const { size, camera } = useThree()
  const first = useRef(true)
  const aspect = size.width / Math.max(1, size.height)
  const key = JSON.stringify(focus) + side + (opened ?? '') + scene.sites.map((s) => s.origin.join()).join() + aspect.toFixed(1)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const { points, dir } = frame(scene, focus, side, opened)
    if (!points.length) return
    const { eye, target } = fit(points, dir, ('fov' in camera ? (camera.fov as number) : 32) * (Math.PI / 180), aspect)
    eye.y = Math.max(eye.y, 0.3)
    void c.setLookAt(...eye.toArray(), ...target.toArray(), !first.current && !matchMedia('(prefers-reduced-motion: reduce)').matches)
    first.current = false
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  // far enough back to see all of it, however many sites there are
  const reach = Math.max(90, 5 * Math.max(...scene.sites.map((s) => Math.hypot(s.origin[0], s.origin[2])), 0))
  return <CameraControls ref={ref} makeDefault maxPolarAngle={Math.PI / 2 - 0.03} minDistance={0.35} maxDistance={reach} smoothTime={0.32} draggingSmoothTime={0.09} />
}

function Lights() {
  return <>
    <Environment resolution={128} frames={1} environmentIntensity={0.85}>
      <color attach="background" args={['#dfe6e7']} />
      <Lightformer intensity={3.4} position={[0, 5, 0]} rotation-x={Math.PI / 2} scale={[9, 1.2, 1]} />
      <Lightformer intensity={2.4} position={[0, 5, 4]} rotation-x={Math.PI / 2} scale={[9, 0.8, 1]} />
      <Lightformer intensity={2} position={[-6, 2.5, 2]} rotation-y={Math.PI / 2} scale={[6, 2, 1]} />
      <Lightformer intensity={1.4} position={[6, 2, 3]} rotation-y={-Math.PI / 2} scale={[5, 2, 1]} />
    </Environment>
    <ambientLight intensity={0.35} />
  </>
}
function Sun({ scene }: { scene: Scene }) {
  const w = useMemo(() => {
    const xs = scene.sites.flatMap((s) => [s.origin[0] - s.size[0] / 2, s.origin[0] + s.size[0] / 2]), zs = scene.sites.flatMap((s) => [s.origin[2] - s.size[2] / 2, s.origin[2] + s.size[2] / 2])
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2
    return { cx, cz, r: Math.max(Math.max(...xs) - cx, Math.max(...zs) - cz, 3) + 1 }
  }, [scene])
  const target = useMemo(() => new Vector3(w.cx, 0, w.cz), [w])
  return <directionalLight position={[w.cx + w.r * 0.35, w.r * 1.5 + 4, w.cz + w.r * 0.9]} intensity={1.9} castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004} shadow-normalBias={0.02} shadow-radius={5}
    onUpdate={(l) => { l.target.position.copy(target); l.target.updateMatrixWorld() }}>
    <orthographicCamera attach="shadow-camera" args={[-w.r, w.r, w.r, -w.r, 0.1, w.r * 4 + 12]} />
  </directionalLight>
}

const NONE = new Set<string>()

export function Stage(p: StageProps) {
  const { scene, focus, selected, opened, darkSites = NONE, states } = p
  const nearRack = focus.kind === 'rack' ? focus.id : focus.kind === 'device' ? scene.devices.find((d) => d.deviceId === focus.id)?.rackId : undefined
  const close = focus.kind === 'rack' || focus.kind === 'device'
  const crowd = focus.kind === 'all' && scene.sites.length > 5 // so many rooms that only their names fit
  const racks = useMemo(() => new Map(scene.racks.map((r) => [r.rackId, r])), [scene])
  const { missing } = useModelsMissing()
  return (
    <>{missing && <p role="status" className="plain-models">Machines are drawn as plain shapes, because their detailed models could not be loaded here.</p>}
    <Canvas shadows="soft" dpr={[1, 2]} camera={{ fov: 32, near: 0.05, far: 3000, position: [6, 5, 9] }} frameloop="demand"
      gl={{ antialias: true, toneMapping: NeutralToneMapping, toneMappingExposure: 1.02, powerPreference: 'high-performance' }} onPointerMissed={(e) => { if (e.type === 'click') p.onAway?.() }}>
      <color attach="background" args={['#e6ebeb']} />
      <Lights />
      <Sun scene={scene} />
      <Rig scene={scene} focus={focus} side={p.side} opened={opened} />
      <Rooms scene={scene} dark={darkSites} walls={p.side === 'front'} showLabels={!close && focus.kind !== 'devices'} brief={crowd} onPickSite={p.onSite} />
      {scene.racks.map((r) => <RackFrame key={r.rackId} r={r} dark={darkSites.has(r.siteId)} selected={selected === r.rackId} glass={focus.kind === 'devices' || !!opened} showName={!opened && focus.kind !== 'device' && !crowd} rear={p.side === 'rear'} onPick={p.onRack} />)}
      {scene.devices.map((d) => {
        const hidden = opened && opened !== d.deviceId && !!d.rackId && d.rackId === nearRack && racks.has(d.rackId)
        const state = states?.get(d.deviceId) ?? (darkSites.has(d.siteId) ? 'faded' : 'normal')
        return <Machine key={d.deviceId} d={d} dark={darkSites.has(d.siteId)} near={!!d.rackId && d.rackId === nearRack && !hidden} state={darkSites.has(d.siteId) && state === 'faded' ? 'normal' : state} selected={selected === d.deviceId}
          open={opened === d.deviceId} slideOut={opened === d.deviceId && !!d.rackId} part={p.part} onPick={p.onDevice} onPart={p.onPart} />
      })}
      {!opened && <Cables cables={scene.cables} kinds={p.kinds} radius={close ? 0.0042 : 0.011} lit={p.litCables} dead={p.deadCables} onPick={p.onCable} />}
      {focus.kind === 'devices' && scene.devices.filter((d) => focus.ids.includes(d.deviceId)).map((d) => <group key={d.deviceId} position={d.position} rotation-y={d.rotationY}><Label position={p.side === 'rear' ? [d.size[0] / 2 - 0.01, d.size[1] / 2, -d.size[2] - 0.02] : [-d.size[0] / 2 + 0.01, d.size[1] / 2, 0.02]} align="left" priority={5} className="name-tag" text={d.name} /></group>)}
      <LabelLayer />
      {p.journey && <Packet scene={scene} seconds={1.6} {...p.journey} />}
    </Canvas></>
  )
}
