import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Edges } from '@react-three/drei'
import { Group, Mesh, Vector3 } from 'three'
import type { Scene, SceneCable, SceneDevice } from '@/engine/scene'
import { Polyline, roundPath } from './path'

const STILL = matchMedia('(prefers-reduced-motion: reduce)')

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
  const t = useRef(0), last = useRef<Leg | undefined>(undefined), done = useRef(false), moving = useRef(true), was = useRef(playing)
  const curve = useMemo(() => legCurve(scene, leg), [scene, leg])
  const device = useMemo(() => (leg?.kind === 'device' ? scene.devices.find((d) => d.deviceId === leg.deviceId) : undefined), [scene, leg])
  /** The machine doing the work now, or the two ends of the cable being crossed. */
  const lit = useMemo(() => {
    if (device) return [device]
    const c = leg?.kind === 'cable' ? scene.cables.find((x) => x.id === leg.cableId) : undefined
    return c ? scene.devices.filter((d) => d.deviceId === c.fromDeviceId || d.deviceId === c.toDeviceId) : []
  }, [scene, leg, device])
  const { invalidate, controls } = useThree()
  const tmp = useMemo(() => new Vector3(), [])
  useEffect(() => invalidate(), [leg, playing, follow, invalidate])
  useFrame((_, dt) => {
    if (last.current !== leg) { last.current = leg; t.current = 0; done.current = false; moving.current = true } // a step taken by hand still shows its movement
    if (was.current !== playing) { was.current = playing; moving.current = playing }
    if (!leg || !group.current) return
    if (moving.current && t.current < 1) t.current = Math.min(1, t.current + Math.min(dt, 0.1) / seconds)
    if (curve) curve.getPoint(t.current, tmp); else if (device) deviceCentre(device, tmp)
    group.current.position.copy(tmp)
    if (moving.current && !STILL.matches) group.current.rotation.y += dt * 1.5
    if (ring.current && device) { const s = 1 + 0.03 * Math.sin(t.current * Math.PI * 6); ring.current.scale.setScalar(s) }
    if (follow && curve) (controls as unknown as { moveTo?: (x: number, y: number, z: number, smooth: boolean) => void } | null)?.moveTo?.(tmp.x, tmp.y, tmp.z, true)
    if (t.current >= 1 && !done.current && playing) { done.current = true; onDone() }
    if (t.current >= 1 && !playing) moving.current = false
    if (moving.current || playing) invalidate() // paused, there is nothing to draw again
  })
  if (!leg) return null
  return <>
    <group ref={group}>
      {carrying ? <mesh renderOrder={5}><boxGeometry args={[0.075, 0.075, 0.075]} /><meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.8} depthTest={!device} /></mesh>
        : <mesh renderOrder={5}><sphereGeometry args={[0.042, 20, 14]} /><meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.8} depthTest={!device} /></mesh>}
      <pointLight color={color} intensity={0.6} distance={1.4} />
    </group>
    {lit.map((d) => <group key={d.deviceId} position={d.position} rotation-y={d.rotationY}><mesh ref={device ? ring : undefined} position={[0, d.size[1] / 2, -d.size[2] / 2]} raycast={() => null} renderOrder={4}><boxGeometry args={[d.size[0] + 0.02, d.size[1] + 0.02, d.size[2] + 0.02]} /><meshBasicMaterial color={color} transparent opacity={device ? 0.2 : 0.07} depthWrite={false} /><Edges lineWidth={device ? 3.5 : 1.5} color={color} /></mesh></group>)}
  </>
}
