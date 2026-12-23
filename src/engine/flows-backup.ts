import type { Partition, Protection } from '@/model/environment'
import { targetOf } from './drills-protection'
import { travel, type Ctx } from './flows-context'
import type { CopyHops } from './flows-copy'
import { hypervisor } from './flows-host'
import { copyDevice, isTape, lineRate, transfer, type Stage } from './flows-rates'
import { isSingle } from './flows-tape'
import { about, capital, every, terabytes } from './flows-text'
import type { Hop } from './flows-types'
import { isServer, SAN } from './graph'

/** Backup and restore: the same journey in opposite directions, at the pace of the slowest stage. */

/** Programs that back up a virtual machine from outside, by reading a snapshot of its disks. */
const IMAGE = ['Veeam', 'Rubrik', 'Cohesity', 'Commvault', 'NetBackup', 'NAKIVO', 'HYCU', 'Avamar', 'NetWorker', 'Unitrends']
const ITSELF = /rubrik|cohesity(?! netbackup)/i // the appliance does the reading
const INSTANT = /veeam|rubrik|cohesity(?! netbackup)/i // can run a machine straight from the copy

interface Reader { name: string; deviceId: string; partitionId?: string }

/** Who reads the snapshot: a proxy that the record points to by its software or its name, or nobody we know. */
function proxy(ctx: Ctx, part: Partition, brand: string | undefined): Reader | undefined {
  const re = new RegExp(brand ?? '\\bbackup', 'i'), storage = part.storage[0]?.deviceId, site = ctx.dev(part.deviceId)?.siteId
  const reads = (host: string) => ctx.dev(host)?.siteId === site && (!storage || storage === part.deviceId ? host === part.deviceId : !!ctx.g.path(host, storage, [...SAN, 'lan']))
  const vm = ctx.env.partitions.find((x) => x.id !== part.id && x.kind !== 'vios' && reads(x.deviceId) && (re.test(x.name) || ctx.env.software.some((s) => s.on.kind === 'partition' && s.on.id === x.id && re.test(`${s.productId ?? ''} ${s.label ?? ''}`))))
  if (vm) return { name: vm.name, deviceId: vm.deviceId, partitionId: vm.id }
  const box = ctx.env.devices.find((d) => d.id !== part.deviceId && isServer(d, ctx.catalog) && re.test(d.name) && reads(d.id))
  return box && { name: box.name, deviceId: box.id }
}

const service = (ctx: Ctx, p: Protection) => { const known = ctx.catalog.product(p.productId); return known?.category === 'cloud-storage' ? known.name : undefined }

export function moveCopy(ctx: Ctx, p: Protection, part: Partition, direction: 'backup' | 'restore'): CopyHops {
  const words = `${p.productId ?? ''} ${p.name}`, brand = IMAGE.find((b) => new RegExp(b, 'i').test(words)), soft = brand ?? p.name
  const agent = /storage[- ]?protect|spectrum[- ]?protect|\btsm\b/i.test(words)
  const image = part.kind === 'vm' && !agent && !/brms/i.test(words), self = image && ITSELF.test(words), reader = image && !self ? proxy(ctx, part, brand) : undefined
  const parts = ctx.workload.members.map((m) => ctx.part(m.partitionId)).filter((x): x is Partition => !!x && (x === part || p.scope.partitionIds.includes(x.id)))
  const db = ctx.hasDatabase(part), lost = part.storage[0] && part.storage[0].deviceId !== part.deviceId ? 'the array' : 'the server', back = direction === 'restore', waiting = back, server = reader?.deviceId ?? part.deviceId, me = ctx.name(server), basis = 'typical' as const
  const t = transfer(ctx.env, ctx.catalog, ctx.g, p, [...new Set(parts)], server)
  const storage = part.storage[0]?.deviceId, { device: target, exact } = copyDevice(ctx.env, ctx.catalog, ctx.g, p, server), site = targetOf(ctx.env, p, part, ctx.catalog).site
  const tape = isTape(ctx.env, ctx.catalog, p), single = isSingle(target), cloud = p.kind === 'backup-cloud' && !(target && exact), staged = image && tape
  const size = t.tb === null ? 'the data' : terabytes(t.tb), place = site?.region ?? site?.name, elsewhere = site && site.id !== ctx.dev(server)?.siteId
  const where = !cloud && target ? target.name : `${service(ctx, p) ?? (cloud && site ? 'the cloud storage' : p.name)}${site ? ` in ${place}` : ''}`

  t.notes.forEach((n) => ctx.caveats.add(n))
  t.needs.forEach((n) => ctx.caveats.add(`${n} is not recorded, so no duration is given.`))
  if (p.lastTested === undefined || p.lastTested === 'never') ctx.caveats.add(p.lastTested ? `A restore from ${p.name} has never been tested.` : `Whether a restore from ${p.name} has been tested is not recorded.`)

  const partial = t.unknown.length > 0 || staged, whole = partial ? null : t.minutes
  let paced = false // the stages overlap, so the whole duration is counted once, at the slowest
  const pace = (s: Stage | undefined): Partial<Hop> => {
    const slow = !paced && !!s && s === t.slowest
    if (slow) paced = true
    const us = slow && whole ? { us: { min: whole.min * 60e6, max: whole.max * 60e6 } } : {}
    return s ? { rateMBs: s.rate, basis: s.basis, ...(slow && !partial ? { bottleneck: true as const } : {}), ...us } : {}
  }
  const drive = t.stages.find((s) => !s.linkId)
  const move = (from: string, to: string, first: Hop): Hop[] => {
    const path = to === target?.id || from === target?.id ? t.toCopy : t.toStorage
    const inOrder = path && (from === server ? path : [...path].reverse())
    return travel(ctx, from, to, inOrder, { waiting, cargo: 'the data', back, first, rate: lineRate }).map((h) => ({ ...h, ...pace(t.stages.find((s) => s.linkId && s.linkId === h.linkId)) }))
  }
  const local = !storage || storage === server
  const hop = (h: Partial<Hop> & Pick<Hop, 'deviceId' | 'title' | 'what' | 'why'>): Hop => ({ waiting, basis, ...h })
  const mine = { deviceId: part.deviceId, partitionId: part.id, component: 'processor' as const }

  const media = target && !cloud ? [hop({
    deviceId: target.id, component: tape ? 'tape-drive' : 'controller', ...pace(drive),
    title: tape ? `${single ? 'Tape drive' : 'Tape drives'} ${back ? 'read' : 'write'}${single ? 's' : ''} it` : back ? 'Backup system sends it' : 'Backup system stores it',
    what: tape ? `${single ? 'With a cartridge loaded, the drive' : `${where} loads the cartridges, and its drives`} ${back ? 'read' : 'write'}${single ? 's' : ''} ${size} from end to end.` : `${where} ${back ? 'finds and returns' : 'receives and stores'} ${size}.`,
    why: tape ? 'Tape is fast when it runs without stopping, and slow when it has to wait for data. That is why the slowest stage sets the pace for all of them.' : 'It keeps many versions, so you can choose a day to go back to.',
  })] : cloud && (site || service(ctx, p)) ? [hop({
    deviceId: target?.id ?? server, component: 'controller', title: back ? 'Cloud storage sends it' : 'Cloud storage keeps it', what: `${capital(where)} ${back ? 'finds and returns' : 'receives and stores'} ${size}.`,
    why: elsewhere ? `It is not at ${ctx.siteName(server)}, so it is still there if that whole site is lost.` : `It is on other equipment, so it is still there if ${lost} is lost.`,
  })] : []
  const locked = p.immutable && !back && media.length ? [hop({ deviceId: target?.id ?? server, component: 'controller', title: 'The copy is locked', what: `Nobody can change or delete the copy${p.retentionDays ? ` for ${p.retentionDays} days` : ' until its time is up'}.`, why: 'Someone who steals an administrator password can delete ordinary backups. This is what stops them.' })] : []
  const offline = p.offline ? [hop({ deviceId: target?.id ?? server, component: tape ? 'tape-media' : 'other', title: 'Copy goes offline', what: tape ? 'Once a cartridge is out of the drive, no network leads to it.' : `${p.name} disconnects the copy, so no network leads to it.`, why: `An attacker cannot delete what no computer can reach. ${p.offsiteEveryMin ? `Cartridges leave the building ${every(p.offsiteEveryMin)}. After a fire, only those that have left can help.` : 'It helps after a fire only if it is also kept somewhere else.'}` })] : []
  const sends = target ? (title: string, what: string, why: string) => move(server, target.id, hop({ deviceId: server, component: 'adapter', title, what, why })) : () => []
  const returns = target ? move(target.id, server, hop({ deviceId: target.id, component: 'adapter', title: cloud ? 'Copy leaves the cloud' : 'Copy leaves backup system', what: `${capital(where)} sends the data towards ${me}.`, why: 'Restores usually run slower than backups, because files and indexes are rebuilt along the way.' })) : []
  const reading = local ? [] : move(storage, server, hop({ deviceId: storage, component: 'controller', title: 'Array reads it out', what: `${ctx.name(storage)} reads the data and sends it to ${me}.`, why: 'The array serves the application at the same time, so a save can slow users down.' }))
  const writing = local ? [] : move(server, storage, hop({ deviceId: server, component: 'adapter', title: 'Data returns to storage', what: `${me} writes the data back to ${ctx.name(storage)}.`, why: 'Until this is finished the application cannot start.' }))

  let hops: Hop[]
  if (image) {
    const hv = hypervisor(ctx, part).name, at = { deviceId: server, ...(reader?.partitionId ? { partitionId: reader.partitionId } : {}), component: 'processor' as const }, who = self ? target?.name ?? soft : reader?.name ?? 'A proxy'
    const role = self ? '' : reader ? ` It is the proxy, the machine that does this work for ${soft}.` : ` That is the machine that does this work for ${soft}.`, disk = `Which disks hold the backup before it goes to tape is not recorded.`
    if (reader) ctx.caveats.add(`${reader.name} is taken to be the proxy that does the reading and writing for ${soft}.`)
    else if (!self) ctx.caveats.add(`Which machine is the proxy for ${soft} is not recorded. It is shown on ${me}, where ${part.name} runs.`)
    if (staged) ctx.caveats.add(`${disk} The time to fill or empty those disks comes on top.`)
    if (back && !tape && INSTANT.test(words)) ctx.caveats.add(`${soft} can also start ${part.name} straight from the backup and move the disks back while it runs. That takes minutes, but the machine is slower until the move is finished.`)
    const landing = (what: string) => hop({ ...at, component: 'drive', title: 'Backup lands on disk', what, why: 'Tape needs a steady stream of data. Disks in between make sure that it gets one.' })
    hops = back
      ? [
          ...media, ...returns, ...(staged ? [landing(`${soft} first copies the backup from tape to disk, because it cannot put a machine back together straight from the cartridges.`)] : []),
          hop({ ...at, title: `${self ? 'Appliance' : 'Proxy'} rebuilds the disks`, what: `${who} puts the disks of ${part.name} back together and writes them to ${local ? 'the drives in the server' : ctx.name(storage)}.${self ? ` The data passes through ${me}.` : role}`, why: 'The whole machine comes back, with its operating system and settings, so nothing has to be installed first.' }),
          ...writing,
          hop({ ...mine, title: 'Machine starts again', what: `${capital(hv)} starts ${part.name} from the restored disks. ${db ? 'Its database first replays or removes half-finished work.' : 'Its files are as they were when the copy was made.'}`, why: 'Work entered after the last copy is missing and has to be entered again.' }),
        ]
      : [
          hop({ ...mine, title: 'Snapshot of the machine', what: `${soft} asks ${hv} for a snapshot of ${part.name}. Programs in it, such as a database, can be told to pause for a moment so that the copy is clean.`, why: `${part.name} keeps running and changing. The snapshot gives the backup one fixed moment to read.` }),
          ...reading,
          hop({ ...at, title: `${self ? 'Appliance' : 'Proxy'} reads the snapshot`, what: `${who} reads the disks of ${part.name} from the snapshot${self ? `, through ${me},` : ''} and packs the data.${role}`, why: `The work is not done in ${part.name}, so its programs keep their processor and memory. The array still has to serve both.` }),
          ...(staged ? [landing(`${soft} first writes the backup to disk. ${disk}`)] : sends(self ? 'Data leaves the server' : 'Proxy sends the data', `${self ? me : who} sends the data to ${where}.`, `A second copy on other equipment survives the loss of ${lost}.`)),
          ...(staged ? [] : [...media, ...locked]),
          hop({ ...mine, title: 'Snapshot is removed', what: `${capital(hv)} removes the snapshot of ${part.name} and merges the changes made in the meantime.`, why: 'A snapshot that stays behind keeps growing and slows the machine down.' }),
          ...(staged ? [...sends('Backup goes to tape', `${soft} reads the backup from disk and sends it to ${where}.`, 'Cartridges can leave the building, which disks rarely do.'), ...media] : []),
          ...offline,
        ]
  } else {
    if (agent) ctx.caveats.add(`The data passes through a Storage Protect server, which writes it to ${where}. The record does not say which machine that is, so it is not shown.`)
    const packing = hop({ ...mine, title: back ? 'Server rebuilds the files' : 'Server gathers the data', what: back ? `${part.name} unpacks what arrives and writes it to ${local ? 'its own drives' : ctx.name(storage)}.` : `${part.name} reads its data into memory and packs it into large blocks for ${where}.`, why: 'Everything passes through the server, so it shares processor, memory and adapters with other work.' })
    hops = back
      ? [...media, ...returns, packing, ...writing, hop({ ...mine, title: db ? 'Database opens and checks' : 'Programs start again', what: !db ? `${part.name} starts its programs on the restored files and lets users back in.` : `${part.name} opens its database, rolls it forward as far as the ${part.osId === 'ibm-i' ? 'journals' : 'logs'} allow, and lets users back in.`, why: 'Work entered after the last copy is missing and has to be entered again.' })]
      : [
          hop({ ...mine, title: 'The save begins', what: `${p.name} starts for ${part.name} and lists what has to be saved.`, why: 'Whatever is left off this list cannot be restored later.' }),
          ...reading, packing,
          ...sends('Data leaves the server', `${me} sends the data to ${where}.`, `A second copy on other equipment survives the loss of ${lost}.`),
          ...media, ...locked, ...offline,
        ]
  }

  if (cloud && p.immutable && !back) ctx.caveats.add('The lock on a copy in the cloud holds against administrators only when it is set to compliance mode.')
  if (cloud && media.length) ctx.caveats.add(target ? `${capital(where)} is not recorded as a machine of its own. The way there is shown as far as ${target.name}, which is at the same place.` : `The link to ${where} is not recorded, so the way there is not shown.`)
  else if (!target) ctx.caveats.add(site ? `Which machine at ${site.name} keeps the copies made by ${p.name} is not recorded, so that part of the path is not shown.` : `Where ${p.name} keeps its copies is not recorded, so that part of the path is not shown.`)
  if (!back && part.osId === 'ibm-i') ctx.caveats.add('Saving the whole IBM i system needs a restricted state, with users signed off. Saving libraries while active needs only a short pause.')
  if (!back) ctx.caveats.add(image ? 'Shown as the first, full copy. Later runs read only the blocks that have changed since the run before, and are much shorter.' : agent ? 'Shown as a full save. Storage Protect normally sends only what has changed since the run before, which is much shorter. Databases still need a full save now and then.' : 'Shown as a full save. A save of changes only is shorter, but a restore then needs the full save as well.')
  return {
    hops, durationMin: whole, ...(partial && t.minutes ? { atLeastMin: t.minutes } : {}),
    ...(t.slowest ? { bottleneck: `${capital(t.slowest.name)}, at ${Math.round(t.slowest.each ?? t.slowest.rate).toLocaleString('en-US')} MB/s${t.slowest.each ? ' each' : ''}${partial ? ', of the parts with a recorded speed' : ''}` } : {}),
  }
}

/** What a time means when some parts of the way have no recorded speed. */
export const atLeast = (c: CopyHops) => (c.atLeastMin ? `The parts with a recorded speed need ${about(c.atLeastMin)}. The speed of the rest is not recorded, so it may take longer.` : undefined)
