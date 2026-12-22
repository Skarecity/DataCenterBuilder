import { useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Edges } from '@react-three/drei'
import { Group, Mesh, Vector3 } from 'three'
import type { Scene, SceneCable, SceneDevice } from '@/engine/scene'
import { Polyline, roundPath } from './path'

/** One stage of a journey: along a cable, or inside a machine. */
export type Leg = { kind: 'cable'; cableId: string; fromDeviceId: string } | { kind: 'device'; deviceId: string }

export const deviceCentre = (d: SceneDevice, out = new Vector3()) =>
  out.set(d.position[0] - Math.sin(d.rotationY) * (d.size[2] / 2), d.position[1] + d.size[1] / 2, d.position[2] - Math.cos(d.rotationY) * (d.size[2] / 2))

export function legCurve(scene: Scene, leg: Leg | undefined): Polyline | null {
  if (leg?.kind !== 'cable') return null
  const c = scene.cables.find((x) => x.id === leg.cableId)
  return c ? cableCurve(c, leg.fromDeviceId) : null
}
export function cableCurve(c: SceneCable, fromDeviceId: string) {
  const pts = roundPath(c.points)
  return new Polyline(c.fromDeviceId === fromDeviceId ? pts : pts.reverse())
}

interface Props { scene: Scene; leg: Leg | undefined; playing: boolean; seconds: number; color: string; carrying: boolean; follow: boolean; onDone: () => void }

/** The thing being followed. A small sphere is a request; a cube is a block of data. */
export function Packet({ scene, leg, playing, seconds, color, carrying, follow, onDone }: Props) {
  const group = useRef<Group>(null), ring = useRef<Mesh>(null)
  const t = useRef(0), last = useRef<Leg | undefined>(undefined), done = useRef(false)
  const curve = useMemo(() => legCurve(scene, leg), [scene, leg])
  const device = useMemo(() => (leg?.kind === 'device' ? scene.devices.find((d) => d.deviceId === leg.deviceId) : undefined), [scene, leg])
  const { invalidate, controls } = useThree()
  const tmp = useMemo(() => new Vector3(), [])
  useFrame((_, dt) => {
    if (last.current !== leg) { last.current = leg; t.current = 0; done.current = false }
    if (!leg || !group.current) return
    if (playing && t.current < 1) t.current = Math.min(1, t.current + Math.min(dt, 0.1) / seconds)
    if (curve) curve.getPoint(t.current, tmp); else if (device) deviceCentre(device, tmp)
    group.current.position.copy(tmp)
    group.current.rotation.y += dt * 1.5
    if (ring.current && device) { const s = 1 + 0.03 * Math.sin(t.current * Math.PI * 6); ring.current.scale.setScalar(s) }
    if (follow && curve) (controls as unknown as { moveTo?: (x: number, y: number, z: number, smooth: boolean) => void } | null)?.moveTo?.(tmp.x, tmp.y, tmp.z, true)
    if (t.current >= 1 && !done.current && playing) { done.current = true; onDone() }
    invalidate()
  })
  if (!leg) return null
  return <>
    <group ref={group}>
      {carrying ? <mesh renderOrder={5}><boxGeometry args={[0.075, 0.075, 0.075]} /><meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.8} depthTest={!device} /></mesh>
        : <mesh renderOrder={5}><sphereGeometry args={[0.042, 20, 14]} /><meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.8} depthTest={!device} /></mesh>}
      <pointLight color={color} intensity={0.6} distance={1.4} />
    </group>
    {device && <group position={device.position} rotation-y={device.rotationY}><mesh ref={ring} position={[0, device.size[1] / 2, -device.size[2] / 2]} raycast={() => null}><boxGeometry args={[device.size[0] + 0.02, device.size[1] + 0.02, device.size[2] + 0.02]} /><meshBasicMaterial color={color} transparent opacity={0.16} depthWrite={false} /><Edges lineWidth={3} color={color} /></mesh></group>}
  </>
}
