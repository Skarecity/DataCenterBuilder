import type { Draft } from './draft'
import { familyOf } from './notes/techniques'
import { listing, span } from './text'
import type { DDevice, DPartition, DProtection, DSite, DWorkload, Remark } from './types'

/** The five to ten things most worth asking next, in the order a good conversation would take them. */

export function questions(d: Draft, main: DSite): string[] {
  const out: { rank: number; text: string }[] = [], ask = (rank: number, text: string) => { if (!out.some((q) => q.text === text)) out.push({ rank, text }) }
  const said = (topic: string | RegExp, ...st: Remark['stance'][]) => d.remarks.filter((r) => (typeof topic === 'string' ? r.topic === topic : topic.test(r.topic)) && (!st.length || st.includes(r.stance)))
  const parts = d.partitions.filter((p) => p.kind !== 'vios'), empty = !d.devices.length && !parts.length
  const second = d.sites.filter((s) => s !== main && (s.role === 'dr' || s.role === 'ha' || (s.kind === 'cloud' && s.role === 'cloud' && false))), backups = d.protections.filter((p) => /^backup|vault/.test(p.kind)), apps = d.workloads.filter((w) => w.members.length)
  const crossing = d.protections.filter((p) => p.toSite && p.toSite !== p.from?.site && !/^backup/.test(p.kind)), has = (...c: string[]) => d.devices.filter((x) => d.is(x, ...c))
  const lead = apps[0]?.name ?? 'the main application'

  if (empty) {
    return ['What servers run the business, and what models are they?', 'What storage do they use, and how full is it?', 'Which applications would stop the business if they went down?', 'Is there a second site, and could it run production?', 'How are backups taken, how long are they kept, and when was the last restore test?']
  }
  if (!has('server', 'mainframe', 'cloud-compute').length) ask(1, 'What servers run the applications, and what models are they?')
  if (!second.length) ask(1, said('dr', 'no').length || said('replication', 'no').length ? `There is no recovery site today. How long could the business run without ${lead}, and what would you do in the first hour?` : said(/./, 'plan').some((r) => /\bdr\b|recover/i.test(r.text)) ? 'A recovery site is being considered. What has to be running there, and how soon after an outage?' : `If the main site were lost, where would ${lead} run?`)
  else if (!crossing.length) for (const s of second.slice(0, 1)) ask(1, said('replication', 'no').length ? `Nothing replicates to ${s.name}. If ${main.name} were lost, how would the data get there, and how old would it be?` : `What copies data to ${s.name}, and how far behind is it?`)
  if (!backups.length) ask(1, said('backup', 'no').length ? 'No backups are taken of some systems. What happens if that data is lost or encrypted?' : 'How are backups taken, how often, and where are the copies kept?')
  else if (backups.every((p) => p.retentionDays === undefined)) ask(6, 'How long are backups kept?')

  const safe = d.protections.some((p) => p.immutable || p.kind === 'immutable-snapshot' || p.offline)
  if (!safe && backups.length) ask(2, said('immutable', 'no').length ? 'There is no copy that an attacker with administrator rights could not delete. What would you restore from after ransomware?' : 'Is there any copy of the data that an administrator, or someone who has stolen their password, could not delete?')
  if (backups.some((p) => p.kind === 'backup-tape') && !backups.some((p) => p.kind === 'backup-tape' && p.offline) && !said('offline', 'no').length && !d.doubts.some((x) => /where does the old tape go/.test(x.text))) ask(4, 'Do the tapes leave the library and the building, and how often?')

  const covers = (p: DProtection, x: DPartition) => (p.reach.partitions.length ? p.reach.partitions.includes(x) : p.reach.devices.length ? p.reach.devices.some((y) => y === x.device || x.storage.some((a) => a.device === y)) : (p.from?.site ?? main) === x.device?.site)
  const bare = backups.length ? parts.filter((x) => (!x.purpose || x.purpose === 'production') && x.device && x.device.site?.kind !== 'cloud' && !backups.some((p) => covers(p, x))) : []
  if (bare.length) ask(1, `No backup is described for ${bare.length > 3 ? `${bare.length} production partitions, such as ${bare[0]!.name}` : listing(bare.map((x) => x.name))}. How ${bare.length === 1 ? 'is it backed up, and when was it' : 'are they backed up, and when was one'} last restored?`)
  for (const r of said('unplanned', 'no')) { const on = apps.filter((w) => w.members.some((m) => r.about?.includes(m.partition))).map((w) => w.name); ask(1, `${listing(on.length ? on : r.about!.map((p) => p.name))} ${(on.length || r.about!.length) === 1 ? 'is' : 'are'} not in the recovery plan. How long could the business run without ${(on.length || r.about!.length) === 1 ? 'it' : 'them'}?`) }
  for (const r of said(/^(?:person gone|one person)$/).slice(0, 1)) ask(2, r.topic === 'one person' ? `One person looks after ${r.device?.name ?? 'this'}. Who would fix it if they were away?` : `The person who looked after ${r.device?.name ?? 'it'} has gone. Who would fix it if it stopped tomorrow?`)
  for (const t of d.tests) if (t.at === 'never' && t.servers?.length && t.about === 'restore' && !bare.some((x) => t.servers!.includes(x.device!))) ask(2, `Nobody has tested a restore of ${listing(t.servers.map((x) => x.name))}. What makes you confident the backup can be read?`)
  const own = d.sites.filter((s) => s.kind !== 'cloud').length
  if (d.siteCount && d.siteCount > own) ask(1, `The notes say there are ${d.siteCount} sites, but only ${own === 1 ? 'one is' : `${own} are`} described. What runs at the ${d.siteCount - own === 1 ? 'other' : 'others'}?`)
  if (backups.some((p) => p.kind === 'backup-tape' && p.offline && p.offsiteEveryMin === undefined)) ask(4, 'How often do the tapes leave the building? After losing the site, the newest usable copy is the last one that left.')
  for (const s of d.sites) if (s.kind === 'cloud' && s.role === 'cloud' && !parts.some((p) => p.device?.site === s) && !(backups.some((p) => p.toSite === s) && !d.devices.some((x) => x.site === s))) ask(5, `What runs in ${s.name}, does anything on site depend on it, and who backs it up?`)
  if (!d.tests.length && d.vagueTest) ask(4, 'When exactly was recovery last tested, and did it meet the times the business needs?')
  else if (!d.tests.length && (backups.length || crossing.length)) ask(3, crossing.length || second.length ? 'When did you last run a full recovery test, how long did it take, and what did not work?' : 'When did you last restore a whole system from backup, and how long did it take?')
  else if (d.tests.length && d.tests.every((t) => t.at === 'never')) ask(3, 'Recovery has never been tested. What would have to be true for a test to happen this year?')
  const goal = Math.min(...d.targets.map((t) => t.rtoMin ?? Infinity))
  if (d.tookMin !== undefined && d.tookMin > goal) ask(1, `The last test took ${hours(d.tookMin)} and the target is ${hours(goal)}. Where did the time go?`)
  for (const r of said('dr', 'no')) for (const w of d.workloads.filter((x) => x.members.length && mentions(d, r.text, x))) if (d.sites.length > 1) ask(1, `${w.name} has no copy at a second site. How long could the business run without it?`)
  if (!d.targets.some((t) => t.rtoMin !== undefined)) ask(3, `How long can ${lead} be down before it costs real money?`)
  if (!d.targets.some((t) => t.rpoMin !== undefined)) ask(4, `How much work could you afford to re-enter if ${lead} went back to its last copy?`)

  // the target set against the newest copy there is
  const need = Math.min(...d.targets.map((t) => t.rpoMin ?? Infinity)), newest = Math.min(...backups.map((p) => p.everyMin ?? Infinity))
  if (need < Infinity && !crossing.length && newest < Infinity && newest > need) ask(1, `The business can lose ${span(need)} of data, but the newest copy can be ${/^1 /.test(span(newest)) ? span(newest).replace(/^1 /, 'a ') : `${span(newest)}`} old. Who knows about that gap?`)
  const coresAt = (s: DSite) => d.devices.filter((x) => x.site === s && d.archOf(x) === 'power' && d.is(x, 'server')), size = (xs: DDevice[]) => (xs.length && xs.every((x) => x.config.coresActive ?? x.config.coresInstalled) ? xs.reduce((n, x) => n + (x.config.coresActive ?? x.config.coresInstalled ?? 0), 0) : undefined)
  for (const s of second.slice(0, 1)) { const here = size(coresAt(main)), there = size(coresAt(s)); if (here && there && there < here) ask(3, `The Power ${coresAt(s).length === 1 ? 'server' : 'servers'} at ${s.name} ${coresAt(s).length === 1 ? 'has' : 'have'} ${there} cores and production uses ${here}. Would the business run on that, and for how long?`) }
  for (const x of has('storage-array', 'storage-virtualizer')) { const full = x.usedPercent ?? (x.config.usableTB && x.config.usedTB ? Math.round((x.config.usedTB / x.config.usableTB) * 100) : 0); if (full >= 80) ask(4, `${x.name} is ${full}% full. How fast does it grow, and what is the plan when it runs out?`) }
  const wishes = said(/./, 'plan').filter((r) => d.matcher.best(r.topic)?.product && !/immutable|test|dr/.test(r.topic))
  if (wishes.length) ask(6, `${listing([...new Set(wishes.map((r) => d.shortName(d.matcher.best(r.topic)!.product!.id) ?? r.topic))].slice(0, 3))} ${new Set(wishes.map((r) => r.topic)).size === 1 ? 'has' : 'have'} been looked at. What stopped ${new Set(wishes.map((r) => r.topic)).size === 1 ? 'it' : 'them'}, and what would have to change?`)

  const unclear = d.devices.filter((x) => !x.productId && x.candidates?.length), plainly = (x: DDevice) => !!x.generic || d.is(x, 'management-console') || /^(?:IBM Power server|IBM Storage Virtualize system|VMware host|Server)$/.test(x.label ?? ''), nameless = d.devices.filter((x) => !x.productId && !x.candidates?.length && !plainly(x))
  for (const x of unclear.slice(0, 2)) ask(5, `Which ${x.label} is it: ${listing([...new Set(x.candidates!.map((c) => d.shortName(c) ?? c))].slice(0, 4), 'or')}?`)
  if (nameless.length) { const names = [...new Set(nameless.map((x) => x.label ?? x.name))]; ask(6, `${listing(names.slice(0, 3))} ${names.length === 1 ? 'is' : 'are'} not in the library. What exactly ${names.length > 1 ? 'are they, and how old are they' : `is it, and how old ${nameless.length === 1 ? 'is it' : 'are they'}`}?`) }
  const vague = d.devices.filter((x) => !x.productId && !x.candidates?.length && plainly(x) && d.is(x, 'server', 'storage-array', 'tape-library', 'mainframe') && !d.doubts.some((q) => /Which model|Which tape/.test(q.text)))
  if (vague.length) { const kinds = [...new Set(vague.map((x) => (x.label ?? x.name).replace(/^(?:Server|Storage array|Tape library|Tape drive|Mainframe)/, (c) => c.toLowerCase())))]; ask(5, vague.length === 1 ? `What model is the ${kinds[0]}, and how old is it?` : `What models are the ${listing(kinds.slice(0, 3).map((k) => (vague.filter((x) => (x.label ?? x.name).toLowerCase() === k.toLowerCase()).length > 1 ? `${k}s` : k)))}, and how old are they?`) }

  if (d.devices.some((x) => d.is(x, 'server') && d.archOf(x) === 'power' && x.site === main) && !parts.some((p) => p.device && d.archOf(p.device) === 'power')) ask(4, 'What partitions run on the Power servers, and what does each one do?')
  const either = parts.filter((p) => !p.osId && /aix ?(?:or|\/) ?linux/i.test(p.osLabel ?? ''))
  if (either.length) ask(5, `${either.length === 1 ? `Does ${either[0]!.name}` : `Do ${either.length > 4 ? `the ${either.length} partitions with no level shown` : listing(either.map((p) => p.name))}`} run AIX or Linux, and at which level? The console only says it is one of the two.`)
  const noLevel = parts.filter((p) => p.osId && !p.osVersion && (familyOf(d, p) === 'i' || familyOf(d, p) === 'aix'))
  if (noLevel.length) ask(6, `What level of ${familyOf(d, noLevel[0]!) === 'i' ? 'IBM i' : 'AIX'} ${noLevel.length === 1 ? 'is' : 'are'} ${listing(noLevel.slice(0, 3).map((p) => p.name))} on?`)
  const arrays = has('storage-array', 'storage-virtualizer').filter((x) => x.site === main), blind = arrays.filter((x) => x.config.usableTB === undefined || (x.config.usedTB === undefined && x.usedPercent === undefined))
  const sized = blind.filter((x) => x.config.usableTB !== undefined), unsized = blind.filter((x) => x.config.usableTB === undefined)
  if (unsized.length) ask(6, `How big ${unsized.length === 1 ? 'is' : 'are'} ${listing(unsized.slice(0, 3).map((x) => x.name))}, and how full?`)
  if (sized.length) ask(6, `How full ${sized.length === 1 ? 'is' : 'are'} ${listing(sized.slice(0, 3).map((x) => x.name))}?`)
  if (!arrays.length && has('server', 'mainframe').length && !parts.some((p) => p.via === 'internal')) ask(5, 'Where does the data live: on disks inside the servers or on a storage array?')
  for (const c of d.counts) if (parts.length < c.n) ask(5, c.what === 'partitions' ? `The notes mention ${c.n} partitions. What does each one do? An HMC listing would show them all.` : `The notes mention ${c.n} virtual machines. Which ones would the business miss first? An RVTools export would show them all.`)
  if (!apps.length) ask(2, 'Which applications does the business depend on, and which servers do they run on?')
  if (main.kind !== 'cloud' && main.ups === undefined && main.generator === undefined && !d.room.length) ask(8, `Does the room at ${main.name} have a UPS and a generator, and two power feeds?`)
  for (const r of d.remarks.filter((x) => x.stance === 'maybe').slice(0, 2)) ask(7, `The notes are unsure about this: "${r.text.replace(/\s+/g, ' ').slice(0, 110)}". Can someone confirm it?`)

  const aimed = new Set(d.targets.flatMap((t) => t.workloads)), rest = apps.filter((w) => !aimed.has(w))
  if (aimed.size && rest.length && d.targets.every((t) => t.workloads.length)) ask(5, `The recovery target is for ${listing([...aimed].slice(0, 2).map((w) => w.name))}. How long can ${listing(rest.slice(0, 3).map((w) => w.name))} be down?`)

  for (const q of d.doubts) ask(q.rank, q.text)
  // a short list means the text covered the basics, so ask what notes rarely say
  for (const q of ['What is changing in the next twelve months: renewals, moves, new applications?', 'Who can log in to the storage and the backup system, and is that login separate from everyone else\'s?', 'If the person who knows this environment best were away, who would run the recovery?', 'How much has the data grown in the last year?', 'When does support end on the oldest machine here?']) if (out.length < 6) ask(9, q)
  return [...new Set(out.map((q, i) => ({ ...q, i })).sort((a, b) => a.rank - b.rank || a.i - b.i).map((q) => q.text))].slice(0, 10)
}

const hours = (m: number) => (m >= 120 ? `${+(m / 60).toFixed(1)} hours` : m === 60 ? '1 hour' : `${m} minutes`)
const mentions = (d: Draft, text: string, w: DWorkload) => d.matcher.scan(text).some((h) => h.products.some((p) => p.id === w.productId)) || text.toLowerCase().includes(w.name.toLowerCase())
