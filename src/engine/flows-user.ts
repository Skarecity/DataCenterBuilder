import type { Partition } from '@/model/environment'
import { isSynchronous, covers } from './drills-protection'
import { readHops, writeHops } from './flows-array'
import { Ctx, travel, waitOf } from './flows-context'
import { replicatedWrite } from './flows-replicate'
import type { Hop, Range } from './flows-types'
import { LAN } from './graph'

/** One user request, from the edge of the network through every tier and back. */

const WORK: Record<string, Range> = { web: { min: 1000, max: 20000 }, app: { min: 1000, max: 50000 }, db: { min: 500, max: 20000 } }

/** Where requests come in: the outermost device the first server can reach. */
function entry(ctx: Ctx, host: string): string | undefined {
  const seen = [...ctx.g.reach(host, LAN)].filter((id) => id !== host)
  const site = ctx.dev(host)?.siteId
  for (const kind of ['firewall', 'router', 'load-balancer', 'lan-switch']) {
    const found = seen.filter((id) => ctx.is(id, kind))
    const near = found.find((id) => ctx.dev(id)?.siteId === site) ?? found[0]
    if (near) return near
  }
  return undefined
}

export function userTransaction(ctx: Ctx): Hop[] {
  const tierOf = (tiers: string[]) => ctx.workload.members.filter((m) => tiers.includes(m.tier)).map((m) => ({ part: ctx.part(m.partitionId), tier: m.tier })).find((x): x is { part: Partition; tier: typeof x.tier } => !!x.part && !!ctx.dev(x.part.deviceId))
  const data = ctx.dataPartition()
  const chain: { part: Partition; role: 'web' | 'app' | 'db' }[] = []
  for (const role of ['web', 'app'] as const) { const x = tierOf([role]); if (x) chain.push({ part: x.part, role }) }
  const last = tierOf(['db']) ?? tierOf(['all'])
  if (last && !chain.some((c) => c.part === last.part)) chain.push({ part: last.part, role: 'db' })
  if (!chain.length) return []

  const hops: Hop[] = [], name = ctx.workload.name, legs: { from: string; to: string }[] = []
  const go = (from: string, to: string, back: boolean, first: Pick<Hop, 'title' | 'what' | 'why'> & Partial<Hop>, cargo: string) => {
    const path = ctx.g.path(back ? to : from, back ? from : to, LAN)
    hops.push(...travel(ctx, from, to, path && (back ? [...path].reverse() : path), { waiting: true, back, cargo, first }))
  }
  const start = entry(ctx, chain[0]!.part.deviceId), firstHost = chain[0]!.part.deviceId
  if (start) {
    const outside = !ctx.is(start, 'lan-switch')
    go(start, firstHost, false, { component: outside ? 'processor' : 'asic', title: 'A user sends something', what: `The request reaches ${ctx.name(start)}, ${outside ? 'which checks it before letting it in' : 'the first network switch on its way'}.`, why: outside ? 'This is the border between the outside world and the servers.' : 'Everyone in the building reaches the servers through switches like this one.', us: outside ? { min: 10, max: 100 } : { min: 1, max: 10 } }, 'the request')
    legs.push({ from: start, to: firstHost })
    ctx.caveats.add(`Starts at ${ctx.name(start)}. The time between the user's screen and that point is not included.`)
  } else {
    ctx.caveats.add(`No firewall, router or switch is recorded in front of ${ctx.name(firstHost)}, so the request starts at the server.`)
  }

  chain.forEach(({ part, role }, i) => {
    const host = part.deviceId, db = ctx.hasDatabase(part), before = chain[i - 1]?.part
    const what = role === 'web' ? `${part.name} reads the request, checks who sent it and works out what is being asked for.`
      : role === 'app' ? `${part.name} runs the business rules of ${name} and decides which data it needs.`
      : !db ? `${part.name} works out where the data for ${name} is, and whether this user may use it.`
      : `The database for ${name} on ${part.name} works out how to find the records and takes the locks it needs.`
    hops.push({ deviceId: host, partitionId: part.id, component: 'processor', waiting: true, basis: 'typical', us: WORK[role]!, title: role === 'web' ? 'Web server reads it' : role === 'app' ? 'Application applies the rules' : db ? 'Database finds the records' : 'Server finds the data', what, why: role === 'db' && !db ? 'This machine holds the data, so it is the hardest one to replace.' : role === 'db' ? 'Every other tier can be duplicated easily. This one holds the data, so it is the hardest to protect.' : chain.length === 1 ? 'Each request does this work again, so it often takes longer than all the hardware on the way.' : 'Keeping this work off the server that holds the data lets each tier grow or be repaired alone.' })
    const next = chain[i + 1]?.part
    if (!next) return
    if (next.deviceId === host) {
      hops.push({ deviceId: host, partitionId: next.id, component: 'memory', waiting: true, basis: 'typical', us: { min: 5, max: 50 }, title: 'Request stays inside', what: `${part.name} calls ${next.name} through a virtual switch. The request never leaves ${ctx.name(host)}.`, why: 'This is as fast as a network gets. It also means one server failure stops both tiers.' })
    } else {
      go(host, next.deviceId, false, { partitionId: part.id, component: 'adapter', title: 'It asks next tier', what: `${part.name} sends a request to ${next.name}${before ? '' : ', which holds what it needs'}.`, why: 'One screen often causes dozens of these trips, so distance between the tiers is felt many times over.', us: { min: 5, max: 50 } }, 'the request')
      legs.push({ from: host, to: next.deviceId })
      if (ctx.vios(next).length) ctx.caveats.add(`${next.name} may reach the network through ${ctx.vios(next)[0]!.name} or through an adapter of its own. Which one is not recorded.`)
    }
  })

  const end = chain.at(-1)!.part
  const attach = data && ctx.attach(data)
  if (data && attach) {
    const quiet = () => new Ctx(ctx.env, ctx.catalog, ctx.workload) // reuse the storage flows for their totals only
    const sync = ctx.env.protections.find((p) => isSynchronous(p) && covers(ctx.env, p, data))
    const hit = waitOf(readHops(quiet(), data, attach, true)), miss = waitOf(readHops(quiet(), data, attach, false))
    const commit = waitOf(sync ? replicatedWrite(quiet(), sync, data, attach) : writeHops(quiet(), data, attach).waiting)
    const at = { deviceId: data.deviceId, partitionId: data.id, waiting: true, basis: 'typical' as const }, store = ctx.name(attach.deviceId), inside = attach.deviceId === data.deviceId
    hops.push(
      { ...at, component: 'memory', ...(inside ? {} : { toDeviceId: attach.deviceId }), title: 'Memory first, then storage', what: `Data not already in the memory of ${data.name} is requested from ${inside ? 'its own drives' : store}.`, why: 'A busy server finds most of what it needs in memory. Only the rest has to go to storage.' },
      { deviceId: attach.deviceId, component: 'controller', waiting: true, basis: 'typical', title: 'Storage returns the data', what: `${inside ? `The drives in ${store} answer` : `${store} answers from cache or from ${ctx.is(attach.deviceId, 'storage-virtualizer') ? 'the drives behind it' : 'its drives'}`}. The time is for one read, there and back.`, why: 'The read flows show this step by step. A long report repeats it thousands of times.', us: { min: Math.min(hit.min, miss.min), max: Math.max(hit.max, miss.max) } },
      { ...at, component: 'processor', title: 'The change is saved', what: `${data.name} writes the change to its ${data.osId === 'ibm-i' ? 'journal' : 'log'} and waits until ${inside ? 'its drives confirm' : `${store} confirms`} it${sync ? `, which includes the second copy kept by ${sync.name}` : ''}.`, why: 'After this the change survives a power cut.', us: { min: commit.min, max: Math.max(commit.max, commit.min + 1) } },
    )
  } else {
    ctx.caveats.add(`No storage is recorded for ${end.name}, so the time to read and save data is not included.`)
  }

  for (const [i, leg] of [...legs].reverse().entries()) {
    const sender = chain.find((c) => c.part.deviceId === leg.to)!.part, final = leg.from === start
    if (!final && i > 0) hops.push({ deviceId: leg.to, partitionId: sender.id, component: 'processor', waiting: true, basis: 'typical', us: { min: 200, max: 5000 }, title: 'Answer is put together', what: `${sender.name} combines what it got back into its own answer.`, why: 'Each tier gives the one above only what it needs.' })
    if (final && legs.length > 1) hops.push({ deviceId: leg.to, partitionId: chain[0]!.part.id, component: 'processor', waiting: true, basis: 'typical', us: { min: 200, max: 5000 }, title: 'The page is built', what: `${chain[0]!.part.name} turns the answer into the screen the user sees.`, why: 'The user sees a result only when every step before this one has finished.' })
    go(leg.to, leg.from, true, { partitionId: sender.id, component: 'adapter', title: final ? 'Answer goes to user' : 'Answer goes back up', what: final ? `${sender.name} sends the finished page back towards the user.` : `${sender.name} sends its answer back.`, why: final ? 'If any device on this route stops, the user sees an error even though the servers are fine.' : 'The tier above has been waiting for this and can now go on.', us: { min: 5, max: 50 } }, 'the answer')
    if (final && start) {
      const last = { deviceId: start, waiting: true, basis: 'typical' as const }
      hops.push(ctx.is(start, 'lan-switch')
        ? { ...last, component: 'asic', title: 'Answer goes out', what: `${ctx.name(start)} passes the answer on towards the user.`, why: 'The network beyond this switch is not part of what was recorded, so the walk ends here.', us: { min: 1, max: 10 } }
        : { ...last, component: 'processor', title: 'Answer leaves the building', what: `${ctx.name(start)} passes the answer on to the user.`, why: 'It matches the request it let in earlier, so nothing else needs to be opened.', us: { min: 1, max: 100 } })
    }
  }
  ctx.caveats.add('Time spent in the programs varies widely between applications. The ranges here are typical, and usually larger than all the hardware steps together.')
  return hops
}
