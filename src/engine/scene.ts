/**
 * The physical picture, in metres, right-handed, Y up. One layout engine writes it; the web view and the
 * Blender renderer both read it, so they always agree.
 *
 * Device-local frame (also the frame of every GLB model): origin at the centre of the bottom front edge.
 * +X is to the viewer's right when facing the front, +Y is up, the front faces +Z, the body extends towards -Z.
 */
export type Vec3 = [number, number, number]

export interface ModelPort { id: string; kind: 'fc' | 'eth' | 'power' | 'mgmt' | 'sas' | 'ficon' | 'pcie'; pos: Vec3 }
export interface ModelPart {
  id: string
  name: string // node name in the GLB
  component: string // component kind it represents: 'fan', 'psu', 'memory', 'processor', ...
  label: string
  explode: Vec3 // where it moves, in metres, when the machine is opened
}
export interface ModelInfo {
  key: string // file name without extension under public/models
  size: Vec3 // width, height, depth
  rackUnits: number // 0 when it stands on the floor
  ports: ModelPort[]
  parts: ModelPart[]
  railY?: number // racks only: height of the bottom of the first rack unit
  railZ?: number // racks only: distance from the rack's front to the front plane of its equipment
}
export type ModelManifest = Record<string, ModelInfo>

export interface SceneRack {
  rackId: string; siteId: string; name: string; units: number
  position: Vec3; rotationY: number; size: Vec3
  usedUnits: number; watts: number; kg: number
}
export interface SceneDevice {
  deviceId: string; siteId: string; productId?: string; model: string; name: string
  rackId?: string; u?: number; units: number
  position: Vec3; rotationY: number; size: Vec3
}
export type FurnitureKind = 'crac' | 'ups' | 'pdu-floor' | 'generator' | 'tray' | 'wall' | 'door' | 'cloud-pad' | 'carrier-panel'
export interface SceneFurniture { id: string; siteId: string; kind: FurnitureKind; position: Vec3; rotationY: number; size: Vec3; label?: string }
export type CableKind = 'fc-a' | 'fc-b' | 'lan' | 'mgmt' | 'power-a' | 'power-b' | 'replication' | 'wan' | 'cloud' | 'ficon' | 'sas' | 'backup'
export interface SceneCable {
  id: string; linkId?: string; kind: CableKind
  fromDeviceId: string; toDeviceId: string
  points: Vec3[] // corners; renderers round them
  lengthM: number
}
export interface SceneSite {
  siteId: string; name: string; role: string; kind: 'own' | 'colo' | 'cloud'
  origin: Vec3 // centre of the floor
  size: Vec3 // width (x), height (y), depth (z)
}
export interface Scene {
  version: 1; name: string
  sites: SceneSite[]; racks: SceneRack[]; devices: SceneDevice[]; furniture: SceneFurniture[]; cables: SceneCable[]
}
