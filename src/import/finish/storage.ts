import type { Draft } from '../draft'
import { squash } from '../text'
import type { DAttach, DDevice, DPartition, DSite } from '../types'

/** Decides which array each partition keeps its data on, and how it gets there. Both are recorded as guesses unless the text says. */

const ARRAY = ['storage-array', 'storage-virtualizer'], SAN = ['san-switch', 'san-director']
const at = (d: Draft, s: DSite, ...c: string[]) => d.devices.filter((x) => x.site === s && d.is(x, ...c))
export const ownStorage = (d: Draft, x: DDevice) => d.ownDisks.has(x) || /\b(?:vxrail|nutanix|hyper-?converged|exadata|vsan)\b/i.test(`${d.catalog.nameOf(x.productId)} ${x.label ?? ''} ${x.config.notes ?? ''}`)
export const fromIbm = (d: Draft, x: DDevice) => /\bibm\b/i.test(d.catalog.product(x.productId)?.vendor ?? x.label ?? '')

/** Which array each partition keeps its data on. */
export function attachStorage(d: Draft) {
  const unclear = new Map<DSite, DPartition[]>()
  for (const p of d.partitions) {
    const host = p.device, own = !!host && (p.via === 'internal' || d.ownDisks.has(host) || ownStorage(d, host))
    if (!p.storage.length && p.kind !== 'vios' && p.diskTB !== undefined && host?.site && !d.is(host, 'cloud-compute')) {
      if (own) { p.storage.push({ device: host, via: 'internal', usableTB: p.diskTB }); continue }
      if (!at(d, host.site, ...ARRAY).length) d.ask(3, `${p.name} holds ${p.diskTB} TB, but no storage is described at ${host.site.name}. What does it keep its data on?`)
    }
    if (p.storage.length || p.kind === 'vios' || !host?.site || own || d.is(host, 'cloud-compute')) continue
    const arrays = at(d, host.site, ...ARRAY), arch = d.archOf(host)
    if (!arrays.length) continue
    const named = byVolume(d, p, arrays) ?? byDatastore(d, p, arrays)
    // Power and mainframe servers usually sit on IBM storage; x86 servers on whatever else there is
    const likely = arrays.filter((x) => fromIbm(d, x) === (arch !== 'x86')), pool = likely.length ? likely : arrays, pick = named ?? pool[0]!
    const viosHere = d.partitions.some((v) => v.device === host && v.kind === 'vios')
    const via: DAttach['via'] = p.via ?? (arch === 'x86' && d.iscsi ? 'iscsi' : arch === 'z' ? 'ficon' : arch === 'power' && viosHere ? 'npiv' : pick.reachedBy && arch !== 'power' ? pick.reachedBy : d.is(pick, 'file-object-storage') || (arch !== 'power' && filesFirst(d, pick)) ? 'nfs' : at(d, host.site, ...SAN).length || arch === 'power' ? 'fc' : 'iscsi')
    p.storage.push({ device: pick, via, usableTB: p.diskTB })
    d.assume(p, 'storage', `keeps its data on ${pick.name}`, named ? 'a volume or datastore name matches' : arrays.length === 1 ? `${pick.name} is the only array at ${host.site.name}` : `it looks the likeliest of the arrays at ${host.site.name}`)
    if (arch === 'x86' && !p.via && !pick.reachedBy && !d.iscsi && (via === 'nfs' || via === 'fc' || via === 'iscsi')) { // the notes name the array but not the way in
      const how = { nfs: 'over the network (NFS)', fc: 'over Fibre Channel', iscsi: 'over the network (iSCSI)' }[via]
      d.assume(p, 'storage protocol', `reaches ${pick.name} ${how}`, `the text does not say how, and ${via === 'nfs' ? 'this array is made to serve files over the network' : via === 'fc' ? 'there are storage switches at the same site' : 'no storage switches are described'}`)
      if (via === 'nfs') d.ask(4, `How do the ${users(d, host)} reach ${pick.name}: over the network with NFS or iSCSI, or over Fibre Channel? NFS is shown.`)
    }
    if (!named && pool.length > 1) unclear.set(host.site, [...(unclear.get(host.site) ?? []), p])
  }
  for (const [s, ps] of unclear) d.ask(6, `${s.name} has more than one array. Which servers keep their data on which${ps.length < 4 ? `, starting with ${ps.map((p) => p.name).join(' and ')}` : ''}?`)
}
/** The library lists the protocols of an array with the main one first. */
const filesFirst = (d: Draft, x: DDevice) => d.catalog.product(x.productId)?.specs.some((s) => /^protocols?$/i.test(s.label) && /^(?:nfs|smb)\b/i.test(String(s.value))) ?? false
const users = (d: Draft, x: DDevice) => (d.software.some((y) => 'at' in y.on && y.on.at === x && /vsphere|vmware|esx/i.test(`${y.productId} ${y.label}`)) ? 'VMware hosts' : 'x86 servers')

/** "hildb01_data01" belongs to hildb01. Only when no server has the full name do the letters alone decide. */
export function volumeFits(name: string, p: DPartition, all: DPartition[] = [p]): boolean {
  const v = squash(name), n = squash(p.name), stem = n.replace(/\d+$/, '')
  if (n.length > 2 && v.includes(n)) return true
  return stem.length > 4 && v.includes(stem) && !all.some((x) => squash(x.name).length > 2 && v.includes(squash(x.name)))
}
function byVolume(d: Draft, p: DPartition, arrays: DDevice[]): DDevice | undefined {
  const mine = d.volumes.filter((v) => !v.receiving && arrays.includes(v.array) && volumeFits(v.name, p, d.partitions))
  if (!mine.length) return undefined
  p.diskTB ??= +mine.filter((v) => v.array === mine[0]!.array).reduce((n, v) => n + (v.tb ?? 0), 0).toFixed(2) || undefined
  return mine[0]!.array
}
const byDatastore = (d: Draft, p: DPartition, arrays: DDevice[]) => {
  const ds = squash(p.datastore ?? '')
  return ds ? arrays.find((x) => [x.name, x.label ?? '', d.catalog.product(x.productId)?.vendor ?? '', ...(d.catalog.product(x.productId)?.aliases ?? [])].some((w) => w.length > 2 && squash(w).length > 2 && ds.includes(squash(w).replace(/^(?:purestorage)$/, 'pure')))) : undefined
}
