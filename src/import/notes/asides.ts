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
  const iscsi = /\biscsi\b/i.exec(t)
  if (iscsi && stanceOf(t, iscsi.index, iscsi.index + 5, s.base) === 'is') { const speed = /\b(\d{1,3})\s*(?:Gb|G|GbE)\s*(?:\/s)?\s*(?:iscsi|ethernet)/i.exec(t); d.iscsi = { speedGb: speed ? +speed[1]! : undefined }; say(s, `Servers reach the storage over the network (iSCSI)${speed ? ` at ${speed[1]} Gb` : ''}`) }
  const sites = /^\W*(?:they have |there are |we have |across |runs? (?:in|from) )?(two|three|four|five|six|\d)\s+(?:main |own |separate )?(?:sites|data ?cent(?:er|re)s|locations)\b/i.exec(t), n = sites ? toCount(sites[1]!) : undefined
  if (n && n > 1) { d.siteCount = n; say(s, `${n} sites`) }
}

/** "RVTools, vHost tab" above a listing says what the listing is, nothing more. */
export const isCaption = (t: string) => t.length < 60 && t.split(/\s+/).length <= 9 && /\b(?:rvtools|vinfo|vhost|output|exports?|listing|spreadsheet|tab|sheet|csv|cli)\b/i.test(t) && !/\b(?:is|are|was|has|have|had|runs?|no|not|never|to|\d+\s*(?:x|TB|GB))\b/i.test(t)
