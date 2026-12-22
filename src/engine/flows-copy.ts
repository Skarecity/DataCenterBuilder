import type { Partition, Protection } from '@/model/environment'
import { targetOf } from './drills-protection'
import { controllerWord } from './flows-array'
import { travel, type Ctx } from './flows-context'
import { lineRate, transfer, type Stage } from './flows-rates'
import { capital, minutes, terabytes } from './flows-text'
import type { Hop, Range } from './flows-types'

/** Copies: snapshots, which move nothing, and backups, which move everything and so run at the pace of the slowest stage. */

export interface CopyHops { hops: Hop[]; durationMin: Range | null; bottleneck?: string }
export const SNAPSHOT_RESTORE_MIN: Range = { min: 5, max: 30 }

const isLocked = (p: Protection) => p.immutable || p.kind === 'immutable-snapshot'
const holder = (p: Protection, part: Partition) => p.fromDeviceId ?? part.storage[0]?.deviceId ?? part.deviceId

export function snapshot(ctx: Ctx, p: Protection, part: Partition): CopyHops {
  const id = holder(p, part), name = ctx.name(id), at = { deviceId: id, waiting: false, basis: 'typical' as const }, ctl = controllerWord(ctx, id)
  const often = p.everyMin ? ` It does this every ${minutes({ min: p.everyMin, max: p.everyMin }).replace(/^1 /, '')}.` : ''
  const hops: Hop[] = [
    { ...at, component: 'management', title: 'The schedule comes due', what: `${p.name} asks ${name} for a copy of the volumes used by ${part.name}.${often}`, why: 'The time between copies is the most work you can lose when you go back to one.' },
    { ...at, component: 'controller', title: 'A moment is marked', what: `The ${ctl}s in ${name} record which blocks make up those volumes at this instant. No data is copied.`, why: 'Because only a map is written, a copy of a very large volume takes about as long as a copy of a small one. Volumes that belong to one group are marked together, so a database spread over them stays consistent.' },
    { ...at, component: 'drive', title: 'Old blocks are kept', what: `When ${part.name} changes a block later, ${name} keeps the old version for the snapshot and stores the new one separately.`, why: 'The copy uses space only for what has changed since. It still depends on the same array: if that is lost, so is the copy.' },
  ]
  if (isLocked(p)) hops.push({ ...at, component: 'controller', title: 'The copy is locked', what: `${name} refuses to change or delete the copy until it expires${p.retentionDays ? ` after ${p.retentionDays} days` : ''}, and never presents it to a server directly.`, why: 'Someone who steals an administrator password can delete ordinary snapshots. This is what stops them.' })
  else ctx.caveats.add('An administrator, or anyone holding an administrator password, can delete these copies.')
  ctx.caveats.add(`Unless the database on ${part.name} is told to pause for a moment, the copy is like the disk after a power cut: usable, but the database has to recover first.`)
  return { hops, durationMin: { min: 0, max: 1 } }
}

export function snapshotRestore(ctx: Ctx, p: Protection, part: Partition): CopyHops {
  const id = holder(p, part), name = ctx.name(id), at = { deviceId: part.deviceId, partitionId: part.id, waiting: true, basis: 'typical' as const }
  return {
    durationMin: SNAPSHOT_RESTORE_MIN,
    hops: [
      { ...at, component: 'processor', title: 'The application is stopped', what: `${part.name} is shut down, or its database closed, so nothing is writing to the volumes.`, why: 'Changing the disk under a running database would damage it.' },
      { deviceId: id, component: 'controller', waiting: true, basis: 'typical', title: 'Volume goes back', what: `${name} points the volumes back at the blocks recorded by ${p.name}. The data is already there, so none has to travel.`, why: 'This is why going back to a snapshot takes minutes where a restore from backup takes hours. The time includes the work of choosing and mapping it.', us: { min: SNAPSHOT_RESTORE_MIN.min * 60e6, max: SNAPSHOT_RESTORE_MIN.max * 60e6 } },
      { ...at, component: 'processor', title: 'Database opens and checks', what: `${part.name} starts again and its database replays or removes half-finished work.`, why: 'Everything done since the copy was taken is gone, so the right copy has to be chosen first.' },
    ],
  }
}

/** Backup and restore are the same journey in opposite directions. */
export function moveCopy(ctx: Ctx, p: Protection, part: Partition, direction: 'backup' | 'restore'): CopyHops {
  const parts = ctx.workload.members.map((m) => ctx.part(m.partitionId)).filter((x): x is Partition => !!x && (x === part || p.scope.partitionIds.includes(x.id)))
  const t = transfer(ctx.env, ctx.catalog, ctx.g, p, [...new Set(parts)], part.deviceId)
  t.notes.forEach((n) => ctx.caveats.add(n))
  t.needs.forEach((n) => ctx.caveats.add(`${n} is not recorded, so no duration is given.`))
  if (p.lastTested === undefined || p.lastTested === 'never') ctx.caveats.add(p.lastTested ? `A restore from ${p.name} has never been tested.` : `Whether a restore from ${p.name} has been tested is not recorded.`)

  const back = direction === 'restore', waiting = back, server = part.deviceId, me = ctx.name(server), basis = 'typical' as const
  const storage = part.storage[0]?.deviceId, target = targetOf(ctx.env, p, part, ctx.catalog).device
  const tape = p.kind === 'backup-tape' || (target && ctx.is(target.id, 'tape-library'))
  const size = t.tb === null ? 'the data' : terabytes(t.tb), where = target?.name ?? p.name
  let paced = false // the stages overlap, so the whole duration is counted once, at the slowest
  const pace = (s: Stage | undefined): Partial<Hop> => {
    const slow = !paced && !!s && s === t.slowest
    if (slow) paced = true
    const us = slow && t.minutes ? { us: { min: t.minutes.min * 60e6, max: t.minutes.max * 60e6 } } : {}
    return s ? { rateMBs: s.rate, ...(slow ? { bottleneck: true as const, basis: s.basis } : {}), ...us } : {}
  }
  const drive = t.stages.find((s) => !s.linkId)
  const move = (from: string, to: string, first: Hop): Hop[] => {
    const path = to === target?.id || from === target?.id ? t.toCopy : t.toStorage
    const inOrder = path && (from === server ? path : [...path].reverse())
    return travel(ctx, from, to, inOrder, { waiting, cargo: 'the data', back, first, rate: lineRate }).map((h) => ({ ...h, ...pace(t.stages.find((s) => s.linkId && s.linkId === h.linkId)) }))
  }
  const local = !storage || storage === server
  const hop = (h: Partial<Hop> & Pick<Hop, 'deviceId' | 'title' | 'what' | 'why'>): Hop => ({ waiting, basis, ...h })

  const packing = hop({ deviceId: server, partitionId: part.id, component: 'processor', title: back ? 'Server rebuilds the files' : 'Server gathers the data', what: back ? `${part.name} unpacks what arrives and writes it to ${local ? 'its own drives' : ctx.name(storage!)}.` : `${part.name} reads its data into memory and packs it into large blocks for ${where}.`, why: 'Everything passes through the server, so it shares processor, memory and adapters with other work.' })
  const media = target && hop({
    deviceId: target.id, component: tape ? 'tape-drive' : 'controller', ...pace(drive),
    title: tape ? (back ? 'Tape drives read it' : 'Tape drives write it') : back ? 'Backup system sends it' : 'Backup system stores it',
    what: tape ? `${where} loads the cartridges, and its drives ${back ? 'read' : 'write'} ${size} from end to end.` : `${where} ${back ? 'finds and returns' : 'receives and stores'} ${size}.`,
    why: tape ? 'Tape is fast when it runs without stopping, and slow when it has to wait for data. That is why the slowest stage sets the pace for all of them.' : 'It keeps many versions, so you can choose a day to go back to.',
  })

  const hops: Hop[] = back
    ? [
        ...(media ? [media, ...move(target.id, server, hop({ deviceId: target.id, component: 'adapter', title: 'Copy leaves backup system', what: `${where} sends the data towards ${me}.`, why: 'Restores usually run slower than backups, because files and indexes are rebuilt along the way.' }))] : []),
        packing,
        ...(local ? [] : move(server, storage, hop({ deviceId: server, component: 'adapter', title: 'Data returns to storage', what: `${me} writes the data back to ${ctx.name(storage)}.`, why: 'Until this is finished the application cannot start.' }))),
        hop({ deviceId: server, partitionId: part.id, component: 'processor', title: 'Database opens and checks', what: `${part.name} opens its database, rolls it forward as far as the logs allow, and lets users back in.`, why: 'Work entered after the last copy is missing and has to be entered again.' }),
      ]
    : [
        hop({ deviceId: server, partitionId: part.id, component: 'processor', title: 'The save begins', what: `${p.name} starts for ${part.name} and lists what has to be saved.`, why: 'Whatever is left off this list cannot be restored later.' }),
        ...(local ? [] : move(storage, server, hop({ deviceId: storage, component: 'controller', title: 'Array reads it out', what: `${ctx.name(storage)} reads the data and sends it to ${me}.`, why: 'The array serves the application at the same time, so a save can slow users down.' }))),
        packing,
        ...(media ? [...move(server, target.id, hop({ deviceId: server, component: 'adapter', title: 'Data leaves the server', what: `${me} sends the data to ${where}.`, why: 'A second copy on other equipment survives the loss of the array.' })), media] : []),
        ...(p.offline ? [hop({ deviceId: target?.id ?? server, component: tape ? 'tape-media' : 'other', title: 'Copy goes offline', what: tape ? 'Once a cartridge is out of the drive, no network leads to it.' : `${p.name} disconnects the copy, so no network leads to it.`, why: 'An attacker cannot delete what no computer can reach. It helps after a fire only if it is also kept somewhere else.' })] : []),
      ]
  if (!target) ctx.caveats.add(`Where ${p.name} keeps its copies is not recorded, so that part of the path is not shown.`)
  if (!back && part.osId === 'ibm-i') ctx.caveats.add('Saving the whole IBM i system needs a restricted state, with users signed off. Saving libraries while active needs only a short pause.')
  if (!back) ctx.caveats.add('Shown as a full save. A save of changes only is shorter, but a restore then needs the full save as well.')
  return { hops, durationMin: t.minutes, ...(t.slowest ? { bottleneck: `${capital(t.slowest.name)}, at ${Math.round(t.slowest.rate).toLocaleString('en-US')} MB/s` } : {}) }
}
