import { Environment, type EnvironmentInput } from '@/model/environment'

/**
 * Northgate Distribution (invented). A common mid-market picture: one IBM i server running the business,
 * one array, two SAN switches, tape, some VMware, a second site with nothing replicating to it but tape.
 */
export const northgateInput: EnvironmentInput = {
  schema: 1, name: 'Northgate Distribution', industry: 'Wholesale distribution',
  sites: [
    { id: 'hq', name: 'Columbus HQ', role: 'production' },
    { id: 'dr', name: 'Dayton warehouse', role: 'dr', distanceKm: 115 },
  ],
  racks: [{ id: 'r1', siteId: 'hq', name: 'Rack 1' }, { id: 'r2', siteId: 'hq', name: 'Rack 2' }],
  devices: [
    { id: 'p9', name: 'PROD-S924', siteId: 'hq', productId: 'ibm-power-s924', rackId: 'r1', config: { coresInstalled: 8, coresActive: 6, memoryGB: 512, machineType: '9009-42G' } },
    { id: 'fs', name: 'V5030', siteId: 'hq', productId: 'ibm-storwize-v5000', rackId: 'r1', config: { usableTB: 60, usedTB: 51 } },
    { id: 'swa', name: 'SAN-A', siteId: 'hq', productId: 'ibm-san24b-6', rackId: 'r1' },
    { id: 'swb', name: 'SAN-B', siteId: 'hq', productId: 'ibm-san24b-6', rackId: 'r1' },
    { id: 'hmc', name: 'HMC1', siteId: 'hq', productId: 'ibm-hmc-7063-cr2', rackId: 'r1' },
    { id: 'tape', name: 'TS4300', siteId: 'hq', productId: 'ibm-ts4300', rackId: 'r1', config: { drivesInstalled: 2 } },
    { id: 'core', name: 'CORE-1', siteId: 'hq', productId: 'cisco-catalyst-9500', rackId: 'r2' },
    { id: 'fw', name: 'EDGE-FW', siteId: 'hq', productId: 'fortinet-fortigate-600f', rackId: 'r2' },
    { id: 'esx1', name: 'ESX01', siteId: 'hq', productId: 'dell-poweredge-r760', rackId: 'r2', config: { coresInstalled: 48, memoryGB: 768 } },
    { id: 'esx2', name: 'ESX02', siteId: 'hq', productId: 'dell-poweredge-r760', rackId: 'r2', config: { coresInstalled: 48, memoryGB: 768 } },
    { id: 'unity', name: 'UNITY', siteId: 'hq', productId: 'dell-unity-xt', rackId: 'r2', config: { usableTB: 80, usedTB: 40 } },
    { id: 'p8', name: 'OLD-S814', siteId: 'dr', productId: 'ibm-power-s814', config: { coresInstalled: 6, memoryGB: 128, machineType: '8286-41A' } },
  ],
  partitions: [
    { id: 'vios1', name: 'VIOS1', deviceId: 'p9', kind: 'vios', osId: 'ibm-vios', osVersion: '3.1.4', purpose: 'infrastructure' },
    { id: 'prod', name: 'PRODI', deviceId: 'p9', kind: 'lpar', osId: 'ibm-i', osVersion: '7.3', cores: 4, memoryGB: 384, storage: [{ deviceId: 'fs', via: 'npiv', usableTB: 40 }] },
    { id: 'dev', name: 'DEVI', deviceId: 'p9', kind: 'lpar', osId: 'ibm-i', osVersion: '7.3', cores: 1, memoryGB: 64, purpose: 'development', storage: [{ deviceId: 'fs', via: 'npiv', usableTB: 8 }] },
    { id: 'web', name: 'JDEWEB', deviceId: 'esx1', kind: 'vm', osId: 'windows-server', osVersion: '2016', memoryGB: 32, storage: [{ deviceId: 'unity', via: 'fc', usableTB: 1 }] },
    { id: 'wms', name: 'WMSAPP', deviceId: 'esx2', kind: 'vm', osId: 'red-hat-enterprise-linux', osVersion: '7.9', memoryGB: 64, storage: [{ deviceId: 'unity', via: 'fc', usableTB: 4 }] },
  ],
  workloads: [
    { id: 'jde', name: 'JD Edwards', productId: 'jde-enterpriseone', criticality: 'mission', members: [{ partitionId: 'web', tier: 'web' }, { partitionId: 'prod', tier: 'db' }], rpoTargetMin: 15, rtoTargetMin: 240 },
    { id: 'wmsw', name: 'Warehouse management', productId: 'manhattan-wms', criticality: 'mission', members: [{ partitionId: 'wms', tier: 'all' }] },
  ],
  links: [
    { id: 'l1', a: 'p9', b: 'swa', kind: 'fc', purpose: 'san', fabric: 'A', speedGb: 16, count: 2 },
    { id: 'l2', a: 'p9', b: 'swb', kind: 'fc', purpose: 'san', fabric: 'B', speedGb: 16, count: 2 },
    { id: 'l3', a: 'fs', b: 'swa', kind: 'fc', purpose: 'san', fabric: 'A', speedGb: 16, count: 2 },
    { id: 'l4', a: 'fs', b: 'swb', kind: 'fc', purpose: 'san', fabric: 'B', speedGb: 16, count: 2 },
    { id: 'l5', a: 'tape', b: 'swa', kind: 'fc', purpose: 'backup', fabric: 'A', speedGb: 8, count: 2 },
    { id: 'l6', a: 'esx1', b: 'swa', kind: 'fc', purpose: 'san', fabric: 'A', speedGb: 16 },
    { id: 'l7', a: 'esx1', b: 'swb', kind: 'fc', purpose: 'san', fabric: 'B', speedGb: 16 },
    { id: 'l8', a: 'esx2', b: 'swa', kind: 'fc', purpose: 'san', fabric: 'A', speedGb: 16 },
    { id: 'l9', a: 'esx2', b: 'swb', kind: 'fc', purpose: 'san', fabric: 'B', speedGb: 16 },
    { id: 'l10', a: 'unity', b: 'swa', kind: 'fc', purpose: 'san', fabric: 'A', speedGb: 16, count: 2 },
    { id: 'l11', a: 'unity', b: 'swb', kind: 'fc', purpose: 'san', fabric: 'B', speedGb: 16, count: 2 },
    { id: 'l12', a: 'p9', b: 'core', kind: 'eth', purpose: 'lan', speedGb: 10, count: 2 },
    { id: 'l13', a: 'esx1', b: 'core', kind: 'eth', purpose: 'lan', speedGb: 25, count: 2 },
    { id: 'l14', a: 'esx2', b: 'core', kind: 'eth', purpose: 'lan', speedGb: 25, count: 2 },
    { id: 'l15', a: 'fw', b: 'core', kind: 'eth', purpose: 'lan', speedGb: 10 },
    { id: 'l16', a: 'hmc', b: 'p9', kind: 'eth', purpose: 'mgmt', speedGb: 1, count: 2 },
  ],
  protections: [
    { id: 'pt', name: 'Nightly save to tape', kind: 'backup-tape', productId: 'ibm-brms', scope: { partitionIds: ['prod', 'dev'] }, fromDeviceId: 'fs', toDeviceId: 'tape', everyMin: 1440, retentionDays: 30, offline: true, lastTested: 'never' },
    { id: 'pv', name: 'vSphere HA', kind: 'restart-ha', productId: 'vmware-vsphere', scope: { partitionIds: ['web', 'wms'] }, automated: true },
  ],
  software: [
    { id: 's1', productId: 'ibm-brms', on: { kind: 'partition', id: 'prod' } },
    { id: 's2', productId: 'vmware-vsphere', version: '7.0', on: { kind: 'site', id: 'hq' } },
  ],
}

export const northgate = (): Environment => Environment.parse(northgateInput)
