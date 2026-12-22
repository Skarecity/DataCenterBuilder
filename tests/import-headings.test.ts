import { describe, expect, it } from 'vitest'
import { loadCatalog } from '@/catalog/node'
import { read } from './import-catalog'

/** The first column of a list can be called anything, also something that is a command elsewhere. */
const real = loadCatalog()
const rows = Array.from({ length: 12 }, (_, i) => `srv${i + 1},Dell PowerEdge R740,SN${1000 + i},Dayton,R${1 + (i >> 2)},${2 + (i % 4) * 2}`)
const servers = (t: string) => read(t, real).env
const good = (t: string) => { const e = servers(t); expect(e.devices.filter((d) => d.productId === 'dell-poweredge-r740').map((d) => d.name)).toHaveLength(12); expect(e.racks.map((r) => r.name)).toEqual(['R1', 'R2', 'R3']); expect(e.name).not.toMatch(/Model/) }

describe('the heading of a list', () => {
  it.each(['Hostname', 'Version', 'Host Name', 'Name', 'Server'])('can start with %s', (h) => {
    good(`${h},Model,Serial,Location,Rack,U\n${rows.join('\n')}`)
    good(`${h}\tModel\tSerial\tLocation\tRack\tU\n${rows.map((r) => r.replace(/,/g, '\t')).join('\n')}`)
  })
  it('may have more columns that say nothing than columns that do', () => {
    good(`Hostname,Model,Serial,Location,Rack,U,OS,Tag 1,PO line,Buyer,Dept head,Wave,Color,Slot id,Batch,Lease ref,Checked\n${rows.map((r) => `${r},RHEL 8.6,a,b,c,d,e,f,g,h,i,j`).join('\n')}`)
  })
})

describe('a list with a remark beside each machine', () => {
  const { env } = read(['Asset Tag,What,Qty,Where is it,Owner,Status,Notes', 'A1,IBM 9009-42A,2,Akron,Midrange,Active,"prod, IBM i 7.4"', 'A2,IBM 9009-22A,1,Toledo,Midrange,Active,MIMIX target', 'A3,TS4300,1,Akron,Midrange,Active,BRMS', 'A4,Storwize V5000,1,Akron,Storage,Active,"DECOM 11/22, waiting on pickup"', 'A5,Dell R750,3,Akron,Wintel,Active,ESXi 7', 'A6,Dell R740xd,1,Akron,Wintel,Active,Veeam repo', 'A7,Power S814,1,Akron,Midrange,Retired,', 'A8,FlashSystem 5300,1,Akron,Storage,On order,'].join('\n'), real)
  const id = (product: string) => env.devices.filter((d) => d.productId === product)
  it('knows what "What" and "Where is it" hold', () => {
    expect(id('ibm-power-s924')).toHaveLength(2); expect(id('dell-poweredge-r750')).toHaveLength(3)
    expect(env.sites.map((s) => s.name)).toEqual(['Akron', 'Toledo'])
    expect(env.partitions.filter((p) => p.osId === 'ibm-i' && p.osVersion === '7.4')).toHaveLength(2)
  })
  it('leaves out what is gone or has not arrived', () => { for (const p of ['ibm-storwize-v5000', 'ibm-power-s814', 'ibm-flashsystem-5300']) expect(id(p), p).toEqual([]) })
  it('sends each copy the way the remark says', () => {
    const p = (kind: string) => env.protections.find((x) => x.kind === kind)!
    expect(p('logical-replication').toDeviceId).toBe(id('ibm-power-s922')[0]!.id); expect(env.devices.find((d) => d.id === p('logical-replication').fromDeviceId)!.productId).toBe('ibm-power-s924')
    expect(p('backup-disk')).toMatchObject({ productId: 'veeam', toDeviceId: id('dell-poweredge-r740')[0]!.id, assumed: [] })
    expect(p('backup-tape').productId).toBe('ibm-brms')
  })
  it('does not take "in use since the old one was retired" for retired', () => { expect(read('Name,Model,Location,Notes\nP1,IBM Power S1024,Akron,Replaced the retired S914 in 2023\nP2,IBM Power S1022,Akron,removed from rack 3 and now in rack 4', real).env.devices.filter((d) => /^P\d/.test(d.name))).toHaveLength(2) })
})
