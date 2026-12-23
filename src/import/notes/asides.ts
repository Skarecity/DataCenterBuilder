import type { Draft } from '../draft'
import { cap, toCount } from '../text'
import type { DPartition } from '../types'
import type { Last } from './machines'
import { say, type Sentence } from './sentences'
import { stanceOf } from './stance'

/** What people say in passing about the machine they have just named: what it does, who looks after it, where its disks are. */

const IT = String.raw`(?:it|that (?:server|box|one|machine|system)|this (?:server|box|one|machine|system)|the (?:server|box))`
const DOES = new RegExp(String.raw`^\W*(?:and\s+)?${IT}\s+(?:still\s+|also\s+|just\s+)?(?:does|handles|looks after|processes|takes care of|produces|runs)\s+(?:all\s+|the\s+|our\s+|their\s+|of\s+)*([a-z][\w &/-]{3,40}?)(?=\s+(?:for|of|in|on|at|from|to|every|across)\b|\s+and (?:nothing|that|has|is)\b|[.,;]|$)`, 'i')
const NOT_A_JOB = /\b(?:backups?|saves?|replicat\w*|nothing|everything|not|tests?|job|well|fine|cores?|out|hot|slow\w*|cop(?:y|ies)|partitions?|lpars?|vms?|a|an|own|itself)\b/i
const UNPLANNED = /\b(?:not|never|isn't|aren't|nor)\s+(?:been\s+|even\s+)?(?:in|part of|covered by|included in|on)\s+(?:the |any |our |their )*(?:dr|recovery|disaster recovery|failover|continuity)\b/i
const GONE = /\b(?:person|admin\w*|operator|programmer|developer|colleague|guy|one|he|she|they)\b[^.;]{0,60}\b(?:retired|retires|has left|have left|left (?:the company|us|in|last)|is leaving|passed away)\b/i
const ALONE = /\b(?:only (?:one|1) person|one person|nobody else|no one else|only person)\b[^.;]{0,40}\b(?:knows?|understands?|looks after|can|supports?)\b/i
const OWN_DISKS = /\binternal (?:disks?|drives?|storage|nvme|ssds?)\b/i

/** The partitions a sentence is about when it says "it": the ones just named, or the only one on the server just named. */
function meant(d: Draft, s: Sentence, last: Last): DPartition[] {
  if (s.partitions.length) return s.partitions
  const server = s.devices.find((x) => d.is(x, 'server', 'mainframe')) ?? last.server, on = d.partitions.filter((p) => p.device === server && p.kind !== 'vios')
  if (last.partitions.length === 1 && (!server || last.partitions[0]!.device === server)) return last.partitions
  return on.length === 1 ? on : []
}

export function readAsides(d: Draft, s: Sentence, last: Last) {
  const t = s.text
  if (s.base !== 'is') return
  const about = meant(d, s, last)
  const job = about.length === 1 && !d.matcher.scan(t).length ? DOES.exec(t)?.[1]?.trim() : undefined
  if (job && !NOT_A_JOB.test(job) && !/\b(?:does not|doesn't)\b/i.test(t)) {
    const w = d.workload(cap(job))
    w.origin ??= t; w.line ??= s.line.n
    d.join(w, about[0]!)
    say(s, `Application: ${w.name}, on ${about[0]!.name}`, w)
  }
  if (UNPLANNED.test(t) && about.length) { d.remarks.push({ topic: 'unplanned', stance: 'no', text: t, line: s.line.n, about }); say(s, `${about.map((p) => p.name).join(', ')}: not in the recovery plan`, ...about) }
  const alone = ALONE.test(t)
  if (alone || GONE.test(t)) { const x = s.devices[0] ?? last.server; d.notes.push(t); d.remarks.push({ topic: alone ? 'one person' : 'person gone', stance: 'no', text: t, line: s.line.n, device: x }); say(s, `Kept as a note${x ? ` about ${x.name}` : ''}: who can look after it`) }
  const disks = OWN_DISKS.exec(t)
  if (disks && !s.partitions.length && stanceOf(t, disks.index, disks.index + disks[0].length, s.base) === 'is') {
    const x = s.devices.find((y) => d.is(y, 'server')) ?? last.server
    if (x) { d.ownDisks.add(x); say(s, `${x.name} keeps its data on disks inside the server`, x) }
  }
  const direct = /\b(?:direct(?:ly)?[- ](?:attach\w*|connect\w*|cabled)|cabled straight)\b(?!\s+tape)/i.exec(t)
  if (direct && !/\btapes?\b/i.test(t) && stanceOf(t, direct.index, direct.index + direct[0].length, s.base) === 'is') { d.direct = true; say(s, 'Servers are cabled straight into the storage') }
  const vsan = /\bv-?san\b(?!s?\s*(?:id\s*)?#?\d+\b(?!\.|\s*(?:hosts?|nodes?)))|\bstorage spaces direct\b/i.exec(t)
  if (vsan && stanceOf(t, vsan.index, vsan.index + vsan[0].length, s.base) === 'is') { // the hosts pool their own disks
    const here = s.devices.filter((x) => d.archOf(x) === 'x86'), hosts = here.length ? here : (last.group ?? []).filter((x) => d.archOf(x) === 'x86')
    for (const x of hosts) d.ownDisks.add(x)
    if (hosts.length) say(s, `${hosts.length > 1 ? 'These servers keep' : `${hosts[0]!.name} keeps`} data on disks inside, pooled between them`, ...hosts)
  }
  const iscsi = /\biscsi\b/i.exec(t)
  if (iscsi && stanceOf(t, iscsi.index, iscsi.index + 5, s.base) === 'is') { const speed = /\b(\d{1,3})\s*(?:Gb|G|GbE)\s*(?:\/s)?\s*(?:iscsi|ethernet)/i.exec(t); d.iscsi = { speedGb: speed ? +speed[1]! : undefined }; say(s, `Servers reach the storage over the network (iSCSI)${speed ? ` at ${speed[1]} Gb` : ''}`) }
  const array = s.devices.filter((x) => d.is(x, 'storage-array', 'storage-virtualizer')), way = /\b(nfs)\b|\bfib(?:er|re) channel\b|\bFC\b/i.exec(t)
  if (array.length === 1 && way && stanceOf(t, way.index, way.index + way[0].length, s.base) === 'is') { array[0]!.reachedBy = way[1] ? 'nfs' : 'fc'; say(s, `Servers reach ${array[0]!.name} ${way[1] ? 'over the network (NFS)' : 'over Fibre Channel'}`) }
  const worry = /\b(?:worried|concerned|nervous|anxious|afraid|scared)\s+(?:about|of|by|that)\s+([^,.;]{4,80})/i.exec(t)
  if (worry) { d.notes.push(`${cap(worry[0].replace(/\s+/g, ' '))}`); say(s, `Kept as a note: ${worry[0]}`) }
  const size = /\b(?:(?:about|around|roughly|nearly|over|some)\s+)?\d[\d,]*\s+(?:people|employees|staff|users|beds|stores|branches|shops|trucks|customers)\b/i.exec(t)
  if (size && !/\bbackup|\bcopies\b/i.test(t)) { d.notes.push(cap(size[0])); say(s, `Kept as a note: ${size[0]}`) }
  const level = /\bfirmware\s*(?:level|version|is|at|on|:)?\s*((?:FW|SV|VL|VM|ML)?\d[\w.]*)/i.exec(t), box = s.devices.length === 1 ? s.devices[0] : s.devices.length ? undefined : last.any
  if (level && box) { d.configure(box, { firmware: level[1] }); say(s, `${box.name}: firmware ${level[1]}`, box) }
  const sites = /^\W*(?:they have |there are |we have |across |runs? (?:in|from) )?(two|three|four|five|six|\d)\s+(?:main |own |separate )?(?:sites|data ?cent(?:er|re)s|locations)\b/i.exec(t), n = sites ? toCount(sites[1]!) : undefined
  if (n && n > 1) { d.siteCount = n; say(s, `${n} sites`) }
}

/** "RVTools, vHost tab" above a listing says what the listing is, nothing more. */
export const isCaption = (t: string) => t.length < 60 && t.split(/\s+/).length <= 9 && /\b(?:rvtools|vinfo|vhost|output|exports?|listing|spreadsheet|tab|sheet|csv|cli)\b/i.test(t) && !/\b(?:is|are|was|has|have|had|runs?|no|not|never|to|\d+\s*(?:x|TB|GB))\b/i.test(t)
