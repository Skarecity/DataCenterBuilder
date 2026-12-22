import { readCommand, type Command } from './command'
import { assetList } from './formats/assets'
import { svEnclosures, svGroups, svNodes, svPartners, svPools, svRelationships, svSystem, svVolumes } from './formats/flashsystem'
import type { Format } from './formats/format'
import { hmcCapacity, hmcMemory, hmcPartitions, hmcProcessors, hmcSystems } from './formats/hmc'
import { aixConfig, aixLevel, ibmiFixes, ibmiStatus } from './formats/hosts'
import { ciscoInventory, switchShow, zoneShow } from './formats/network'
import { rvHosts, rvMachines } from './formats/rvtools'
import type { Line } from './types'

/** Cuts a paste into runs of one format each. Whatever no format claims is read as notes. */

export const FORMATS: Format[] = [
  hmcSystems, hmcPartitions, hmcProcessors, hmcCapacity, hmcMemory, svSystem, svEnclosures, svNodes, svPools, svVolumes, svRelationships, svGroups, svPartners,
  ibmiFixes, ibmiStatus, aixConfig, aixLevel, rvMachines, rvHosts, switchShow, zoneShow, ciscoInventory, assetList,
]
export const NOTES = { id: 'seller-notes', title: 'Notes' }

export interface Segment { format: Format; lines: Line[]; cmd?: Command }

export function segment(lines: Line[]): { blocks: Segment[]; notes: Line[] } {
  const blocks: Segment[] = [], notes: Line[] = []
  let cmd: Command | undefined, i = 0
  const drop = () => { if (cmd?.name) notes.push({ n: cmd.n, text: lines.find((l) => l.n === cmd!.n)!.text }); cmd = undefined }
  while (i < lines.length) {
    const l = lines[i]!
    if (!l.text.trim()) { notes.push(l); i++; continue }
    const command = readCommand(l.text, l.n)
    if (command) { // a new prompt keeps the host of the last one when it has none of its own
      const host = command.host ?? cmd?.host
      if (cmd && command.name) drop()
      cmd = { ...command, host }
      if (command.name || command.host) { notes.push({ n: l.n, text: '' }); i++; continue }
    }
    const f = FORMATS.map((x) => ({ x, end: x.end(lines, i, cmd) })).find((r) => r.end > i)
    if (f) { blocks.push({ format: f.x, lines: lines.slice(i, f.end), cmd }); notes.push({ n: l.n, text: '' }); i = f.end; cmd = cmd && { ...cmd, name: '' }; continue }
    drop()
    notes.push(l); i++
  }
  drop()
  return { blocks, notes: notes.sort((a, b) => a.n - b.n) }
}
