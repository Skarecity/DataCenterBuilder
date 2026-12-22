import type { Link, Partition, StorageAttach } from '@/model/environment'
import { storagePath, travel, type Ctx, type Travel } from './flows-context'
import { capital, list } from './flows-text'
import type { Hop } from './flows-types'

/** The server's half of a storage request: from the program to the cable, and back into memory. */

type Op = 'read' | 'write'
export interface HostSide {
  local: boolean // the disk is inside the server
  path: Link[] | null
  out: Hop[] // ends with the request arriving at the array
  back: (cargo: string) => Hop[] // the array answering
  done: Hop // the program goes on
}

const memoryName = (ctx: Ctx, part: Partition) => {
  if (part.osId === 'ibm-i') return { it: 'main storage', how: 'IBM i uses a single-level store: memory and disk are one address space, and a page already in memory is used where it is' }
  const product = ctx.workload.productId ?? ''
  if (/hana/.test(product)) return { it: 'memory', how: 'SAP HANA keeps its working tables in memory, so reads after start-up rarely go further than this' }
  if (!ctx.hasDatabase(part)) return { it: 'memory', how: 'The operating system keeps recently used files in memory' }
  return { it: 'memory', how: 'The database keeps recently used pages in memory, in its buffer pool' }
}

export function thinking(ctx: Ctx, part: Partition, op: Op): Hop[] {
  const at = { deviceId: part.deviceId, partitionId: part.id, waiting: true }, mem = memoryName(ctx, part)
  if (/z-?os/.test(part.osId ?? '') && op === 'write') {
    const plex = ctx.env.protections.find((p) => p.kind === 'cluster-ha' && p.scope.partitionIds.includes(part.id))
    if (plex) ctx.caveats.add(`The members of ${plex.name} also share locks and changed pages through a coupling facility. Those short exchanges are not shown.`)
  }
  const box = ctx.dev(part.deviceId)?.productId, cache = ctx.time('latency-l3-ns', { min: 0.01, max: 0.05 }, box, 1e-3), memory = ctx.time('latency-memory-ns', { min: 0.08, max: 0.3 }, box, 1e-3)
  if (op === 'write') {
    const log = part.osId === 'ibm-i' ? 'journal' : 'log', keeper = ctx.hasDatabase(part) ? 'The database' : 'The file system'
    return [
      { ...at, component: 'processor', title: 'Program saves a change', what: `${ctx.workload.name} changes some data on ${part.name}. The processor updates the copy in ${mem.it}.`, why: 'Memory is lost when power is lost, so the change is not safe yet.', ...memory },
      { ...at, component: 'memory', title: `Change goes to the ${log}`, what: `${keeper} on ${part.name} writes a short description of the change to its ${log}, and waits for that write to be safe.`, why: `If the server stops, the ${log} is replayed to bring back every change that was confirmed. The full record can follow later.`, us: { min: 2, max: 20 }, basis: 'typical' },
    ]
  }
  return [
    { ...at, component: 'processor', title: 'Program asks for data', what: `${ctx.workload.name} on ${part.name} needs some data. The processor checks its own caches first.`, why: 'Processor cache is the fastest place data can be, and the smallest.', ...cache },
    { ...at, component: 'memory', title: 'Memory is checked next', what: `${mem.how}. If the data is there, the read ends here and no storage is touched. This flow follows a read that has to go further.`, why: 'Memory answers about a thousand times faster than storage, so more memory often speeds up a program more than faster disk does.', ...memory },
  ]
}

/** `by` is whoever stands between the partition and the cable, if anyone does. */
const wake = (ctx: Ctx, part: Partition, op: Op, by = ''): Hop => op === 'read'
  ? { deviceId: part.deviceId, partitionId: part.id, component: 'memory', waiting: true, title: 'Data lands in memory', what: `The data is placed straight into the memory of ${part.name}${by && `, ${by} reports it complete`}, and the program carries on.`, why: 'It stays in memory, so the next program that wants this data will not need storage at all.', us: { min: 5, max: 20 }, basis: 'typical' }
  : { deviceId: part.deviceId, partitionId: part.id, component: 'processor', waiting: true, title: 'Change is confirmed', what: `${by ? `${capital(by)} tells ${part.name}` : `${part.name} is told`} that the write is safe, and ${ctx.workload.name} ${ctx.hasDatabase(part) ? 'confirms the transaction' : 'reports it as saved'}.`, why: 'Nothing is confirmed to the user before this point. Everything confirmed after it survives a power cut.', us: { min: 5, max: 20 }, basis: 'typical' }

/** The hypervisor in charge of a virtual machine, as far as the environment says. */
export function hypervisor(ctx: Ctx, part: Partition) {
  const site = ctx.dev(part.deviceId)?.siteId
  const here = ctx.env.software.filter((s) => s.on.kind === 'environment' || s.on.id === part.deviceId || s.on.id === site || s.on.id === part.id).map((s) => s.productId ?? '')
  const id = [...here, ...ctx.env.protections.filter((p) => p.kind === 'restart-ha' && p.scope.partitionIds.includes(part.id)).map((p) => p.productId ?? '')]
    .find((x) => /vmware|hyper-v|nutanix-ahv|kvm/.test(x) || ctx.catalog.product(x)?.category === 'hypervisor') ?? ''
  if (/vmware/.test(id)) return { name: 'ESXi', disk: 'a file in a VMFS datastore, or a volume passed through by raw device mapping' }
  if (/hyper-v/.test(id)) return { name: 'Hyper-V', disk: 'a VHDX file on a Cluster Shared Volume, or a disk passed straight through' }
  return { name: 'the hypervisor', disk: 'a file or a volume that the hypervisor manages' }
}

/** Which way out multipathing has to choose from. */
function choice(ctx: Ctx, part: Partition, attach: StorageAttach, path: Link[] | null, who: string): string {
  if (!path || path.length < 2) return ''
  const first = (p: Link[]) => { const l = p[0]!; return l.a === part.deviceId ? l.b : l.a }
  const taken = ctx.name(first(path))
  const others = ctx.g.routes(part.deviceId, attach.deviceId, [...new Set(path.map((l) => l.purpose)), 'isl']).map((r) => ctx.name(first(r))).filter((n) => n !== taken)
  return others.length ? ` ${who} picks the path through ${taken} this time; others go through ${list(others)}.` : ` ${taken} is the only path recorded, so there is nothing to switch to if it fails.`
}

export function hostSide(ctx: Ctx, part: Partition, attach: StorageAttach, op: Op): HostSide {
  const at = { deviceId: part.deviceId, partitionId: part.id, waiting: true }
  const me = ctx.name(part.deviceId), array = ctx.name(attach.deviceId)
  const local = attach.via === 'internal' || attach.deviceId === part.deviceId
  const cargo = op === 'read' ? 'the request' : 'the data'
  if (local) {
    const hop: Hop = { ...at, component: 'adapter', title: 'Request stays inside', what: `${part.name} hands ${cargo} to the drives inside ${me}, over the machine's own PCIe bus.`, why: 'No switch or cable is involved, which makes this fast. It also means only this server can reach the data.', us: { min: 5, max: 20 }, basis: 'typical' }
    return { local, path: null, out: [hop], back: () => [], done: wake(ctx, part, op) }
  }
  const path = storagePath(ctx, part.deviceId, attach.deviceId, attach)
  const go = (first: Travel['first']) => travel(ctx, part.deviceId, attach.deviceId, path, { waiting: true, cargo, first })
  const back = (what: string): Hop[] => travel(ctx, attach.deviceId, part.deviceId, path && [...path].reverse(), {
    waiting: true, back: true, cargo: what,
    first: { component: 'controller', title: op === 'read' ? 'Array sends the data' : 'Array confirms the write', what: `${array} sends ${what} back through the port the request came in on.`, why: op === 'read' ? 'One request, one path: that is how the server can tell which path is healthy.' : 'This short message is what the application has been waiting for.' },
  })
  const answer = (by = '') => ({ back, done: wake(ctx, part, op, by) })
  const stack = (extra: Partial<Hop>): Hop => ({ ...at, component: 'adapter', title: 'Operating system queues it', what: '', why: '', us: { min: 5, max: 20 }, basis: 'typical', ...extra })

  if (part.kind === 'vm') {
    const hv = hypervisor(ctx, part)
    return {
      local, path, ...answer(hv.name),
      out: [
        stack({ title: 'Guest uses virtual disk', what: `${part.name} sends ${cargo} to what looks like an ordinary disk.`, why: 'The virtual machine knows nothing of the real storage, which is what allows it to be moved to another server.' }),
        { deviceId: part.deviceId, component: 'processor', waiting: true, title: 'Hypervisor finds real disk', what: `On ${me}, ${hv.name} works out where that disk really is: ${hv.disk}.`, why: 'Many virtual machines share the same volumes, and this step keeps each one to its own part.', us: { min: 5, max: 30 }, basis: 'typical' },
        ...go({ component: 'adapter', title: 'Hypervisor chooses a path', what: `${me} sends ${cargo} out of one of its adapters.${choice(ctx, part, attach, path, 'The multipathing in the hypervisor')}`, why: 'Path choice happens in the hypervisor, so one setting covers every virtual machine on the server.', us: { min: 1, max: 5 }, basis: 'typical' }),
      ],
    }
  }
  if (attach.via === 'npiv' || attach.via === 'vscsi') {
    const all = ctx.vios(part), v = all[0], npiv = attach.via === 'npiv', name = v?.name ?? 'the Virtual I/O Server'
    if (!v) ctx.caveats.add(`${part.name} uses ${npiv ? 'NPIV' : 'virtual SCSI'}, but no Virtual I/O Server is recorded on ${me}. One must exist, so it is shown without a name.`)
    const spare = all.length > 1 ? ` ${list(all.slice(1).map((x) => x.name))} ${all.length > 2 ? 'carry' : 'carries'} other paths.` : ''
    // The catalog figure was measured with virtual SCSI. Passing frames through is less work, and nobody publishes how much less.
    const time = npiv ? { us: { min: 5, max: 30 }, basis: 'typical' as const } : ctx.time('latency-vios-us', { min: 20, max: 80 }, 'ibm-vios')
    if (npiv) ctx.caveats.add('IBM publishes no figure for the time that NPIV adds in the Virtual I/O Server, so a typical range is used.')
    const viosAt = { deviceId: part.deviceId, ...(v ? { partitionId: v.id } : {}), waiting: true }
    const crossing: Hop = { deviceId: part.deviceId, component: 'processor', waiting: true, title: 'Hypervisor passes it across', what: `The PowerVM hypervisor on ${me} hands ${cargo} from ${part.name} to ${name}.`, why: 'Partitions cannot see each other. The hypervisor is the only way between them, and it checks every crossing.', us: { min: 1, max: 5 }, basis: 'typical' }
    if (npiv) {
      return {
        local, path, ...answer(name),
        out: [
          stack({ title: 'Virtual adapter takes it', what: `${part.name} chooses one of its virtual Fibre Channel adapters. Each has its own worldwide port names, so ${array} sees ${part.name} itself.${choice(ctx, part, attach, path, `Multipathing in ${part.name}`)}`, why: 'With NPIV the partition owns its disks and its paths, so the Virtual I/O Server needs no knowledge of the volumes.' }),
          crossing,
          ...go({ ...viosAt, ...time, component: 'adapter', title: 'VIOS shares its port', what: `${name} passes ${cargo} through its physical Fibre Channel port without looking inside it.${spare}`, why: 'One physical port serves many partitions this way. The time shown covers the Virtual I/O Server (VIOS) in both directions.' }),
        ],
      }
    }
    return {
      local, path, ...answer(name),
      out: [
        stack({ title: 'Virtual SCSI takes it', what: `${part.name} sends ${cargo} to a virtual SCSI disk.`, why: 'The partition sees a simple disk. What it really is, and how it is reached, is the business of the Virtual I/O Server.' }),
        crossing,
        { ...viosAt, ...time, component: 'controller', title: 'VIOS maps the disk', what: `${name} owns the disk. It looks up which volume on ${array} stands behind the one ${part.name} sees.${spare}`, why: 'Volumes are assigned to the VIOS and mapped on from there, so adding a disk takes a step on the array and another in every VIOS. The time shown covers both directions.' },
        ...go({ ...viosAt, component: 'adapter', title: 'VIOS chooses a path', what: `${name} sends ${cargo} from its own Fibre Channel port.${choice(ctx, part, attach, path, `Multipathing in ${name}`)}`, why: 'With virtual SCSI the paths to the array belong to the VIOS, not to the partition.', us: { min: 1, max: 5 }, basis: 'typical' }),
      ],
    }
  }
  if (attach.via === 'ficon') {
    return {
      local, path, ...answer(),
      out: [
        stack({ component: 'processor', title: 'Channel subsystem takes over', what: `${part.name} starts the request, and the channel subsystem of ${me} picks one of the channel paths to ${array}.`, why: 'Dedicated processors run input and output, so the main processors go on with other work. A failed path is skipped without the program knowing.' }),
        ...go({ component: 'adapter', title: 'FICON channel sends it', what: `A FICON channel card in ${me} sends the whole chain of commands to ${array} in one go.`, why: 'Sending the commands together avoids a round trip for each one.', us: { min: 1, max: 5 }, basis: 'typical' }),
      ],
    }
  }
  if (attach.via === 'cloud') {
    return {
      local, path, ...answer(),
      out: [
        stack({ title: 'Instance uses network disk', what: `${part.name} sends ${cargo} to a volume that the provider serves over its own network.`, why: 'The volume outlives the instance, so the instance can be restarted on other hardware.' }),
        ...go({ component: 'adapter', title: 'Provider network carries it', what: `${cargo === 'the data' ? 'The data' : 'The request'} crosses the provider's network from ${me} to ${array}.`, why: 'The provider runs and protects this network. Its layout is not published.' }),
      ],
    }
  }
  if (attach.via === 'sas') {
    return {
      local, path, ...answer(),
      out: [
        stack({ title: 'SAS adapter takes it', what: `${part.name} hands ${cargo} to a SAS adapter in ${me}.`, why: 'The adapter handles RAID and has its own protected write cache.' }),
        ...go({ component: 'adapter', title: 'Direct cable to drives', what: `A SAS cable carries ${cargo} straight to ${array}.`, why: 'There is no switch, so there is little to go wrong. The drives must stand within a few meters of the server.', us: { min: 1, max: 5 }, basis: 'typical' }),
      ],
    }
  }
  const file = attach.via === 'nfs' || attach.via === 'smb', ip = file || attach.via === 'iscsi'
  const pod = part.kind === 'container-node' ? ' The container sees this as a persistent volume, which the node mounts for it.' : ''
  const words = file ? `asks for part of a file over ${attach.via.toUpperCase()}` : attach.via === 'iscsi' ? 'wraps a SCSI command in TCP/IP' : attach.via === 'nvme-of' ? 'puts an NVMe command on one of its queues' : 'builds a SCSI command and hands it to its Fibre Channel adapter'
  return {
    local, path, ...answer(),
    out: [
      stack({ component: ip ? 'processor' : 'adapter', title: file ? 'File request is made' : 'Operating system queues it', what: `${part.name} ${words}.${pod}`, why: file ? 'With file storage, the array looks after the file system and many servers can share it.' : 'The partition talks to the array itself, with nothing in between to add delay or to fail.', us: ip ? { min: 15, max: 60 } : { min: 5, max: 20 } }),
      ...go({ component: 'adapter', title: ip ? 'Network adapter sends it' : 'Adapter sends it out', what: `An adapter in ${me} puts ${cargo} on the wire.${choice(ctx, part, attach, path, `Multipathing in ${part.name}`)}`, why: 'Two adapters on two separate paths keep the disk reachable when one of them fails.', us: { min: 1, max: 5 }, basis: 'typical' }),
    ],
  }
}
