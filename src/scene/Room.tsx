import { useMemo } from 'react'
import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three'
import type { Scene, SceneFurniture, SceneSite } from '@/engine/scene'
import { useClosedModel } from './useModel'
import { ModelBoundary } from './ModelBoundary'
import { Label } from './Label'

/** Raised-floor tiles: 600 mm, thin dark seams, slight variation so the floor does not look printed. */
function tileTexture(dark: boolean) {
  const n = 4, px = 128
  const c = document.createElement('canvas'); c.width = c.height = n * px
  const g = c.getContext('2d')!
  for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) {
    const v = ((x * 7 + y * 13) % 5) - 2
    const base = dark ? 38 : 214
    g.fillStyle = `rgb(${base + v},${base + v + 3},${base + v + 3})`
    g.fillRect(x * px, y * px, px, px)
    g.strokeStyle = dark ? '#15191b' : '#b4bdbf'; g.lineWidth = 2
    g.strokeRect(x * px + 1, y * px + 1, px - 2, px - 2)
  }
  const t = new CanvasTexture(c); t.wrapS = t.wrapT = RepeatWrapping; t.colorSpace = SRGBColorSpace; t.anisotropy = 8
  return t
}

/** Lights out: a shade that hugs one object, so the surviving site stays bright. */
export function Shade({ size, at }: { size: [number, number, number]; at: [number, number, number] }) {
  return <mesh position={at} scale={1.006} renderOrder={7} raycast={() => null}><boxGeometry args={size} /><meshBasicMaterial color="#06080a" transparent opacity={0.66} depthWrite={false} /></mesh>
}

function Unit({ item, dark }: { item: SceneFurniture; dark: boolean }) {
  const key = { crac: 'crac', ups: 'ups', 'pdu-floor': 'floor-pdu', generator: 'generator' }[item.kind as string]
  const [w, h, d] = item.size
  return <>
    {key ? <ModelBoundary fallback={<Block item={item} />}><Placed item={item} model={key} /></ModelBoundary> : <Block item={item} />}
    {dark && key && <group position={item.position} rotation-y={item.rotationY}><Shade size={[w, h, d]} at={[0, h / 2, -d / 2]} /></group>}
  </>
}
function Placed({ item, model }: { item: SceneFurniture; model: string }) {
  const parts = useClosedModel(model)
  return <group position={item.position} rotation-y={item.rotationY}>{parts.map((p, i) => <mesh key={i} geometry={p.geometry} material={p.material} castShadow receiveShadow />)}</group>
}
function Block({ item }: { item: SceneFurniture }) {
  const [w, h, d] = item.size
  const color = item.kind === 'tray' ? '#9aa5a9' : item.kind === 'carrier-panel' ? '#dfe4e5' : '#c4ccce'
  if (item.kind === 'tray') return (
    <group position={item.position} rotation-y={item.rotationY}>
      {[-1, 1].map((s) => <mesh key={s} position={w > d ? [0, h / 2, (s * d) / 2] : [(s * w) / 2, h / 2, 0]}><boxGeometry args={w > d ? [w, h, 0.012] : [0.012, h, d]} /><meshStandardMaterial color={color} metalness={0.7} roughness={0.4} /></mesh>)}
      <mesh position={[0, 0.004, 0]}><boxGeometry args={[w, 0.006, d]} /><meshStandardMaterial color={color} metalness={0.7} roughness={0.4} transparent opacity={0.35} /></mesh>
    </group>
  )
  const back = item.kind === 'carrier-panel' ? 0 : -d / 2 // machines are placed by their front edge, panels by their centre
  return <group position={item.position} rotation-y={item.rotationY}><mesh position={[0, h / 2, back]} castShadow receiveShadow><boxGeometry args={[w, h, d]} /><meshStandardMaterial color={color} roughness={0.7} /></mesh></group>
}

/** Walls are drawn cut low, the way an architect cuts a model, so they never hide or outweigh the equipment. */
const CUT = 1.15
const ROLE: Record<string, string> = { production: 'Production', ha: 'High availability', dr: 'Recovery site', backup: 'Backup site', branch: 'Branch', cloud: 'Cloud' }

function Site({ site, dark, walls, showLabel, brief, onPick }: { site: SceneSite; dark: boolean; walls: boolean; showLabel: boolean; brief: boolean; onPick?: () => void }) {
  const [w, h, d] = site.size
  const cut = Math.min(h, CUT)
  const floor = useMemo(() => { const t = tileTexture(dark); t.repeat.set(w / 2.4, d / 2.4); return t }, [dark, w, d])
  const wall = dark ? '#22292c' : '#f4f6f6'
  const cloud = site.kind === 'cloud'
  return (
    <group position={site.origin}>
      <mesh rotation-x={-Math.PI / 2} receiveShadow onClick={(e) => { if (e.delta < 4 && onPick) { e.stopPropagation(); onPick() } }}>
        <planeGeometry args={[w, d]} />
        {cloud ? <meshStandardMaterial color={dark ? '#1d2a33' : '#cfe4f2'} roughness={0.35} /> : <meshStandardMaterial map={floor} roughness={0.62} />}
      </mesh>
      <mesh position={[0, -0.16, 0]}><boxGeometry args={[w + 0.1, 0.3, d + 0.1]} /><meshStandardMaterial color={dark ? '#14181a' : cloud ? '#a9cbe0' : '#aab4b7'} roughness={0.8} /></mesh>
      {!cloud && walls && <>
        <mesh position={[0, cut / 2, -d / 2 - 0.05]} receiveShadow><boxGeometry args={[w + 0.2, cut, 0.1]} /><meshStandardMaterial color={wall} roughness={0.9} /></mesh>
        <mesh position={[-w / 2 - 0.05, cut / 2, 0]} receiveShadow><boxGeometry args={[0.1, cut, d]} /><meshStandardMaterial color={wall} roughness={0.9} /></mesh>
        {[[0, -d / 2 - 0.05, w + 0.2, 0.1], [-w / 2 - 0.05, 0.025, 0.1, d - 0.05]].map(([x, z, a, b], i) => <mesh key={i} position={[x!, cut + 0.004, z!]}><boxGeometry args={[a!, 0.008, b!]} /><meshStandardMaterial color={dark ? '#0f1314' : '#59666b'} roughness={0.9} /></mesh>)}
        {/* strip lights: what goes out when the site loses power */}
        {Array.from({ length: Math.max(1, Math.round(w / 3)) }, (_, i, n = Math.max(1, Math.round(w / 3))) => (
          <mesh key={i} position={[-w / 2 + ((i + 0.5) * w) / n, cut - 0.12, -d / 2 + 0.03]}><boxGeometry args={[1.3, 0.07, 0.05]} /><meshStandardMaterial color={dark ? '#30383b' : '#ffffff'} emissive={dark ? '#000000' : '#ffffff'} emissiveIntensity={dark ? 0 : 1.4} /></mesh>
        ))}
        {dark && <>
          <mesh position={[w / 2 - 0.4, cut - 0.3, -d / 2 + 0.04]} renderOrder={9}><boxGeometry args={[0.34, 0.14, 0.04]} /><meshStandardMaterial color="#7a1d16" emissive="#e23b2e" emissiveIntensity={3} transparent /></mesh>
          <pointLight position={[w / 2 - 0.6, 1.4, -d / 2 + 0.7]} color="#ff4a3a" intensity={5} distance={6} />
        </>}
      </>}
      {showLabel && <Label nudge position={walls ? [-w / 2, -0.3, d / 2 + 0.8] : [w / 2, -0.3, -d / 2 - 0.8]} align="left" priority={3} className={brief ? 'site-tag brief' : 'site-tag'} text={site.name} note={dark ? 'No power' : brief ? undefined : ROLE[site.role] ?? site.role} />}
    </group>
  )
}

/** Without `walls` we look from behind: the back wall and the generator outside it would hide the racks. */
export function Rooms({ scene, dark, walls, showLabels, brief, onPickSite }: { scene: Scene; dark: Set<string>; walls: boolean; showLabels: boolean; brief: boolean; onPickSite?: (id: string) => void }) {
  return <>
    {scene.sites.map((s) => <Site key={s.siteId} site={s} dark={dark.has(s.siteId)} walls={walls} showLabel={showLabels} brief={brief} onPick={onPickSite && (() => onPickSite(s.siteId))} />)}
    {scene.furniture.filter((f) => f.kind !== 'wall' && f.kind !== 'door' && f.kind !== 'cloud-pad' && (walls || f.kind !== 'generator')).map((f) => <Unit key={f.id} item={f} dark={dark.has(f.siteId)} />)}
  </>
}
