import type { Vec3 } from './scene'

const RACK_W = 0.4826 // 19 inch faceplate, including ears
const U = 0.04445

/** Every 3D model, with nominal size [width, height, depth] in metres. Blender builds exactly these keys. */
export interface ModelSpec { units: number; size: Vec3; shows: string }
const rackable = (units: number, depth: number, shows: string, width = RACK_W): ModelSpec => ({ units, size: [width, +(units * U - 0.0008).toFixed(4), depth], shows })
const floor = (w: number, h: number, d: number, shows: string): ModelSpec => ({ units: 0, size: [w, h, d], shows })

export const MODELS = {
  // IBM Power
  'power-highend-1': rackable(7, 0.902, 'Large Power server, one 5U node over a 2U system control unit. Four processor modules, 64 DDIMMs, 8 low-profile PCIe slots at the rear, four power supplies at the front, five rear fans per node'),
  'power-highend-2': rackable(12, 0.902, 'Same, two nodes, with the inter-node cables visible at the rear'),
  'power-highend-4': rackable(22, 0.902, 'Same, four nodes'),
  'power-midrange-4u': rackable(4, 0.902, 'Four-socket 4U Power server, 64 DDIMMs, front NVMe bays, 11 PCIe slots at the rear'),
  'power-scaleout-4u': rackable(4, 0.765, 'Two-socket 4U Power server, 32 DDIMMs, 16 front NVMe bays, 10 PCIe slots at the rear, four power supplies'),
  'power-scaleout-2u': rackable(2, 0.813, 'Two-socket 2U Power server, 32 DDIMMs, 8 front NVMe bays, 10 low-profile PCIe slots, two power supplies'),
  'power-halfwide-2u': rackable(2, 0.6, 'Half-width 2U single-socket Power server on a rack shelf'),
  'hmc-1u': rackable(1, 0.76, 'Hardware Management Console, 1U server'),
  'nvme-drawer-2u': rackable(2, 0.8, 'NVMe expansion drawer, 24 drives in front, two service managers at the rear'),
  'pcie-drawer-4u': rackable(4, 0.8, 'PCIe expansion drawer, two fan-out modules with six slots each'),
  'sas-drawer-2u': rackable(2, 0.55, 'SAS drawer, 24 small-form-factor drives'),
  // IBM Z and LinuxONE
  'z-frame-1': floor(0.6, 2.01, 1.27, 'Single-frame mainframe: processor drawer, I/O drawers, radiator, power'),
  'z-frame-2': floor(1.2, 2.01, 1.27, 'Two-frame mainframe'),
  'z-frame-4': floor(2.4, 2.01, 1.27, 'Four-frame mainframe with four processor drawers'),
  // storage
  'flash-1u12': rackable(1, 0.78, '1U all-flash array, 12 NVMe modules in front, two canisters at the rear'),
  'flash-2u24': rackable(2, 0.85, '2U all-flash array, 24 NVMe modules in front, two canisters stacked at the rear, two power supplies'),
  'flash-4u48': rackable(4, 0.86, '4U all-flash array, 48 NVMe modules in two rows, two large canisters, four power supplies'),
  'svc-node-2u': rackable(2, 0.79, 'Storage virtualizer node: processors, cache memory, batteries and ports but no data drives'),
  'ds8-rack': floor(0.6, 2.0, 1.4, 'High-end array rack: two Power server controllers, I/O enclosures, flash enclosures, HMCs'),
  'array-2u24': rackable(2, 0.8, 'Generic 2U dual-controller array, 24 drives'),
  'array-3u': rackable(3, 0.8, 'Generic 3U dual-controller all-flash array, 20 wide modules'),
  'array-4u': rackable(4, 0.9, 'Generic 4U array or dense scale-out chassis'),
  'array-rack': floor(0.6, 2.0, 1.2, 'Generic high-end array rack'),
  'storage-node-2u': rackable(2, 0.78, 'Scale-out storage server, 12 large drives in front'),
  // tape
  'tape-library-frame': floor(0.782, 1.8, 1.212, 'Tape library frame with glass door, cartridge walls and a robot gripper on its rail, drives at the rear'),
  'tape-library-rack': floor(0.6, 2.1, 1.3, 'Dense rack-shaped tape library'),
  'tape-library-3u': rackable(3, 0.873, '3U tape library: two magazines, robot, drives at the rear'),
  'tape-autoloader-1u': rackable(1, 0.75, '1U autoloader, one drive, nine cartridges'),
  'virtual-tape-rack': floor(0.62, 2.0, 1.1, 'Virtual tape system: Power server, cache drawers and switches in one rack'),
  'backup-appliance-2u': rackable(2, 0.78, 'Disk backup appliance or virtual tape library'),
  // storage network
  'san-switch-1u': rackable(1, 0.4, '1U Fibre Channel switch, ports on the front as mounted (they face the rear aisle)'),
  'san-director': rackable(9, 0.61, 'Fibre Channel director: port blades, two control processors, core blades, fans, supplies'),
  'san-extension-2u': rackable(2, 0.65, 'Extension switch: Fibre Channel on one side, IP on the other'),
  // network
  'lan-switch-48': rackable(1, 0.5, '1U top-of-rack switch, 48 SFP28 and 6 QSFP28 ports'),
  'lan-switch-36q': rackable(1, 0.6, '1U spine switch, 36 QSFP28 ports'),
  'lan-chassis-10u': rackable(10, 0.6, 'Chassis network switch: horizontal line cards, two supervisors, fan tray, power supplies'),
  'router-1u': rackable(1, 0.5, '1U WAN router'),
  'firewall-1u': rackable(1, 0.45, '1U firewall'),
  'firewall-2u': rackable(2, 0.6, '2U high-end firewall'),
  'load-balancer-1u': rackable(1, 0.55, '1U application delivery controller'),
  'optical-1u': rackable(1, 0.6, 'Wavelength multiplexer for links between sites'),
  // other compute
  'x86-1u': rackable(1, 0.77, '1U two-socket x86 server'),
  'x86-2u': rackable(2, 0.77, '2U two-socket x86 server, 24 small drives, two heatsinks, 32 DIMMs, six fans'),
  'x86-4u': rackable(4, 0.8, '4U four- or eight-socket x86 server'),
  'blade-chassis-7u': rackable(7, 0.88, 'Blade chassis: eight compute sleds in front, fabric modules and fans at the rear'),
  'gpu-server-8u': rackable(8, 0.9, 'Eight-GPU server with tall heatsinks and large fans'),
  'converged-rack': floor(0.6, 2.0, 1.2, 'Engineered system: database servers, storage servers and switches in one rack'),
  // building
  'rack-42u': floor(0.6, 2.015, 1.1, 'Empty 42U rack: posts, rails, perforated doors, side panels, cable channels. Doors and sides are separate parts'),
  'rack-pdu': floor(0.056, 1.75, 0.05, 'Vertical rack power strip'),
  'patch-panel-1u': rackable(1, 0.1, 'Patch panel, 48 LC duplex'),
  'kvm-1u': rackable(1, 0.6, 'Rack console with a drawer keyboard and screen'),
  'blank-1u': rackable(1, 0.02, 'Blanking panel'),
  'crac': floor(1.8, 1.98, 0.89, 'Room cooling unit'),
  'in-row-cooler': floor(0.3, 2.0, 1.1, 'Cooling unit that sits between racks'),
  'rear-door-cooler': floor(0.6, 2.0, 0.2, 'Rear door heat exchanger'),
  'ups': floor(1.2, 1.9, 0.9, 'Three-phase UPS cabinet with battery cabinet'),
  'floor-pdu': floor(0.9, 1.9, 0.8, 'Floor power distribution unit'),
  'generator': floor(1.6, 2.3, 4.5, 'Diesel generator in its enclosure'),
  // fallbacks
  'generic-1u': rackable(1, 0.7, 'Unrecognized 1U device'),
  'generic-2u': rackable(2, 0.75, 'Unrecognized 2U device'),
  'generic-4u': rackable(4, 0.8, 'Unrecognized 4U device'),
  'generic-floor': floor(0.6, 2.0, 1.1, 'Unrecognized floor-standing cabinet'),
} as const satisfies Record<string, ModelSpec>
export type ModelKey = keyof typeof MODELS

const starts: [RegExp, ModelKey][] = [
  [/^ibm-power-(e1180|e1080|e980|e880|e870)/, 'power-highend-2'],
  [/^ibm-power-(e1150|e1050|e950)/, 'power-midrange-4u'],
  [/^ibm-power-(s1122|s1022|l1122|l1022|s922|s822)/, 'power-scaleout-2u'],
  [/^ibm-power-s1012/, 'power-halfwide-2u'],
  [/^ibm-power/, 'power-scaleout-4u'],
  [/^ibm-hmc/, 'hmc-1u'], [/^ibm-nvme-expansion/, 'nvme-drawer-2u'], [/^ibm-pcie\d-expansion/, 'pcie-drawer-4u'], [/^ibm-sas-expansion/, 'sas-drawer-2u'],
  [/^ibm-z17-single|^ibm-z16-a02|^ibm-z14-zr1/, 'z-frame-1'], [/^ibm-z\d+$/, 'z-frame-2'], [/^ibm-linuxone/, 'z-frame-1'],
  [/^ibm-flashsystem-(9500|9600)/, 'flash-4u48'], [/^ibm-flashsystem-(5200|5300|5600)/, 'flash-1u12'], [/^ibm-flashsystem|^ibm-storwize/, 'flash-2u24'],
  [/^ibm-svc/, 'svc-node-2u'], [/^ibm-ds8/, 'ds8-rack'], [/^ibm-xiv/, 'array-rack'],
  [/^ibm-ts(4500|3500)/, 'tape-library-frame'], [/^ibm-diamondback/, 'tape-library-rack'], [/^ibm-ts(4300|3310|3100)/, 'tape-library-3u'], [/^ibm-ts2900/, 'tape-autoloader-1u'], [/^ibm-ts77/, 'virtual-tape-rack'], [/^ibm-ts7650/, 'backup-appliance-2u'],
  [/^ibm-storage-scale-system/, 'array-4u'], [/^ibm-storage-ceph|^ibm-cos-on-prem|^ibm-fusion-hci|^synology/, 'storage-node-2u'],
  [/^ibm-san(256|512)b|^ibm-san(192|384|768)c|^cisco-mds-97/, 'san-director'], [/^ibm-san42b-r/, 'san-extension-2u'], [/^ibm-san|^brocade/, 'san-switch-1u'],
  [/^cisco-catalyst-6500|^cisco-nexus-7/, 'lan-chassis-10u'],
  [/^cisco-nexus-(93180|9300$)|^arista|^juniper/, 'lan-switch-48'], [/^cisco-nexus-9336|^cisco-catalyst/, 'lan-switch-36q'], [/^palo-alto/, 'firewall-2u'],
  [/^cisco-ucs-(x|5108)|^dell-poweredge-mx|^hpe-(synergy|bladesystem)/, 'blade-chassis-7u'], [/^dell-poweredge-r6|^hpe-proliant-dl36|^cisco-ucs-c220|^lenovo-sr630/, 'x86-1u'], [/^lenovo-sr(950|860)|^hpe-superdome|^hpe-proliant-dl58/, 'x86-4u'], [/^nvidia/, 'gpu-server-8u'], [/^oracle-exadata/, 'converged-rack'],
  [/^pure-flasharray|^pure-flashblade|^dell-sc-series/, 'array-3u'], [/^dell-powermax|^hitachi-vsp-5/, 'array-rack'], [/^dell-powerscale|^netapp-fas/, 'array-4u'],
  [/^generic-in-row/, 'in-row-cooler'], [/^generic-rear-door/, 'rear-door-cooler'], [/^generic-crac/, 'crac'], [/^generic-ups/, 'ups'], [/^generic-generator/, 'generator'], [/^generic-rack-pdu/, 'rack-pdu'],
  [/^generic-patch/, 'patch-panel-1u'], [/^generic-kvm/, 'kvm-1u'], [/^generic-ats/, 'generic-1u'],
]
const byCategory: Record<string, ModelKey> = {
  server: 'x86-2u', mainframe: 'z-frame-2', 'storage-array': 'array-2u24', 'storage-virtualizer': 'svc-node-2u', 'tape-library': 'tape-library-3u',
  'virtual-tape': 'backup-appliance-2u', 'backup-appliance': 'backup-appliance-2u', 'san-switch': 'san-switch-1u', 'san-director': 'san-director', 'san-extension': 'san-extension-2u',
  'lan-switch': 'lan-switch-48', router: 'router-1u', firewall: 'firewall-1u', 'load-balancer': 'load-balancer-1u', 'wan-optical': 'optical-1u',
  expansion: 'sas-drawer-2u', 'management-console': 'hmc-1u', power: 'ups', cooling: 'crac',
}

/** Best model for a product id, then for a category, then a plain box. */
export function modelKey(productId?: string, category?: string, rackUnits?: number): ModelKey {
  for (const [re, key] of starts) if (productId && re.test(productId)) return key
  if (category && byCategory[category]) return byCategory[category]
  if (rackUnits === undefined) return 'generic-2u'
  return rackUnits === 0 ? 'generic-floor' : rackUnits <= 1 ? 'generic-1u' : rackUnits <= 2 ? 'generic-2u' : 'generic-4u'
}
