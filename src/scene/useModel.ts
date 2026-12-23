import { useMemo } from 'react'
import { useGLTF } from '@react-three/drei'
import { BufferAttribute, BufferGeometry, Material, Mesh, Object3D } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

export const modelUrl = (key: string) => `${import.meta.env.BASE_URL}models/${key}.glb`
export const faceUrl = (key: string, side: 'front' | 'rear') => `${import.meta.env.BASE_URL}textures/${key}-${side}.webp`

interface Baked { geometry: BufferGeometry; material: Material }
const baked = new Map<string, Baked[]>()

function normalise(mesh: Mesh): BufferGeometry {
  const src = mesh.geometry as BufferGeometry
  const g = new BufferGeometry()
  const count = src.getAttribute('position')!.count
  g.setAttribute('position', (src.getAttribute('position') as BufferAttribute).clone())
  g.setAttribute('normal', (src.getAttribute('normal') as BufferAttribute | undefined)?.clone() ?? new BufferAttribute(new Float32Array(count * 3), 3))
  g.setAttribute('uv', (src.getAttribute('uv') as BufferAttribute | undefined)?.clone() ?? new BufferAttribute(new Float32Array(count * 2), 2))
  const index = src.getIndex()
  g.setIndex(index ? index.clone() : [...Array(count).keys()])
  return g.applyMatrix4(mesh.matrixWorld)
}

/** The whole machine as one mesh per material: a closed machine costs about ten draw calls instead of hundreds. */
export function useClosedModel(key: string): Baked[] {
  const gltf = useGLTF(modelUrl(key), false, false)
  return useMemo(() => {
    const hit = baked.get(key)
    if (hit) return hit
    gltf.scene.updateMatrixWorld(true)
    const groups = new Map<string, { material: Material; parts: BufferGeometry[] }>()
    gltf.scene.traverse((o) => {
      const m = o as Mesh
      if (!m.isMesh) return
      const material = m.material as Material
      const g = groups.get(material.name) ?? { material, parts: [] }
      g.parts.push(normalise(m))
      groups.set(material.name, g)
    })
    const out = [...groups.values()].map(({ material, parts }) => ({ material, geometry: mergeGeometries(parts, false)! }))
    baked.set(key, out)
    return out
  }, [gltf, key])
}

export interface OpenPart { node: Object3D; id: string; component: string; label: string; explode: [number, number, number]; home: [number, number, number] }

/** A private copy with its separable parts, for opening the machine. */
export function useOpenModel(key: string): { root: Object3D; parts: OpenPart[] } {
  const gltf = useGLTF(modelUrl(key), false, false)
  return useMemo(() => {
    const root = gltf.scene.clone(true)
    const parts: OpenPart[] = []
    root.traverse((node) => {
      const x = node.userData as { part?: string; component?: string; label?: string; explode?: number[] }
      if (!x.part) return
      const e = x.explode ?? [0, 0, 0]
      parts.push({ node, id: x.part, component: x.component ?? 'other', label: x.label ?? x.part, explode: [e[0] ?? 0, e[1] ?? 0, e[2] ?? 0], home: node.position.toArray() as [number, number, number] })
      node.traverse((child) => { child.userData.partId = x.part })
    })
    return { root, parts }
  }, [gltf])
}
