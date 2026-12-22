import { Environment, type EnvironmentInput } from '@/model/environment'

/**
 * Invented clients for the advice tests. Together with Northgate they cover the common pictures: mirrored but
 * unprotected against an attack, well run, a mainframe bank, a virtualization shop, and a list with half the facts missing.
 */

type Link = NonNullable<EnvironmentInput['links']>[number]
/** Cables a machine to switch A and switch B. */
const both = (id: string, a: string, b: string, speedGb = 32, kind: Link['kind'] = 'fc'): Link[] => (['A', 'B'] as const).map((fabric) => ({ id: `${id}-${fabric.toLowerCase()}`, a: id, b: fabric === 'A' ? a : b, kind, purpose: 'san', fabric, speedGb, count: 2 }))
const lan = (id: string, ...to: string[]): Link[] => to.map((b) => ({ id: `${id}-lan-${b}`, a: id, b, kind: 'eth', purpose: 'lan', speedGb: 25 }))

/** Harbour Mutual: AIX and Oracle at two sites 15 km apart, mirrored without data loss, and every copy can be deleted by an administrator. */
export const harbourInput: EnvironmentInput = {
  schema: 1, name: 'Harbour Mutual', industry: 'Insurance',
  sites: [{ id: 'main', name: 'Harbour House', role: 'production' }, { id: 'second', name: 'Mill Road', role: 'dr', distanceKm: 15 }],
  devices: [
    { id: 'pa', name: 'PWR-A', siteId: 'main', productId: 'ibm-power-s1022', config: { coresInstalled: 24, coresActive: 16, memoryGB: 1024 } },
    { id: 'pb', name: 'PWR-B', siteId: 'second', productId: 'ibm-power-s1022', config: { coresInstalled: 24, coresActive: 8, memoryGB: 1024 } },
    { id: 'fa', name: 'FLASH-A', siteId: 'main', productId: 'ibm-flashsystem-7200', config: { usableTB: 200, usedTB: 110, encrypted: true } },
    { id: 'fb', name: 'FLASH-B', siteId: 'second', productId: 'ibm-flashsystem-7200', config: { usableTB: 200, usedTB: 110, encrypted: true } },
    ...['main', 'second'].flatMap((siteId, i) => ['A', 'B'].map((f) => ({ id: `sw${i}${f}`, name: `SAN-${i + 1}${f}`, siteId, productId: 'ibm-san64b-7' }))),
    ...['main', 'second'].flatMap((siteId, i) => [1, 2].map((n) => ({ id: `lan${i}${n}`, name: `LAN-${i + 1}${n}`, siteId, productId: 'cisco-nexus-93180yc-fx3' }))),
    { id: 'hmc1', name: 'HMC1', siteId: 'main', productId: 'ibm-hmc-7063-cr2' }, { id: 'hmc2', name: 'HMC2', siteId: 'second', productId: 'ibm-hmc-7063-cr2' },
    { id: 'tl', name: 'TAPE-1', siteId: 'main', productId: 'ibm-ts4300', config: { drivesInstalled: 4 } },
  ],
  partitions: [
    ...['pa', 'pb'].flatMap((d) => [1, 2].map((n) => ({ id: `${d}v${n}`, name: `vios${n}-${d}`, deviceId: d, kind: 'vios' as const, osId: 'ibm-vios', osVersion: '4.1.2', cores: 0.5, memoryGB: 8, purpose: 'infrastructure' as const }))),
    { id: 'ora', name: 'oraprod', deviceId: 'pa', kind: 'lpar', osId: 'ibm-aix', osVersion: '7.2 TL5', cores: 8, memoryGB: 384, storage: [{ deviceId: 'fa', via: 'npiv', usableTB: 60 }] },
    { id: 'app', name: 'claimsapp', deviceId: 'pa', kind: 'lpar', osId: 'ibm-aix', osVersion: '7.3 TL3', cores: 4, memoryGB: 128, storage: [{ deviceId: 'fa', via: 'npiv', usableTB: 5 }] },
    { id: 'tst', name: 'oratest', deviceId: 'pb', kind: 'lpar', osId: 'ibm-aix', osVersion: '7.2 TL5', cores: 2, memoryGB: 128, purpose: 'test', storage: [{ deviceId: 'fb', via: 'npiv', usableTB: 20 }] },
  ],
  workloads: [{ id: 'claims', name: 'Claims', productId: 'oracle-database', criticality: 'mission', members: [{ partitionId: 'ora', tier: 'db' }, { partitionId: 'app', tier: 'app' }], rpoTargetMin: 0, rtoTargetMin: 480 }],
  links: [
    ...both('pa', 'sw0A', 'sw0B'), ...both('fa', 'sw0A', 'sw0B'), ...both('pb', 'sw1A', 'sw1B'), ...both('fb', 'sw1A', 'sw1B'), ...both('tl', 'sw0A', 'sw0B', 8),
    ...lan('pa', 'lan01', 'lan02'), ...lan('pb', 'lan11', 'lan12'),
    { id: 'mir', a: 'fa', b: 'fb', kind: 'dark-fibre', purpose: 'replication', count: 2, speedGb: 32, distanceKm: 15, encrypted: true },
    { id: 'wan', a: 'lan01', b: 'lan11', kind: 'dark-fibre', purpose: 'wan', count: 2, speedGb: 10, distanceKm: 15, encrypted: true },
  ],
  protections: [
    { id: 'mm', name: 'Metro Mirror', kind: 'sync-mirror', scope: { partitionIds: ['ora', 'app'] }, fromDeviceId: 'fa', toDeviceId: 'fb', toSiteId: 'second', rpoMin: 0, lastTested: '2025-06-14' },
    { id: 'bk', name: 'Nightly RMAN to tape', kind: 'backup-tape', productId: 'ibm-storage-protect', scope: { partitionIds: ['ora', 'app'] }, toDeviceId: 'tl', everyMin: 1440, retentionDays: 35, lastTested: '2026-08-01' },
  ],
  software: [{ id: 'orasw', productId: 'oracle-database', version: '19c', on: { kind: 'partition', id: 'ora' } }],
}

/** Meridian Foods: SAP HANA on Power and OpenShift, with nearly everything done properly. It must not be scared. */
export const meridianInput: EnvironmentInput = {
  schema: 1, name: 'Meridian Foods', industry: 'Food production',
  sites: [
    { id: 'm1', name: 'Zurich', role: 'production', powerFeeds: 2, ups: true, generator: true }, { id: 'm2', name: 'Basel', role: 'dr', kind: 'colo', distanceKm: 85, powerFeeds: 2, ups: true, generator: true },
  ],
  devices: [
    { id: 'h1', name: 'HANA-1', siteId: 'm1', productId: 'ibm-power-e1180', config: { coresInstalled: 40, coresActive: 40, memoryGB: 8192 } }, { id: 'h2', name: 'HANA-2', siteId: 'm1', productId: 'ibm-power-e1180', config: { coresInstalled: 40, coresActive: 40, memoryGB: 8192 } },
    { id: 'h3', name: 'HANA-3', siteId: 'm2', productId: 'ibm-power-e1180', config: { coresInstalled: 40, coresActive: 40, memoryGB: 8192 } },
    { id: 'a1', name: 'FS-1', siteId: 'm1', productId: 'ibm-flashsystem-7600', config: { usableTB: 300, usedTB: 140, encrypted: true } }, { id: 'a2', name: 'FS-2', siteId: 'm2', productId: 'ibm-flashsystem-7600', config: { usableTB: 300, usedTB: 140, encrypted: true } },
    ...['m1', 'm2'].flatMap((siteId, i) => ['A', 'B'].map((f) => ({ id: `s${i}${f}`, name: `FAB-${i + 1}${f}`, siteId, productId: 'ibm-san64b-7' }))),
    ...['m1', 'm2'].flatMap((siteId, i) => [1, 2].flatMap((n) => [{ id: `n${i}${n}`, name: `LEAF-${i + 1}${n}`, siteId, productId: 'cisco-nexus-93180yc-fx3' }, { id: `f${i}${n}`, name: `FW-${i + 1}${n}`, siteId, productId: 'palo-alto-pa-5400' }])),
    ...[1, 2].map((n) => ({ id: `hm${n}`, name: `HMC-${n}`, siteId: 'm1', productId: 'ibm-hmc-7063-cr2' })), { id: 'hm3', name: 'HMC-3', siteId: 'm2', productId: 'ibm-hmc-7063-cr2' },
    { id: 'tl', name: 'LIB-2', siteId: 'm2', productId: 'ibm-ts4300', config: { drivesInstalled: 4, encrypted: true } },
  ],
  partitions: [
    ...['h1', 'h2', 'h3'].flatMap((d) => [1, 2].map((n) => ({ id: `${d}v${n}`, name: `vios${n}-${d}`, deviceId: d, kind: 'vios' as const, osId: 'ibm-vios', osVersion: '4.1.2', cores: 1, memoryGB: 16, purpose: 'infrastructure' as const }))),
    { id: 'hdb1', name: 'hanap01', deviceId: 'h1', kind: 'lpar', osId: 'suse-sles', osVersion: '15 SP7', cores: 20, memoryGB: 4096, storage: [{ deviceId: 'a1', via: 'npiv', usableTB: 30 }] },
    { id: 'hdb2', name: 'hanap02', deviceId: 'h2', kind: 'lpar', osId: 'suse-sles', osVersion: '15 SP7', cores: 20, memoryGB: 4096, purpose: 'ha', storage: [{ deviceId: 'a1', via: 'npiv', usableTB: 30 }] },
    { id: 'hdb3', name: 'hanap03', deviceId: 'h3', kind: 'lpar', osId: 'suse-sles', osVersion: '15 SP7', cores: 20, memoryGB: 4096, purpose: 'dr', storage: [{ deviceId: 'a2', via: 'npiv', usableTB: 30 }] },
    { id: 'as1', name: 's4app01', deviceId: 'h1', kind: 'lpar', osId: 'suse-sles', osVersion: '15 SP7', cores: 4, memoryGB: 256, storage: [{ deviceId: 'a1', via: 'npiv', usableTB: 1 }] },
    { id: 'as2', name: 's4app02', deviceId: 'h2', kind: 'lpar', osId: 'suse-sles', osVersion: '15 SP7', cores: 4, memoryGB: 256, storage: [{ deviceId: 'a1', via: 'npiv', usableTB: 1 }] },
    ...['h1', 'h1', 'h2'].map((d, i) => ({ id: `w${i + 1}`, name: `ocp-worker${i + 1}`, deviceId: d, kind: 'container-node' as const, osId: 'red-hat-enterprise-linux', osVersion: '9', cores: 3, memoryGB: 256, storage: [{ deviceId: 'a1', via: 'npiv' as const, usableTB: 2 }] })),
    { id: 'clean', name: 'cleanroom', deviceId: 'h3', kind: 'lpar', osId: 'suse-sles', osVersion: '15 SP7', cores: 2, memoryGB: 512, purpose: 'test', storage: [{ deviceId: 'a2', via: 'npiv', usableTB: 5 }] },
  ],
  workloads: [
    { id: 's4', name: 'SAP S/4HANA', productId: 'sap-s4hana', criticality: 'mission', members: [{ partitionId: 'hdb1', tier: 'db' }, { partitionId: 'as1', tier: 'app' }, { partitionId: 'as2', tier: 'app' }], rpoTargetMin: 15, rtoTargetMin: 480 },
    { id: 'portal', name: 'Supplier portal', criticality: 'business', members: ['w1', 'w2', 'w3'].map((partitionId) => ({ partitionId, tier: 'all' as const })), rpoTargetMin: 60, rtoTargetMin: 1440 },
  ],
  links: [
    ...['h1', 'h2', 'a1'].flatMap((d) => both(d, 's0A', 's0B', 64)), ...['h3', 'a2'].flatMap((d) => both(d, 's1A', 's1B', 64)), ...both('tl', 's1A', 's1B', 32),
    ...['h1', 'h2', 'f01', 'f02'].flatMap((d) => lan(d, 'n01', 'n02')), ...['h3', 'f11', 'f12'].flatMap((d) => lan(d, 'n11', 'n12')),
    { id: 'line1', a: 'n01', b: 'n11', kind: 'dark-fibre', purpose: 'wan', speedGb: 100, distanceKm: 85, encrypted: true }, { id: 'line2', a: 'n02', b: 'n12', kind: 'dark-fibre', purpose: 'wan', speedGb: 100, distanceKm: 92, encrypted: true },
    { id: 'rep', a: 'a1', b: 'a2', kind: 'dark-fibre', purpose: 'replication', count: 2, speedGb: 32, distanceKm: 85, encrypted: true },
  ],
  protections: [
    { id: 'hsr', name: 'HANA cluster in Zurich', kind: 'cluster-ha', productId: 'sap-hana', scope: { partitionIds: ['hdb1'] }, fromDeviceId: 'h1', toDeviceId: 'h2', automated: true, lastTested: '2026-09-12' },
    { id: 'hdr', name: 'HANA replication to Basel', kind: 'db-replication', productId: 'sap-hana', scope: { partitionIds: ['hdb1'] }, fromDeviceId: 'h1', toDeviceId: 'h3', toSiteId: 'm2', rpoMin: 1, automated: true, lastTested: '2026-09-12' },
    { id: 'pbr', name: 'Policy-based replication', kind: 'async-mirror', scope: { partitionIds: ['as1', 'as2', 'w1', 'w2', 'w3'] }, fromDeviceId: 'a1', toDeviceId: 'a2', toSiteId: 'm2', rpoMin: 5, automated: true, lastTested: '2026-09-12' },
    { id: 'rst', name: 'VM Recovery Manager', kind: 'restart-ha', productId: 'ibm-vmrm-ha', scope: { partitionIds: ['as1', 'as2', 'w1', 'w2', 'w3'] }, automated: true },
    { id: 'sgc', name: 'Safeguarded copies', kind: 'immutable-snapshot', scope: { partitionIds: [], deviceIds: ['a1'] }, fromDeviceId: 'a1', everyMin: 240, retentionDays: 35, immutable: true },
    { id: 'bck', name: 'Nightly backup to Basel', kind: 'backup-tape', productId: 'ibm-storage-protect', scope: { partitionIds: ['hdb1', 'as1', 'as2', 'w1', 'w2', 'w3'] }, toDeviceId: 'tl', toSiteId: 'm2', everyMin: 1440, retentionDays: 90, offline: true, lastTested: '2026-10-20' },
  ],
  software: [
    { id: 'def', productId: 'ibm-storage-defender', on: { kind: 'environment' } }, { id: 'ans', productId: 'red-hat-ansible', on: { kind: 'environment' } }, { id: 'ins', productId: 'ibm-instana', on: { kind: 'environment' } },
    { id: 'ver', productId: 'ibm-verify', label: 'Multi-factor sign-in for all administrators', on: { kind: 'environment' } }, { id: 'ocp', productId: 'red-hat-openshift', version: '4.22', on: { kind: 'site', id: 'm1' } },
    { id: 'cln', label: 'Isolated recovery area', on: { kind: 'device', id: 'h3' } },
  ],
}

/** Carolina Commerce Bank: two mainframes sharing data over two DS8000 systems, a distant copy, and one image that was left behind. */
export const bankInput: EnvironmentInput = {
  schema: 1, name: 'Carolina Commerce Bank', industry: 'Banking',
  sites: [{ id: 'b1', name: 'Charlotte', role: 'production' }, { id: 'b2', name: 'Fort Mill', role: 'production', distanceKm: 25 }, { id: 'b3', name: 'Dallas', role: 'dr', kind: 'colo', distanceKm: 1500 }],
  devices: [
    { id: 'z1', name: 'CEC1', siteId: 'b1', productId: 'ibm-z16', config: { coresInstalled: 20, coresActive: 8, memoryGB: 1024 } }, { id: 'z2', name: 'CEC2', siteId: 'b2', productId: 'ibm-z16', config: { coresInstalled: 20, coresActive: 8, memoryGB: 1024 } }, { id: 'z3', name: 'CEC3', siteId: 'b3', productId: 'ibm-z15', config: { coresInstalled: 20, coresActive: 2, memoryGB: 1024 } },
    ...['b1', 'b2', 'b3'].map((siteId, i) => ({ id: `ds${i + 1}`, name: `DS8K-${i + 1}`, siteId, productId: 'ibm-ds8a50', config: { usableTB: 300, usedTB: 180, encrypted: true } })),
    ...['b1', 'b2', 'b3'].flatMap((siteId, i) => ['A', 'B'].map((f) => ({ id: `fi${i + 1}${f}`, name: `FICON-${i + 1}${f}`, siteId, productId: 'ibm-san64b-7' }))),
    { id: 'vt1', name: 'TS77-1', siteId: 'b1', productId: 'ibm-ts7770' }, { id: 'vt3', name: 'TS77-3', siteId: 'b3', productId: 'ibm-ts7770' },
  ],
  partitions: [
    { id: 'sya', name: 'SYSA', deviceId: 'z1', kind: 'lpar', osId: 'ibm-zos', osVersion: '3.1', cores: 6, memoryGB: 512, storage: [{ deviceId: 'ds1', via: 'ficon', usableTB: 90 }] },
    { id: 'syb', name: 'SYSB', deviceId: 'z2', kind: 'lpar', osId: 'ibm-zos', osVersion: '2.5', cores: 6, memoryGB: 512, storage: [{ deviceId: 'ds1', via: 'ficon', usableTB: 90 }] },
  ],
  workloads: [{ id: 'core', name: 'Core banking', criticality: 'mission', members: [{ partitionId: 'sya', tier: 'all' }, { partitionId: 'syb', tier: 'all' }], rpoTargetMin: 0, rtoTargetMin: 240 }],
  links: [
    ...[['z1', 'ds1', '1'], ['z2', 'ds2', '2'], ['z3', 'ds3', '3']].flatMap(([z, ds, n]) => [...both(z!, `fi${n}A`, `fi${n}B`, 32, 'ficon'), ...both(ds!, `fi${n}A`, `fi${n}B`, 32, 'ficon')]),
    ...(['A', 'B'] as const).map((fabric): Link => ({ id: `isl${fabric}`, a: `fi1${fabric}`, b: `fi2${fabric}`, kind: 'dark-fibre', purpose: 'isl', fabric, speedGb: 32, count: 2, distanceKm: 25, encrypted: true })),
    { id: 'cf', a: 'z1', b: 'z2', kind: 'coupling', purpose: 'replication', count: 4, distanceKm: 25 }, { id: 'pprc', a: 'ds1', b: 'ds2', kind: 'dark-fibre', purpose: 'replication', count: 4, speedGb: 32, distanceKm: 25, encrypted: true },
    { id: 'gm', a: 'ds2', b: 'ds3', kind: 'wan', purpose: 'replication', count: 2, speedGb: 10, distanceKm: 1500, encrypted: false },
  ],
  protections: [
    { id: 'hs', name: 'HyperSwap', kind: 'active-active', scope: { partitionIds: ['sya', 'syb'] }, fromDeviceId: 'ds1', toDeviceId: 'ds2', toSiteId: 'b2', rpoMin: 0, automated: true, lastTested: '2026-06-06' },
    { id: 'gmp', name: 'Global Mirror to Dallas', kind: 'async-mirror', scope: { partitionIds: ['sya', 'syb'] }, fromDeviceId: 'ds2', toDeviceId: 'ds3', toSiteId: 'b3', rpoMin: 1, automated: true, lastTested: '2026-06-06' },
    { id: 'plex', name: 'Parallel Sysplex', kind: 'cluster-ha', scope: { partitionIds: ['sya', 'syb'] }, automated: true, lastTested: '2026-06-06' },
    { id: 'vtb', name: 'Backups to virtual tape', kind: 'backup-vtl', scope: { partitionIds: ['sya', 'syb'] }, toDeviceId: 'vt3', toSiteId: 'b3', everyMin: 1440, retentionDays: 60, lastTested: '2026-06-06' },
  ],
}

/** Brook and Vale Dental: virtual machines on two hosts and a Pure array, with Veeam writing to a server in the same room. */
export const brookInput: EnvironmentInput = {
  schema: 1, name: 'Brook and Vale Dental', industry: 'Healthcare',
  sites: [{ id: 'o', name: 'Head office', role: 'production', powerFeeds: 1, ups: true, generator: false }],
  devices: [
    { id: 'e1', name: 'HOST1', siteId: 'o', productId: 'dell-poweredge-r760', config: { coresInstalled: 32, memoryGB: 256 } }, { id: 'e2', name: 'HOST2', siteId: 'o', productId: 'dell-poweredge-r760', config: { coresInstalled: 32, memoryGB: 256 } },
    { id: 'pure', name: 'PURE-1', siteId: 'o', productId: 'pure-flasharray-x', config: { usableTB: 50, usedTB: 20 } }, { id: 'sw', name: 'SWITCH-1', siteId: 'o', productId: 'cisco-nexus-93180yc-fx3' },
    { id: 'repo', name: 'VEEAM-REPO', siteId: 'o', category: 'backup-appliance', label: 'Veeam repository server', config: { usableTB: 60 } },
  ],
  partitions: [
    { id: 'sql', name: 'SQL01', deviceId: 'e1', kind: 'vm', osId: 'windows-server', osVersion: '2022', memoryGB: 128, storage: [{ deviceId: 'pure', via: 'iscsi', usableTB: 6 }] },
    { id: 'pms', name: 'PRACTICE', deviceId: 'e2', kind: 'vm', osId: 'windows-server', osVersion: '2022', memoryGB: 96, storage: [{ deviceId: 'pure', via: 'iscsi', usableTB: 2 }] }, { id: 'fil', name: 'FILES', deviceId: 'e2', kind: 'vm', osId: 'windows-server', osVersion: '2016', memoryGB: 96, storage: [{ deviceId: 'pure', via: 'iscsi', usableTB: 8 }] },
  ],
  workloads: [{ id: 'pm', name: 'Practice management', criticality: 'mission', members: [{ partitionId: 'sql', tier: 'db' }, { partitionId: 'pms', tier: 'app' }] }, { id: 'fs', name: 'File shares', criticality: 'business', members: [{ partitionId: 'fil' }] }],
  links: ['e1', 'e2', 'pure', 'repo'].flatMap((d) => lan(d, 'sw')),
  protections: [
    { id: 'ha', name: 'vSphere HA', kind: 'restart-ha', productId: 'vmware-vsphere', scope: { partitionIds: ['sql', 'pms', 'fil'] }, automated: true },
    { id: 'vee', name: 'Veeam nightly', kind: 'backup-disk', productId: 'veeam', scope: { partitionIds: ['sql', 'pms', 'fil'] }, toDeviceId: 'repo', toSiteId: 'o', everyMin: 1440, retentionDays: 14 },
  ],
  software: [{ id: 'vs', productId: 'vmware-vsphere', version: '8.0', on: { kind: 'site', id: 'o' } }, { id: 'vm', productId: 'veeam', on: { kind: 'site', id: 'o' } }],
}

/** What a hurried paste gives: one site, no cabling, two machines nobody recognised, and nothing about protection. */
export const messyInput: EnvironmentInput = {
  schema: 1, name: 'Pasted list', sites: [{ id: 'x', name: 'Main site', role: 'production' }],
  devices: [
    { id: 'd1', name: 'AS400', siteId: 'x', productId: 'ibm-power-s814' }, { id: 'd2', name: 'blackbox-01', siteId: 'x', label: 'black box in the corner' }, { id: 'd3', name: 'NAS', siteId: 'x', label: 'QNAP 8 bay', category: 'file-object-storage' },
    { id: 'd4', name: 'srv-dc1', siteId: 'x', category: 'server', label: 'tower server' },
  ],
  partitions: [{ id: 'i1', name: 'S10ABCD', deviceId: 'd1', kind: 'lpar', osId: 'ibm-i', osVersion: 'V7R2' }, { id: 'dc', name: 'DC1', deviceId: 'd4', kind: 'bare-metal', osId: 'windows-server' }],
  workloads: [{ id: 'erp', name: 'Order entry', productId: 'jde-world', criticality: 'mission', members: [{ partitionId: 'i1' }] }],
}

export const harbour = () => Environment.parse(harbourInput)
export const meridian = () => Environment.parse(meridianInput)
export const bank = () => Environment.parse(bankInput)
export const brook = () => Environment.parse(brookInput)
export const messy = () => Environment.parse(messyInput)
