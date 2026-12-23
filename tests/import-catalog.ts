import { Catalog } from '@/catalog/load'
import { Product, type CatalogFile } from '@/catalog/schema'
import { importText } from '@/import'
import type { ImportResult } from '@/import'
import { checkReferences, Environment, type Device } from '@/model/environment'
import type { z } from 'zod'

/** A small catalog for the importer tests, so that new research does not break them. The names are real; nothing else here should be relied on. */
type Input = z.input<typeof Product>
const p = (id: string, vendor: string, name: string, category: Input['category'], aliases: string[] = [], more: Partial<Input> = {}): Input => ({
  id, vendor, name, category, aliases, family: name.replace(/^(?:IBM|Dell|NetApp|Fortinet|Cisco|VMware|Microsoft|Oracle|Precisely|Veeam)\s+/, ''), status: 'current',
  oneLiner: 'A product that exists only in the tests.', explain: 'Enough words to satisfy the schema, and nothing that a client could ever read, because this catalog is only used by the tests.', ...more,
})
const protocols = (value: string): Partial<Input> => ({ specs: [{ group: 'Host', label: 'Protocols', value, src: ['s1'], confidence: 'verified' }] })

const products: Input[] = [
  p('ibm-power-s1022', 'IBM', 'IBM Power S1022 (9105-22A)', 'server', ['S1022'], { machineTypes: ['9105-22A'] }), p('ibm-power-s1022s', 'IBM', 'IBM Power S1022s (9105-22B)', 'server', ['S1022s'], { machineTypes: ['9105-22B'] }),
  p('ibm-power-s1024', 'IBM', 'IBM Power S1024 (9105-42A)', 'server', ['S1024'], { machineTypes: ['9105-42A'] }), p('ibm-power-s924', 'IBM', 'IBM Power S924 (9009-42A)', 'server', ['S924'], { machineTypes: ['9009-42A', '9009-42G'] }),
  p('ibm-power-s922', 'IBM', 'IBM Power S922 (9009-22A)', 'server', ['S922'], { machineTypes: ['9009-22A'] }), p('ibm-power-s914', 'IBM', 'IBM Power S914 (9009-41A)', 'server', ['S914'], { machineTypes: ['9009-41A'] }), p('ibm-power-s814', 'IBM', 'IBM Power S814 (8286-41A)', 'server', ['S814'], { machineTypes: ['8286-41A'] }),
  p('dell-poweredge-r760', 'Dell', 'Dell PowerEdge R760', 'server', ['R760', 'PowerEdge R760', 'Dell R760']), p('hpe-dl380-gen11', 'HPE', 'HPE ProLiant DL380 Gen11', 'server', ['DL380', 'DL380 Gen11']),
  p('ibm-flashsystem-5035', 'IBM', 'IBM FlashSystem 5035', 'storage-array', ['FS5035']), p('ibm-flashsystem-5200', 'IBM', 'IBM FlashSystem 5200', 'storage-array', ['FS5200']), p('ibm-flashsystem-7300', 'IBM', 'IBM FlashSystem 7300', 'storage-array', ['FS7300']), p('ibm-flashsystem-9500', 'IBM', 'IBM FlashSystem 9500', 'storage-array', ['FS9500']),
  p('ibm-storwize-v5000', 'IBM', 'IBM Storwize V5000', 'storage-array', ['V5000', 'V5030']), p('ibm-storwize-v7000', 'IBM', 'IBM Storwize V7000', 'storage-array', ['V7000']), p('ibm-ds8870', 'IBM', 'IBM DS8870', 'storage-array', ['DS8870']),
  p('netapp-fas', 'NetApp', 'NetApp FAS', 'storage-array', ['FAS2750'], protocols('NFS, SMB, S3, Fibre Channel, iSCSI')), p('dell-unity-xt', 'Dell', 'Dell Unity XT', 'storage-array', ['Unity XT', 'Unity 480'], protocols('Fibre Channel, iSCSI, NFS, SMB')),
  p('ibm-san24b-6', 'IBM', 'IBM Storage Networking SAN24B-6', 'san-switch', ['SAN24B-6']), p('ibm-san64b-7', 'IBM', 'IBM Storage Networking SAN64B-7', 'san-switch', ['SAN64B-7']),
  p('ibm-ts4300', 'IBM', 'IBM TS4300 Tape Library', 'tape-library', ['TS4300']), p('ibm-hmc', 'IBM', 'IBM Hardware Management Console', 'management-console', ['HMC']),
  p('cisco-catalyst-9500', 'Cisco', 'Cisco Catalyst 9500', 'lan-switch', ['Catalyst 9500', 'C9500']), p('fortinet-fortigate-600f', 'Fortinet', 'Fortinet FortiGate 600F', 'firewall', ['FortiGate 600F']),
  p('ibm-i', 'IBM', 'IBM i', 'os', ['IBM i', 'OS/400']), p('ibm-aix', 'IBM', 'IBM AIX', 'os', ['AIX']), p('ibm-vios', 'IBM', 'IBM PowerVM Virtual I/O Server', 'virtualization-management', ['VIOS']),
  p('red-hat-enterprise-linux', 'Red Hat', 'Red Hat Enterprise Linux', 'os', ['RHEL']), p('windows-server', 'Microsoft', 'Microsoft Windows Server', 'os', ['Windows Server', 'Windows']), p('vmware-vsphere', 'Broadcom', 'VMware vSphere (ESX and vCenter)', 'hypervisor', ['vSphere', 'VMware', 'ESXi', 'VMware vSphere']),
  p('jde-enterpriseone', 'Oracle', 'JD Edwards EnterpriseOne', 'application', ['JD Edwards', 'JDE', 'EnterpriseOne']), p('oracle-database', 'Oracle', 'Oracle Database', 'database', ['Oracle Database', 'Oracle DB', 'Oracle']),
  p('precisely-assure-mimix', 'Precisely', 'Precisely Assure MIMIX', 'ha-dr', ['MIMIX']), p('ibm-powerha-i', 'IBM', 'IBM PowerHA SystemMirror for i', 'ha-dr', ['PowerHA']), p('veeam', 'Veeam', 'Veeam Data Platform', 'backup', ['Veeam']), p('ibm-brms', 'IBM', 'IBM Backup, Recovery and Media Services for i', 'backup', ['BRMS']),
  p('azure', 'Microsoft', 'Microsoft Azure', 'cloud-provider', ['Azure', 'ExpressRoute']), p('ibm-power-virtual-server', 'IBM', 'IBM Power Virtual Server', 'cloud-compute', ['PowerVS', 'Power Virtual Server']),
]
export const small = new Catalog([{ scope: 'test', checked: '2026-12-22', sources: [], products: products.map((x) => Product.parse(x)) } as unknown as CatalogFile])

/** Every result must satisfy the model, whatever was pasted. */
export function sound(r: ImportResult): ImportResult {
  Environment.parse(r.env)
  const broken = checkReferences(r.env)
  if (broken.length) throw new Error(broken.join('\n'))
  return r
}
export const read = (text: string, catalog: Catalog = small) => sound(importText(text, catalog))

/** Machines the text led to, without the plain network switches drawn so that things can work. */
export const machines = (r: ImportResult): Device[] => r.env.devices.filter((x) => x.label !== 'Network switch, not described')
export const models = (r: ImportResult) => machines(r).map((x) => x.productId ?? `? ${x.label}`).sort()
export const siteOf = (r: ImportResult, x: Device) => r.env.sites.find((s) => s.id === x.siteId)!
export const named = (r: ImportResult, name: string) => r.env.devices.find((x) => x.name === name)
export const said = (r: ImportResult) => r.assumed.map((a) => a.text).join('\n')
