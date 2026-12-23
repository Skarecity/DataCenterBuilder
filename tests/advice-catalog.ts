import type { LimitId } from '@/catalog/registry'
import { Catalog } from '@/catalog/load'
import { Product, type CatalogFile } from '@/catalog/schema'
import type { z } from 'zod'

/**
 * A small catalog for the advice tests, so that a new support date in the real one does not break them.
 * Dates are chosen around TODAY and are close to the real ones, but nothing outside these tests may rely on them.
 */
export const TODAY = '2026-12-22'
type Input = z.input<typeof Product>
const src = ['s1'], confidence = 'verified' as const
const p = (id: string, name: string, category: Input['category'], x: Partial<Input> & { eos?: string } = {}): Input => {
  const { eos, ...rest } = x
  return {
    id, name, category, vendor: 'Test', family: name, status: 'current', oneLiner: 'A product that exists only in the tests.', explain: 'Enough words to satisfy the schema, and nothing that a client could ever read on a screen anywhere in the tool.',
    ...(eos ? { lifecycle: { endOfSupport: eos, src, confidence } } : {}), ...rest,
  }
}
const v = (version: string, endOfSupport?: string, endOfExtendedSupport?: string, requires: string[] = [], ga = '2020-01-01') => ({
  version, ga, requires, src, confidence, ...(endOfSupport ? { endOfSupport } : {}), ...(endOfExtendedSupport ? { endOfExtendedSupport } : {}),
  status: (endOfSupport && endOfSupport < TODAY ? (endOfExtendedSupport && endOfExtendedSupport > TODAY ? 'extended' : 'unsupported') : 'supported') as 'extended' | 'unsupported' | 'supported',
})
const add = (id: string, unlocks: string[]) => ({ id, name: id, type: 'feature' as const, adds: 'Something useful.', unlocks, src, confidence })
const works = (id: string, minVersion?: string, note?: string) => ({ with: id, support: 'supported' as const, src, confidence, ...(minVersion ? { minVersion } : {}), ...(note ? { note } : {}) })
const flash = ['point-in-time-copy', 'immutable-copy', 'async-replication', 'sync-replication', 'active-active-storage', 'inline-compression', 'ransomware-detection', 'encryption-at-rest']

export const products: Input[] = [
  p('ibm-power-s1122', 'IBM Power S1122', 'server', { physical: { rackUnits: 2, maxW: 1600, weightKg: 30, src, confidence } }),
  p('ibm-power-s1124', 'IBM Power S1124', 'server', { physical: { rackUnits: 4, maxW: 2400, weightKg: 45, src, confidence } }),
  p('ibm-power-e1180', 'IBM Power E1180', 'server'),
  p('ibm-power-s1022', 'IBM Power S1022', 'server', { status: 'withdrawn', successor: 'ibm-power-s1122' }),
  p('ibm-power-s924', 'IBM Power S924 (9009-42A)', 'server', { status: 'end-of-support', eos: '2026-01-31', successor: 'ibm-power-s1024', machineTypes: ['9009-42A'], physical: { rackUnits: 4, maxW: 2300, weightKg: 40, src, confidence } }),
  p('ibm-power-s924-g', 'IBM Power S924 (9009-42G)', 'server', { status: 'withdrawn', successor: 'ibm-power-s1022', machineTypes: ['9009-42G'] }),
  p('ibm-power-s814', 'IBM Power S814', 'server', { status: 'end-of-support', eos: '2024-05-31', successor: 'ibm-power-s924', compat: [works('ibm-i', '7.1 TR8 or 7.2', 'Runs 7.1 to 7.4. Does not run 7.5 or 7.6.')] }),
  p('ibm-z15', 'IBM z15', 'mainframe', { status: 'withdrawn', eos: '2029-12-31', successor: 'ibm-z16' }),
  p('ibm-z16', 'IBM z16', 'mainframe', { successor: 'ibm-z17' }), p('ibm-z17', 'IBM z17', 'mainframe'),
  p('dell-poweredge-r760', 'Dell PowerEdge R760', 'server', { physical: { rackUnits: 2, maxW: 1400, weightKg: 35, src, confidence } }),
  p('ibm-storwize-v5000', 'IBM Storwize V5000', 'storage-array', { status: 'end-of-support', eos: '2025-03-31', successor: 'ibm-flashsystem-5600', capabilities: ['point-in-time-copy'] }),
  p('ibm-flashsystem-7200', 'IBM FlashSystem 7200', 'storage-array', { status: 'withdrawn', eos: '2029-06-30', successor: 'ibm-flashsystem-7600', capabilities: flash }),
  p('ibm-flashsystem-5600', 'IBM FlashSystem 5600', 'storage-array', { capabilities: flash, physical: { rackUnits: 1, maxW: 800, weightKg: 20, src, confidence } }),
  p('ibm-flashsystem-7600', 'IBM FlashSystem 7600', 'storage-array', { capabilities: flash }),
  p('ibm-ds8a50', 'IBM DS8A50', 'storage-array', { capabilities: ['immutable-copy', 'point-in-time-copy', 'sync-replication', 'async-replication', 'encryption-at-rest', 'active-active-storage'] }),
  p('dell-unity-xt', 'Dell Unity XT', 'storage-array', { capabilities: ['point-in-time-copy', 'async-replication'], successor: 'dell-powerstore' }),
  p('dell-powerstore', 'Dell PowerStore', 'storage-array', { capabilities: ['point-in-time-copy'], addOns: [add('secure-snap', ['immutable-copy']), add('metro', ['active-active-storage', 'sync-replication']), add('async', ['async-replication'])] }),
  p('pure-flasharray-x', 'Pure FlashArray//X', 'storage-array', { capabilities: ['point-in-time-copy', 'inline-compression'], addOns: [add('safemode', ['immutable-copy']), add('activecluster', ['active-active-storage', 'sync-replication']), add('activedr', ['async-replication'])] }),
  p('ibm-san24b-6', 'IBM SAN24B-6', 'san-switch'), p('ibm-san64b-7', 'IBM SAN64B-7', 'san-switch'),
  p('ibm-hmc-7063-cr2', 'IBM HMC 7063-CR2', 'management-console'), p('ibm-ts4300', 'IBM TS4300', 'tape-library'), p('ibm-ts7770', 'IBM TS7770', 'virtual-tape', { capabilities: ['immutable-copy'] }),
  p('cisco-catalyst-9500', 'Cisco Catalyst 9500', 'lan-switch'), p('cisco-nexus-93180yc-fx3', 'Cisco Nexus 93180YC-FX3', 'lan-switch'), p('fortinet-fortigate-600f', 'Fortinet FortiGate 600F', 'firewall'), p('palo-alto-pa-5400', 'Palo Alto PA-5400', 'firewall'),
  p('ibm-i', 'IBM i', 'os', { versions: [v('7.6', undefined, undefined, ['Power10 or later', 'Upgrade from 7.4 or 7.5 only'], '2025-04-18'), v('7.5', undefined, undefined, ['Power9 or later', 'Upgrade from 7.3 or 7.4'], '2022-05-10'), v('7.4', '2026-09-30', '2029-09-30', ['POWER8 to Power11', 'Upgrade from 7.2 or 7.3']), v('7.3', '2023-09-30', '2028-09-30', ['POWER7 to Power10']), v('7.1', '2018-04-30', '2024-04-30')] }),
  p('ibm-aix', 'IBM AIX', 'os', { versions: [v('7.3 TL3', '2027-12-31'), v('7.3 TL4', '2029-12-31', undefined, [], '2024-12-01'), v('7.2 TL5', '2027-06-30'), v('7.1 TL5', '2023-04-30')] }),
  p('ibm-vios', 'IBM VIOS', 'virtualization-management', { versions: [v('4.1.2', '2029-12-31', undefined, [], '2025-12-01'), v('3.1.4', '2026-04-30', '2028-04-30')] }),
  p('ibm-zos', 'IBM z/OS', 'os', { versions: [v('3.2', '2030-09-30', undefined, [], '2025-09-30'), v('3.1', '2028-12-31', undefined, [], '2023-09-30'), v('2.5', '2026-09-30', '2029-09-30')] }),
  p('red-hat-enterprise-linux', 'Red Hat Enterprise Linux', 'os', { versions: [v('9', '2032-05-31', '2036-05-31', [], '2022-05-18'), v('8', '2029-05-31', '2033-05-31'), v('7', '2024-06-30', '2029-05-31')] }),
  p('suse-sles', 'SUSE Linux Enterprise Server', 'os', { versions: [v('15 SP7', '2031-07-31')] }),
  p('windows-server', 'Microsoft Windows Server', 'os', { versions: [v('2025', '2034-11-14', undefined, [], '2024-11-01'), v('2022', '2031-10-14'), v('2016', '2027-01-12', '2030-01-08')] }),
  p('vmware-vsphere', 'VMware vSphere', 'hypervisor', { capabilities: ['live-mobility', 'local-ha'], versions: [v('9.1', '2029-08-12', undefined, [], '2026-05-12'), v('8.0', '2027-10-11'), v('7.0', '2025-10-02', '2027-04-02')] }),
  p('red-hat-openshift', 'Red Hat OpenShift', 'container-platform', { capabilities: ['containers', 'local-ha'], versions: [v('4.22', '2029-12-31', undefined, [], '2026-06-09'), v('4.16', '2025-12-27', '2027-06-27')] }),
  p('ibm-brms', 'IBM BRMS', 'backup'), p('veeam', 'Veeam', 'backup', { addOns: [add('hardened', ['immutable-copy'])] }), p('rubrik', 'Rubrik', 'cyber-resilience', { capabilities: ['immutable-copy', 'offsite-backup'] }),
  p('ibm-storage-defender', 'IBM Storage Defender', 'cyber-resilience', { capabilities: ['ransomware-detection', 'clean-room-recovery'] }), p('ibm-storage-protect', 'IBM Storage Protect', 'backup'),
  p('ibm-powerha-i', 'IBM PowerHA for i', 'ha-dr'), p('ibm-powerha-aix', 'IBM PowerHA for AIX', 'ha-dr'), p('ibm-db2-mirror', 'IBM Db2 Mirror', 'ha-dr'), p('precisely-assure-mimix', 'Assure MIMIX', 'ha-dr', { capabilities: ['logical-replication'] }), p('maxava-ha', 'Maxava HA', 'ha-dr'),
  p('ibm-vmrm-ha', 'IBM VM Recovery Manager HA', 'ha-dr', { capabilities: ['local-ha'] }), p('ibm-vmrm-dr', 'IBM VM Recovery Manager DR', 'ha-dr', { capabilities: ['dr-orchestration'] }),
  p('ibm-power-virtual-server', 'IBM Power Virtual Server', 'cloud-compute', { capabilities: ['cloud-dr'] }), p('ibm-cloud', 'IBM Cloud', 'cloud-provider'), p('ibm-cloud-object-storage', 'IBM Cloud Object Storage', 'cloud-storage', { capabilities: ['immutable-copy', 'offsite-backup'] }),
  p('red-hat-ansible', 'Red Hat Ansible', 'automation', { capabilities: ['automation'] }), p('hashicorp-terraform', 'Terraform', 'automation', { capabilities: ['infrastructure-as-code'] }), p('ibm-instana', 'IBM Instana', 'observability', { capabilities: ['observability'] }), p('ibm-storage-insights', 'IBM Storage Insights', 'observability', { capabilities: ['observability'] }),
  p('ibm-verify', 'IBM Verify', 'security', { capabilities: ['mfa'] }), p('ibm-powersc', 'IBM PowerSC', 'security', { addOns: [add('mfa', ['mfa'])] }),
  p('jde-enterpriseone', 'JD Edwards EnterpriseOne', 'application', { compat: [works('ibm-i', '7.4', '7.4 and 7.5 only.')] }), p('manhattan-wms', 'Manhattan WMS', 'application'), p('oracle-database', 'Oracle Database', 'database'), p('sap-hana', 'SAP HANA', 'database'), p('sap-s4hana', 'SAP S/4HANA', 'application'),
  p('websphere-application-server', 'WebSphere Application Server', 'middleware', { compat: [works('red-hat-openshift')] }), p('jde-world', 'JD Edwards World', 'application', { status: 'end-of-support', eos: '2025-04-30' }),
]
const limits: [LimitId, number][] = [['sync-rtt-max-ms-hyperswap', 1], ['sync-rtt-max-ms-metro-mirror', 3], ['sync-practical-km', 100], ['fibre-latency-us-per-km-oneway', 5], ['db2-mirror-max-m', 10000], ['rack-air-cooled-kw', 15], ['rack-static-load-kg', 1000]]

export function adviceCatalog(change: (list: Input[]) => Input[] = (x) => x): Catalog {
  const file: CatalogFile = {
    scope: 'advice-tests', researchedOn: TODAY, concepts: [], formats: [], openQuestions: [], sources: [{ id: 's1', title: 'Test source', url: 'https://example.com', kind: 'docs', accessed: TODAY }],
    products: change(products).map((x) => Product.parse(x)), limits: limits.map(([id, value]) => ({ id, label: id, value, unit: 'x', appliesTo: [], src, confidence })),
  }
  return new Catalog([file])
}
