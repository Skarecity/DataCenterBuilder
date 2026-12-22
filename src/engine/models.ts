import type { Catalog } from '@/catalog/load'
import type { Device } from '@/model/environment'
import { MODELS, modelKey, type ModelKey } from './model-keys'
import type { ModelInfo, ModelManifest, ModelPort, Vec3 } from './scene'

export interface DeviceModel {
  key: ModelKey
  size: Vec3
  rackUnits: number // space to reserve; 0 when it stands on the floor
  note?: string // set when the picture is not the true height
}

/** Keys that show the same kind of machine at different heights. */
const FAMILIES: ModelKey[][] = [
  ['power-highend-1', 'power-highend-2', 'power-highend-4'],
  ['power-scaleout-2u', 'power-scaleout-4u'],
  ['flash-1u12', 'flash-2u24', 'flash-4u48'],
  ['array-2u24', 'array-3u', 'array-4u', 'array-rack'],
  ['x86-1u', 'x86-2u', 'x86-4u'],
  ['tape-autoloader-1u', 'tape-library-3u', 'tape-library-frame', 'tape-library-rack'],
  ['backup-appliance-2u', 'virtual-tape-rack'],
  ['firewall-1u', 'firewall-2u'],
  ['generic-1u', 'generic-2u', 'generic-4u', 'generic-floor'],
]
/** Machines built from one, two or four frames or nodes. */
const BY_FRAMES: ModelKey[][] = [['power-highend-1', 'power-highend-2', 'power-highend-4'], ['z-frame-1', 'z-frame-2', 'z-frame-4']]

/** Building equipment that `modelKey` would show as something it is not. */
const BUILDING: [RegExp, ModelKey][] = [[/^generic-floor-pdu/, 'floor-pdu'], [/^generic-(ats|fire|cdu|chiller)/, 'generic-floor']]

const genericFor = (units: number): ModelKey => (units <= 1 ? 'generic-1u' : units <= 3 ? 'generic-2u' : 'generic-4u')

/** Which 3D model stands for a device, and how much rack it needs. Never scales a model to fit. */
export function modelFor(device: Device, catalog: Catalog): DeviceModel {
  const product = catalog.product(device.productId), body = product?.physical
  const stated = body?.floorStanding ? 0 : body?.rackUnits === undefined ? undefined : Math.ceil(body.rackUnits)
  const base = BUILDING.find(([re]) => re.test(device.productId ?? ''))?.[1] ?? modelKey(device.productId, product?.category ?? device.category, stated)
  const inRack = device.rackId !== undefined || device.u !== undefined
  if (base === 'ups' && (inRack || stated)) { // a small UPS in a rack, not the room's cabinet
    const units = stated || 2
    return finish(genericFor(units), units)
  }
  const frames = device.config.frames
  const framed = frames ? BY_FRAMES.find((f) => f.includes(base)) : undefined
  if (framed) return finish(framed.find((k) => Number(k.split('-').at(-1)) >= frames!) ?? framed.at(-1)!)
  if (stated === undefined || stated === MODELS[base].units) return finish(base, stated)

  const family = FAMILIES.find((f) => f.includes(base)) ?? [base]
  if (stated === 0) return finish(family.find((k) => MODELS[k].units === 0) ?? 'generic-floor')
  const rackable = family.filter((k) => MODELS[k].units > 0)
  return finish(rackable.find((k) => MODELS[k].units === stated) ?? rackable.filter((k) => MODELS[k].units < stated).at(-1) ?? base, stated)
}

function finish(key: ModelKey, stated = 0): DeviceModel {
  const m = MODELS[key]
  if (m.units === 0 || !stated || stated === m.units) return { key, size: [...m.size], rackUnits: m.units }
  return { key, size: [...m.size], rackUnits: Math.max(stated, m.units), note: `Occupies ${stated}U; shown with a ${m.units}U model.` }
}

export interface DeviceLoad { watts?: number; kg?: number; drawsPower: boolean }
const PASSIVE = new Set<ModelKey>(['patch-panel-1u', 'blank-1u', 'rack-42u', 'rack-pdu'])

/** What the catalog knows about power and weight. Equipment that supplies power or cooling is not counted as load. */
export function loadOf(device: Device, catalog: Catalog): DeviceLoad {
  const body = catalog.product(device.productId)?.physical
  const drawsPower = buildingRole(device, catalog) === undefined && !PASSIVE.has(modelKey(device.productId))
  return { watts: drawsPower ? body?.typicalW ?? body?.maxW : undefined, kg: body?.weightKg, drawsPower }
}

/** Set for equipment that serves the room rather than the workloads. */
export function buildingRole(device: Device, catalog: Catalog): 'power' | 'cooling' | undefined {
  const category = catalog.product(device.productId)?.category ?? device.category, id = device.productId ?? ''
  if (category === 'power' || category === 'cooling') return category
  if (/^generic-(crac|in-row|rear-door|cdu|chiller|fire)/.test(id)) return 'cooling'
  return /^generic-(ups|rack-ups|rack-pdu|floor-pdu|rack-ats|ats|generator)/.test(id) ? 'power' : undefined
}

// --- a manifest made from nominal sizes, for tests and for any model that has not been built yet

type Row = [ModelPort['kind'], number][]
/** One row of data ports as seen from behind, and how often it repeats: once per controller, node or blade row. */
const PORTS: [RegExp, Row, number][] = [
  [/^z-frame/, [['ficon', 6], ['fc', 4], ['eth', 4], ['pcie', 2], ['mgmt', 1]], 2],
  [/^(power|x86|blade|gpu|converged)/, [['fc', 4], ['eth', 4], ['sas', 1], ['pcie', 1], ['mgmt', 1]], 2],
  [/^ds8|^array-rack/, [['ficon', 4], ['fc', 8], ['eth', 2], ['mgmt', 1]], 2],
  [/^(flash|array|svc|virtual-tape|backup|storage-node)/, [['fc', 4], ['eth', 4], ['sas', 1], ['mgmt', 1]], 2],
  [/^san-director/, [['fc', 16], ['mgmt', 1]], 3],
  [/^san-extension/, [['fc', 8], ['eth', 4], ['mgmt', 1]], 2],
  [/^san-switch/, [['fc', 16], ['mgmt', 1]], 2],
  [/^lan-switch/, [['eth', 20], ['mgmt', 1]], 2],
  [/^optical/, [['fc', 4], ['eth', 4], ['mgmt', 1]], 2],
  [/^(router|firewall|load-balancer)/, [['eth', 6], ['mgmt', 1]], 2],
  [/^tape/, [['fc', 2], ['sas', 1], ['eth', 1], ['mgmt', 1]], 2],
  [/^(nvme|pcie|sas)-drawer/, [['pcie', 2], ['sas', 2], ['mgmt', 1]], 2],
  [/^hmc|^kvm/, [['eth', 2], ['mgmt', 1]], 2],
  [/^patch/, [['eth', 24]], 2],
  [/^generic/, [['fc', 2], ['eth', 4], ['mgmt', 1]], 2],
  [/^(rack|blank)/, [], 0],
  [/./, [['mgmt', 1]], 1],
]
const NO_INLET = /^(rack|blank|patch|generator)/

/** The manifest the model builder would write if every model matched its nominal size, with ports on the rear face. */
export function nominalManifest(): ModelManifest {
  const out: ModelManifest = {}
  for (const key of Object.keys(MODELS) as ModelKey[]) out[key] = nominalModel(key)
  return out
}

function nominalModel(key: ModelKey): ModelInfo {
  const { size, units } = MODELS[key], [w, h, d] = size
  const [, row, rows] = PORTS.find(([re]) => re.test(key))!
  const kinds = row.flatMap(([kind, n]) => Array.from({ length: n }, () => kind))
  const span = Math.min(w - 0.12, 0.7), low = units ? 0 : h * 0.35, tall = units ? h : h * 0.3
  const count = new Map<string, number>(), ports: ModelPort[] = []
  for (let r = 0; r < rows; r++) kinds.forEach((kind, i) => {
    const n = (count.get(kind) ?? 0) + 1
    count.set(kind, n)
    const x = kinds.length > 1 ? (i / (kinds.length - 1) - 0.5) * span : 0
    ports.push({ id: `${kind}-${n}`, kind, pos: [mm(x), mm(low + (tall * (r + 0.5)) / rows), -d] })
  })
  if (!NO_INLET.test(key)) for (const [id, side] of [['power-a', -1], ['power-b', 1]] as const) ports.push({ id, kind: 'power', pos: [mm(side * (w / 2 - 0.02)), mm(units ? h / 2 : h * 0.2), -d] })
  return { key, size: [...size], rackUnits: units, ports, parts: [] }
}
const mm = (n: number) => Math.round(n * 1e4) / 1e4
