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
