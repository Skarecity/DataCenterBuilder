import type { Partition, Protection } from '@/model/environment'
import { controllerWord } from './flows-array'
import type { Ctx } from './flows-context'
import { every } from './flows-text'
import type { Hop, Range } from './flows-types'

/** Snapshots, which move nothing. Backups, which move everything, are in flows-backup.ts. */

export interface CopyHops { hops: Hop[]; durationMin: Range | null; atLeastMin?: Range; bottleneck?: string }
export const SNAPSHOT_RESTORE_MIN: Range = { min: 5, max: 30 }

const isLocked = (p: Protection) => p.immutable || p.kind === 'immutable-snapshot'
const holder = (p: Protection, part: Partition) => p.fromDeviceId ?? part.storage[0]?.deviceId ?? part.deviceId

export function snapshot(ctx: Ctx, p: Protection, part: Partition): CopyHops {
  const id = holder(p, part), name = ctx.name(id), at = { deviceId: id, waiting: false, basis: 'typical' as const }, ctl = controllerWord(ctx, id)
  const often = p.everyMin ? ` It does this ${every(p.everyMin)}.` : ''
  const hops: Hop[] = [
    { ...at, component: 'management', title: 'The schedule comes due', what: `${p.name} asks ${name} for a copy of the volumes used by ${part.name}.${often}`, why: 'The time between copies is the most work you can lose when you go back to one.' },
    { ...at, component: 'controller', title: 'A moment is marked', what: `The ${ctl}s in ${name} record which blocks make up those volumes at this instant. No data is copied.`, why: 'Because only a map is written, a copy of a very large volume takes about as long as a copy of a small one. Volumes that belong to one group are marked together, so a database spread over them stays consistent.' },
    { ...at, component: 'drive', title: 'Old blocks are kept', what: `When ${part.name} changes a block later, ${name} makes sure that the old content is kept for the snapshot before it is replaced. Some arrays copy it aside first, others write the new data to a new place.`, why: 'The copy uses space only for what has changed since. It still depends on the same array: if that is lost, so is the copy.' },
  ]
  if (isLocked(p)) hops.push({ ...at, component: 'controller', title: 'The copy is locked', what: `${name} refuses to change or delete the copy until it expires${p.retentionDays ? ` after ${p.retentionDays} days` : ''}, and never presents it to a server directly.`, why: 'Someone who steals an administrator password can delete ordinary snapshots. This is what stops them.' })
  else ctx.caveats.add('An administrator, or anyone holding an administrator password, can delete these copies.')
  ctx.caveats.add(`Unless the ${ctx.hasDatabase(part) ? 'database' : 'programs'} on ${part.name} ${ctx.hasDatabase(part) ? 'is' : 'are'} told to pause for a moment, the copy is like the disk after a power cut: usable, but ${ctx.hasDatabase(part) ? 'the database has to recover first' : 'files that were being written may be incomplete'}.`)
  return { hops, durationMin: { min: 0, max: 1 } }
}

export function snapshotRestore(ctx: Ctx, p: Protection, part: Partition): CopyHops {
  const id = holder(p, part), name = ctx.name(id), at = { deviceId: part.deviceId, partitionId: part.id, waiting: true, basis: 'typical' as const }, db = ctx.hasDatabase(part)
  return {
    durationMin: SNAPSHOT_RESTORE_MIN,
    hops: [
      { ...at, component: 'processor', title: 'The application is stopped', what: `${part.name} is shut down, or its ${db ? 'database' : 'programs'} closed, so nothing is writing to the volumes.`, why: 'Changing the disk under a running program would damage its data.' },
      { deviceId: id, component: 'controller', waiting: true, basis: 'typical', title: 'Volumes go back', what: `${name} makes the volumes show what they held when ${p.name} was taken. The data is already inside the array, so none has to travel.${isLocked(p) ? ' A locked copy is normally opened as a second set of volumes first and checked, before anything is overwritten.' : ''}`, why: 'This is why going back to a snapshot takes minutes where a restore from backup takes hours. The time includes the work of choosing and mapping it.', us: { min: SNAPSHOT_RESTORE_MIN.min * 60e6, max: SNAPSHOT_RESTORE_MIN.max * 60e6 } },
      { ...at, component: 'processor', title: db ? 'Database opens and checks' : 'Programs start again', what: db ? `${part.name} starts again and its database replays or removes half-finished work.` : `${part.name} starts again with the files as they were when the copy was taken.`, why: 'Everything done since the copy was taken is gone, so the right copy has to be chosen first.' },
    ],
  }
}
