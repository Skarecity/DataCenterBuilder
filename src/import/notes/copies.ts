import type { Draft } from '../draft'
import { COUNT_WORD, toMinutes, UNIT, cap, every as often } from '../text'
import type { DDevice, DPartition, DProtection, DSite, Line, Reach } from '../types'
import { appsIn } from './apps'
import { siteRefs } from './places'
import { say, type Sentence } from './sentences'
import { stanceOf } from './stance'
import { copiesIn, familiesIn, plainName, RUNS_THE_FAILOVER, saysVms, type CopyMention } from './techniques'
import type { Hit } from '../matcher'

/** Replication, snapshots and backups: what copies what to where, how often, and how long copies are kept. */

const VALUE = String.raw`(\d+(?:\.\d+)?|${COUNT_WORD}|an?)`
export function intervalIn(t: string): number | undefined {
  const every = new RegExp(String.raw`\bevery\s+(?:(${COUNT_WORD}|\d+)\s*-?\s*)?(${UNIT})\b`, 'i').exec(t)
  if (every) return toMinutes(every[1] ?? '1', every[2]!)
  const times = new RegExp(String.raw`\b(\d+|${COUNT_WORD}|twice)\s*(?:x|times)?\s*(?:copies |snapshots |snaps )?(?:a|per|each)\s*(day|week|hour)\b`, 'i').exec(t)
  if (times) { const n = /twice/i.test(times[1]!) ? 2 : toMinutes(times[1]!, 'min') ?? 1; return toMinutes(String(1 / n), times[2]!) }
  const once = /\bonce (?:an?|per|every|each) (hour|day|night|week|month|quarter)\b/i.exec(t)?.[1]
  if (once) return { hour: 60, day: 1440, night: 1440, week: 10080, month: 43200, quarter: 129600 }[once.toLowerCase()]
  if (/\bhourly\b/i.test(t)) return 60
  if (/\b(?:nightly|daily|every (?:night|nite|evening|day|morning)|each (?:night|nite)|overnight|at night|nights?|mon(?:day)?\s*(?:-|to|through)\s*(?:fri|sat|sun)\w*)\b/i.test(t)) return 1440
  if (/\b(?:weekly|every (?:week|weekend|(?:mon|tues|wednes|thurs|fri|satur|sun)day)|(?:mon|tues|wednes|thurs|fri|satur|sun)days?|weekends?)\b/i.test(t)) return 10080
  if (/\bmonthly\b/i.test(t)) return 43200
  if (/\bquarterly\b|\bevery quarter\b/i.test(t)) return 129600
  return undefined
}
export function retentionIn(t: string): number | undefined {
  const m = new RegExp(String.raw`\b(?:keep(?:s|ing)?|kept|retain(?:s|ed)?|retention(?: of| is|:)?|hold(?:s|ing)?|held|stored?)\s+(?:\w+\s+){0,3}?(?:for\s+)?(?:about\s+|only\s+)?${VALUE}\s*-?\s*(days?|weeks?|months?|years?|d\b)`, 'i').exec(t)
    ?? new RegExp(String.raw`\b${VALUE}\s*-?\s*(days?|weeks?|months?|years?)\s*(?:of\s+)?(?:retention|on disk|kept|history|worth)`, 'i').exec(t) ?? new RegExp(String.raw`\bfor\s+${VALUE}\s*(days?|weeks?|months?|years?)\b`, 'i').exec(t)
  const min = m && toMinutes(m[1]!, m[2]!)
  return min ? Math.round(min / 1440) : undefined
}
const AWAY = /\b(?:off-?\s?site|iron mountain|vault(?:ed|ing)?|couriers?|taken home|takes? (?:them|it|the (?:tapes?|cartridges?|disks?|drives?)) (?:home|away)|leave the building|shipped|picked up|collected|(?:bank|safe)[- ]?(?:deposit)? ?(?:box|vault)|in a safe|fire safe|ejected|out of the library|offline|third[- ]party storage)\b/i
const LOCKED = /\b(?:immutable|immutability|worm\b|object lock|hardened (?:repo(?:sitory)?|linux repo)|logically air[- ]?gapped|air[- ]?gap(?:ped)?|retention lock|cannot be (?:changed|altered|deleted)|write[- ]once)\b/i

/** How often cartridges leave: "tapes go offsite to Iron Mountain weekly", "every Friday the tapes go to the bank". How often backups run is a different question. */
export function awayEvery(t: string): number | undefined {
  const away = AWAY.exec(t)
  if (!away) return undefined
  const cuts = [...t.matchAll(/[;,.](?:\s|$)|\b(?:and|but|then)\s+(?=(?:every \w+ |each \w+ |on \w+days? )?(?:the\s+)?(?:tapes?|cartridges?|they|it|copies|go|goes|we|sent|taken|shipped|collected)\b)/gi)].map((m) => m.index), from = Math.max(0, ...cuts.filter((c) => c < away.index).map((c) => c + 1)), to = Math.min(t.length, ...cuts.filter((c) => c > away.index))
  const own = t.slice(from, to), after = t.slice(away.index, to), next = /^\W*(?:once |twice |every |each |weekly|daily|nightly|monthly)[^,;.]*/i.exec(t.slice(to))?.[0] ?? ''
  const plain = (x: string) => intervalIn(x.replace(/\b(?:each|once an?|once per) (day|week|month|morning|evening|night)\b/gi, 'every $1').replace(/\bevery month\b/gi, 'monthly'))
  return plain(after) ?? (/\b(?:back(?:ed|s)?[- ]?ups?|saves?|full|incremental)\b/i.test(own) ? undefined : plain(own)) ?? (next && !/\bkept|keep/i.test(next) ? plain(next) : undefined)
}
/** The words of a backup sentence without the part about where the tapes go, so "weekly" is not taken for the backup's own rhythm. */
const withoutAway = (t: string) => { const every = awayEvery(t); return every === undefined ? t : t.split(/(?<=[;,.])\s|\s(?=and\b)/).filter((c) => !AWAY.test(c) || /\bback(?:ed|s)?[- ]?ups?|saves?\b/i.test(c)).join(' ').replace(new RegExp(`(${AWAY.source}).*$`, 'i'), '') }

/** "Synchronous", said of a copy, means nothing confirmed is lost. "Asynchronous" and "kept in sync" do not. */
function saysSynchronous(t: string): boolean {
  const m = /(?:(?<!\bin )(?<!\ba[ -])\b(?:synchronous(?:ly)?|sync(?:mem)?)|(?<=\bin )sync(?:mem|hronous)? (?:mode|replication))\b/i.exec(t)
  return !!m && !/\basync/i.test(t) && !/\b(?:not|never|isn't|no longer|non)[ -](?:\w+ )?$/i.test(t.slice(0, m.index)) && stanceOf(t, m.index, m.index + m[0].length, 'is') === 'is'
}
const HANDS_FREE = /\b(?:automat(?:ic|ed|ically)|orchestrat\w+|scripted)\b/i
/** Words about a copy that is already known: "Keep 30 days", "Tapes go to Iron Mountain every Friday". */
export function followUp(d: Draft, s: Sentence, last: { copy?: DProtection }): boolean {
  const t = s.text, tape = d.protections.filter((p) => p.kind === 'backup-tape'), backups = d.protections.filter((p) => /^backup/.test(p.kind))
  let used = false
  const away = AWAY.exec(t), about = /\btapes?\b|\bcartridges?\b|\bmedia\b/i.test(t) ? tape.at(-1) ?? (last.copy && /^backup/.test(last.copy.kind) ? last.copy : backups.at(-1)) : last.copy
  if (away && about && (about.kind === 'backup-tape' || /\btapes?\b/i.test(t))) {
    const st = stanceOf(t, away.index, away.index + away[0].length, s.base), stays = /\b(?:stay|remain|sit|left|live|kept) (?:in|on|there|at)\b/i.test(t) && /\blibrary\b/i.test(t)
    if (st === 'is' && !stays) { for (const p of about.kind === 'backup-tape' ? tape.filter((x) => x.to === about.to) : [about]) { p.offline ??= true; p.offsiteEveryMin ??= awayEvery(t) } toWhom(d, about, t); say(s, `Tapes leave the building${about.offsiteEveryMin ? ` ${often(about.offsiteEveryMin)}` : ''}, so that copy is out of reach of an attacker${about.keeper && /^[A-Z]/.test(about.keeper) ? `. ${about.keeper} keeps them` : ''}`, about); used = true } else if (st === 'no') { about.offline = false; d.remarks.push({ topic: 'offline', stance: 'no', text: t, line: s.line.n }); say(s, 'Tapes do not leave the building', about); used = true }
  }
  if (!used && tape.length && /\b(?:tapes?|cartridges?|they|it)\b[^.]{0,20}\b(?:stay|remain|sit|live|kept|left|never leave)\b[^.]{0,24}\b(?:library|site|building|room|there)\b/i.test(t) && s.base === 'is') { tape.at(-1)!.offline = false; d.remarks.push({ topic: 'offline', stance: 'no', text: t, line: s.line.n }); say(s, /\blibrary\b/i.test(t) ? 'Tapes stay in the library, within reach of an attacker' : 'Tapes stay in the building, so what destroys the building takes them too', tape.at(-1)); used = true }
  const change = CHANGED.exec(t)
  if (!used && change && s.base === 'is' && stanceOf(t, change.index, change.index + change[0].length, s.base) === 'is') used = changedBySomeone(d, s, tape.at(-1))
  const locked = LOCKED.exec(t)
  if (locked) {
    const st = stanceOf(t, locked.index, locked.index + locked[0].length, s.base)
    if (st === 'is' && last.copy && /^(?:backup|vault|snapshot)/.test(last.copy.kind) && !/\bcop(?:y|ies)\b.*\bask/i.test(t)) { last.copy.immutable = true; say(s, `${last.copy.name}: copies cannot be changed or deleted`, last.copy); used = true } else if (st !== 'is') { d.remarks.push({ topic: 'immutable', stance: st, text: t, line: s.line.n }); say(s, st === 'no' ? 'No copy that is protected from being changed or deleted' : 'Locked copies are not in place yet'); used = true }
  }
  const keep = retentionIn(t)
  if (keep !== undefined && last.copy && last.copy.retentionDays === undefined && !/\b(?:rpo|rto|down|contract|lease|support)\b/i.test(t)) { last.copy.retentionDays = keep; say(s, `Copies are kept for ${keep} days`, last.copy); used = true }
  const how = /\b(?:fail-?over|switch-?over|take-?over|cut-?over)\b[^.;]*?\b(manual(?:ly)?|by hand|runbook|automat(?:ic|ed|ically)|orchestrated|scripted)\b/i.exec(t) ?? /\b(manual|automat(?:ic|ed)|scripted)\s+(?:fail-?over|switch-?over|take-?over|cut-?over)\b/i.exec(t), all = d.protections.filter((p) => !/^(?:backup|vault|snapshot|immutable)/.test(p.kind)), sameLine = all.filter((p) => p.line === s.line.n), crossing = sameLine.length ? sameLine : all
  if (how && crossing.length && !crossing.some((p) => p.origin === t)) { const hand = /^(?:manual|by|runbook)/i.test(how[1]!) || stanceOf(t, how.index, how.index + how[0].length, s.base) === 'no'; for (const p of crossing) p.automated ??= !hand; say(s, `Failover is ${hand ? 'manual' : 'automatic'}`, ...crossing); used = true }
  const near = last.copy && !/^(?:backup|vault|snapshot|immutable)/.test(last.copy.kind) && last.copy.origin !== t && s.line.n - (last.copy.line ?? 0) < 2 ? last.copy : undefined
  if (near && saysSynchronous(t)) { near.rpoMin ??= 0; if (near.kind === 'async-mirror') near.kind = 'sync-mirror'; say(s, `${near.name}: synchronous, so no confirmed work is lost`, near); used = true }
  const led = /^\W*(?:nightly|daily|weekly|hourly|every|full|incremental)\b/i.test(t), every = (led ? intervalIn(t.split(',')[0]!) : undefined) ?? intervalIn(t)
  if ((!used || led) && every !== undefined && last.copy && last.copy.everyMin === undefined && /^\W*(?:it |they |that |this |runs?|full|once|every|nightly|daily|weekly|incremental|copies)/i.test(t)) { last.copy.everyMin = every; say(s, `Copies are made ${often(every)}`, last.copy); used = true }
  return used
}

const CHANGED = /\b(?:chang|swap|rotat|replac)\w*\s+(?:out\s+)?(?:the\s+|that\s+|its\s+|a\s+)?(?:backup\s+)?(?:tapes?|cartridges?)\b|\b(?:tapes?|cartridges?)\s+(?:is|are|gets?)\s+(?:chang|swap|rotat|replac)\w*/i
/** "Somebody changes the tape on Fridays" is how people describe a weekly save. Nothing is known about what is on it. */
function changedBySomeone(d: Draft, s: Sentence, known: DProtection | undefined): boolean {
  const every = intervalIn(s.text), drive = d.devices.filter((x) => d.is(x, 'tape-library')).findLast((x) => !x.site || !s.site || x.site === s.site)
  if (known) { if (every && known.everyMin === undefined) { known.everyMin = every; d.assume(known, 'everyMin', `a save ${often(every)}`, 'that is how often the tape is changed') } say(s, 'The tape is changed by hand', known); return true }
  if (!drive) return false
  const p = d.protect({ name: `${every === 1440 ? 'Nightly backup' : every === 10080 ? 'Weekly backup' : 'Backup'} to tape`, kind: 'backup-tape', from: drive.beside, to: drive, reach: d.reach(drive.beside ? { devices: [drive.beside], said: true } : {}), everyMin: every, origin: s.text, line: s.line.n })
  d.assume(p, 'kind', `a backup to tape${every ? ` ${often(every)}` : ''}`, 'someone changes the tape, so something is written to it, but the text does not say what')
  d.ask(2, `What is saved to the tape${drive.beside ? ` on ${drive.beside.name}` : ''}: the whole system or only the data? And where does the old tape go?`)
  say(s, `${p.name}${drive.beside ? `, for ${drive.beside.name}` : ''}`, p)
  return true
}

/** The firm that keeps the cartridges is worth a note on the library they come out of. */
function toWhom(d: Draft, p: DProtection, t: string) {
  if (/\bhome\b/i.test(t)) { p.keeper = 'home'; if (p.to) d.configure(p.to, { notes: 'Tapes are taken home' }) } else if (/\b(?:bank|safe)\b/i.test(t)) p.keeper = 'safe'
  const who = /\b(?:to|with|by)\s+(?:a\s+|the\s+)?((?:[A-Z][\w&']+\s?){1,3})(?=\s|[.,;]|$)/.exec(t.slice(Math.max(0, t.search(AWAY) - 12)))?.[1]?.trim()
  if (who && !p.to && AWAY.test(who)) p.keeper = who
  if (who && p.to && !d.findSite(who) && !d.matcher.scan(who).length && !/^(?:LTO|Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)/.test(who)) { p.keeper = who; d.configure(p.to, { notes: `Tapes go off site to ${who}` }) }
}

/** A copy described in the notes column of an asset list belongs to the machine on that row. */
export function copyOnRow(d: Draft, text: string, line: Line, device: DDevice) {
  if (!copiesIn(d, text, d.matcher.scan(text), 'is').some((m) => m.layer === 'copy' && m.stance === 'is')) return
  const s: Sentence = { text, line, to: line.n, base: 'is', site: device.site, said: [], objects: [], devices: [device], partitions: [] }
  readCopies(d, s, d.matcher.scan(text), {})
}

export function readCopies(d: Draft, s: Sentence, hits: Hit[], last: { copy?: DProtection }) {
  const text = s.text, found = copiesIn(d, text, hits, s.base).filter((m) => !(m.generic && s.label && m.end <= s.label.length && /^\W*\w/.test(text.slice(m.end + 1)) && copiesIn(d, text.slice(s.label.length), [], s.base).length))
  const cuts = found.map((m, i) => { // each mention owns the words up to the comma or "and" before the next one
    const next = found[i + 1]
    if (!next) return text.length
    const gap = text.slice(m.end, next.start), sep = [...gap.matchAll(/[;.]|,|\b(?:and|but|while|then|plus)\b/g)].at(-1)
    return sep ? m.end + sep.index : next.start
  })
  let made = 0
  const conductors: { name: string; version?: string }[] = [], drawn: DProtection[] = []
  found.forEach((m, i) => {
    const from = i ? cuts[i - 1]! : 0, own = text.slice(from, cuts[i])
    const topic = m.generic ? (m.layer === 'backup' ? 'backup' : 'replication') : m.name
    if (m.stance !== 'is') {
      if (m.generic && LOCKED.test(own)) return // "asking about immutable backups" is about the locking
      d.remarks.push({ topic, stance: m.stance, text, line: s.line.n })
      if (m.stance === 'no' && m.layer !== 'copy') notCovered(d, s, m)
      if (m.kind === 'immutable-snapshot' && !m.generic) d.remarks.push({ topic: 'immutable', stance: m.stance, text, line: s.line.n })
      say(s, m.generic && m.stance === 'no' ? (m.layer === 'backup' ? 'Not backed up, so no backup is drawn' : 'No replication, so none is drawn') : `${{ no: 'Not in place, so not drawn', plan: 'Only being considered, so not drawn', was: 'No longer used, so not drawn', maybe: 'In doubt, so not drawn' }[m.stance]}: ${m.name}`)
      return
    }
    // "the Data Domain replicates": what it holds is the backups, whichever sentence said so
    const box = m.generic && m.layer === 'array' ? hits.findLast((h) => h.end <= m.start && /^\s*(?:(?:also|then|itself|is|are|gets?|and)\s+)*$/.test(text.slice(h.end, m.start)) && /^backup(?:-appliance)?$/.test(h.product?.category ?? ''))?.product : undefined
    const kept = drawn.findLast((p) => /^backup-(?:disk|vtl|tape)$/.test(p.kind)) ?? (box ? d.protections.findLast((p) => /^backup-(?:disk|vtl|tape)$/.test(p.kind) && (p.productId === box.id || p.to?.productId === box.id)) : undefined), there = m.generic && m.layer === 'array' && kept && (box || !/;|\.\s/.test(text.slice(found[i - 1]?.end ?? 0, m.start))) ? siteRefs(d, text).find((r) => r.start > m.start && r.site !== kept.from?.site && r.site !== kept.to?.site)?.site : undefined
    if (there && kept) { // "Cohesity, 35 days, replicates to Hartford": the backups are copied, not the servers
      const q = d.protect({ name: `${kept.name} copy at ${there.name}`, kind: there.kind === 'cloud' ? 'backup-cloud' : kept.kind === 'backup-tape' ? 'backup-disk' : kept.kind, productId: kept.productId, reach: d.reach({ ...kept.reach }), from: kept.from, toSite: there, origin: text, line: s.line.n }, true)
      say(s, `A second copy of the backups at ${there.name}`, q)
      return
    }
    if (box) { d.ask(2, `${box.name} copies the backups somewhere else. Where, and could an administrator delete that copy too?`); say(s, `${box.name} copies the backups to a second place, but the text does not say where, so that copy is not drawn`); return }
    if (m.generic && m.layer === 'array' && !worthDrawing(d, s, own)) return
    // "BRMS saves go to the cloud using the ICC product": ICC carries the backups that BRMS makes
    if (m.layer === 'backup' && m.productId && drawn.some((p) => /^backup/.test(p.kind)) && /\b(?:using|via|through|thru|by way of|by means of)\s+(?:the\s+|our\s+|ibm\s+)*$/i.test(text.slice(0, m.start))) { say(s, `${d.catalog.nameOf(m.productId)} carries the backups there`, d.install({ productId: m.productId, version: versionBeside(d, text, m), on: { kind: 'environment' }, origin: text, line: s.line.n })); return }
    if (RUNS_THE_FAILOVER.test(m.text) && (found.some((x) => x !== m && x.stance === 'is' && /array|server/.test(x.layer)) || crossingNow(d).length)) { conductors.push({ name: /gdps/i.test(m.text) ? 'GDPS' : 'VMware Site Recovery Manager', version: versionBeside(d, text, m) }); return }
    const p = draw(d, s, m, own, found.length === 1)
    if (p) { last.copy = p; made++; drawn.push(p) }
    const version = m.productId && /^(?:backup|ha-dr)$/.test(d.catalog.product(m.productId)?.category ?? '') ? versionBeside(d, text, m) : undefined
    if (version) say(s, `${m.name} is at ${version}`, d.install({ productId: m.productId, version, on: { kind: 'environment' }, origin: text, line: s.line.n }))
  })
  for (const { name, version } of conductors) { // it starts the recovery; something else moves the data
    const run = crossingNow(d).filter((p) => p.line === s.line.n), on = run.length ? run : crossingNow(d).slice(-1)
    for (const p of on) { p.automated ??= true; if (name === 'GDPS' && /mirror|active-active/.test(p.kind)) p.productId ??= known(d, name).productId }
    d.install({ ...known(d, name), version, on: { kind: 'environment' }, origin: text, line: s.line.n })
    say(s, `${name}${version ? ` ${version}` : ''} runs the failover`, ...on)
  }
  followUp(d, s, made ? last : { copy: last.copy })
  return made
}
/** "30 AIX LPARs on an E980 which isn't replicated": whatever else is mirrored, these are not. */
function notCovered(d: Draft, s: Sentence, m: CopyMention) {
  const from = Math.max(0, ...[...s.text.slice(0, m.start).matchAll(/[;.]\s|\b(?:but|while|whereas)\b/g)].map((x) => x.index)), clause = s.text.slice(from, m.end).toLowerCase()
  const named = s.partitions.filter((p) => p.named && clause.includes(p.name.toLowerCase())), alike = new Set(s.partitions.map((p) => p.osId)).size === 1 ? s.partitions : [], partitions = named.length ? named : alike
  const devices = s.devices.filter((x) => d.is(x, 'server', 'mainframe'))
  if (partitions.length || devices.length) d.uncovered.push({ backup: m.layer === 'backup', partitions, devices })
}
const known = (d: Draft, name: string) => { const id = d.matcher.best(name)?.product?.id; return id ? { productId: id } : { label: name } }
/** "Veritas NetBackup 10.4", "Zerto 9.7": the release that was named with the product, which decides whether it is still supported. */
function versionBeside(d: Draft, text: string, m: CopyMention): string | undefined {
  const h = d.matcher.scan(text).find((x) => x.start < m.end && x.end > m.start && x.product), p = h?.product
  if (!h || !p) return undefined
  const v = /^\s*(?:v|ver\.?|version|release|rel\.?|r)?\s*(\d{1,2}(?:\.\d+)+[a-z]?|20\d\d[A-Z]?|\d{1,2})(?![\w%]|\.\d|\s*(?:x|[TGMP]B|cores?|VMs?|virtual|LPARs?|partitions?|servers?|hosts?|users?|sites?|nodes?|jobs?|years?|days?|weeks?|months?|hours?|hrs?|min\w*|restore|copies|tapes?|drives?)\b)/i.exec(`${/(?<=[a-z\s])v?\d[\d.]*[A-Z]?$/i.exec(h.text)?.[0] ?? ''}${text.slice(h.end)}`)?.[1]
  if (!v || /[.a-z]/i.test(v)) return v
  if (!p.versions.length) return new RegExp(`${v}\\s*(?:$|[.,;)]|(?:backs?|does|is|runs?|for|to|on|with|and|protects?|handles?|covers?|copies|replicates?)\\b)`, 'i').test(text.slice(h.start, h.end + 24)) ? v : undefined // the library lists no releases to check against
  return [...p.versions.map((x) => x.version), ...p.aliases].some((x) => new RegExp(`(?:^|\\D)${v}(?:\\D|$)`).test(x)) ? v : undefined // "Veeam 14 restore points"
}
const crossingNow = (d: Draft) => d.protections.filter((p) => /^(?:active-active|sync-mirror|async-mirror|logical-replication)$/.test(p.kind))
/** "Replication" alone, as a topic, is not a statement that something replicates. */
const worthDrawing = (d: Draft, s: Sentence, own: string) => /\b(?:to|between|across|from|with|over)\b/i.test(own) && (d.sites.length > 1 || d.sites.some((x) => x.roleSaid && x.role === 'dr') || /\b(?:sites?|dr|data ?cent(?:er|re)s?|arrays?|boxes)\b/i.test(own) || s.devices.length > 1)

function draw(d: Draft, s: Sentence, m: CopyMention, own: string, only: boolean): DProtection | undefined {
  const text = s.text, refs = siteRefs(d, text).filter((r) => only || (r.start >= text.indexOf(own) && r.end <= text.indexOf(own) + own.length))
  // "it runs from Memphis to Little Rock" says it outright
  const way = refs.find((r, i) => i > 0 && /\b(?:to|into)\s+(?:the\s+|our\s+)?$/i.test(text.slice(refs[i - 1]!.end, r.start)) && r.start - refs[i - 1]!.end < 24 && /\bfrom\s+(?:the\s+|our\s+)?$/i.test(text.slice(0, refs[i - 1]!.start)) && r.site !== refs[i - 1]!.site)
  const to = way?.site ?? refs.find((r) => /\b(?:to|into|at|in|over to|toward[s]?|with|between|and)\s+(?:the\s+|our\s+|their\s+)?(?:\w+\s+){0,2}$/i.test(text.slice(Math.max(0, r.start - 24), r.start)) && r.site !== (s.site ?? d.home))?.site ?? refs.find((r) => r.site !== d.home)?.site ?? (m.layer === 'backup' ? undefined : s.clouds?.find((c) => c !== s.site)) ?? (/^(?:array|server)$/.test(m.layer) && !m.local && (s.spot ?? s.site)?.role === 'dr' && !s.devices.some((x) => x.site !== (s.spot ?? s.site)) ? s.spot ?? s.site : undefined)
  const gear = s.devices.filter((x) => only || own.toLowerCase().includes((x.label ?? x.name).toLowerCase()) || d.matcher.scan(own).some((h) => h.product && h.product.id === x.productId) || (d.is(x, 'tape-library', 'virtual-tape') && /tape|vtl/i.test(own)))
  const reach = reachOf(d, s, m, own, only), base = { reach, productId: m.productId, origin: text, line: s.line.n }
  if (m.layer === 'backup') return backup(d, s, m, own, gear, to, base)
  const sync = saysSynchronous(own), kind = sync && m.kind === 'async-mirror' ? 'sync-mirror' : m.kind
  if (m.layer === 'copy') {
    const from = gear.find((x) => d.is(x, 'storage-array', 'storage-virtualizer'))
    const p = d.protect({ ...base, name: m.name, kind: m.kind, from, everyMin: intervalIn(own), retentionDays: retentionIn(own), immutable: m.immutable })
    say(s, `${m.kind === 'immutable-snapshot' ? 'Locked snapshots' : 'Snapshots'}${from ? ` on ${from.name}` : ''}${p.everyMin ? `, ${often(p.everyMin)}` : ''}${p.retentionDays ? `, kept ${p.retentionDays} days` : ''}`, p)
    return p
  }
  const vtl = m.generic ? gear.filter((x) => d.is(x, 'virtual-tape')).sort((a, b) => Number(b.site === d.home) - Number(a.site === d.home)) : [], stores = m.layer === 'array' && !m.vms ? gear.filter((x) => d.is(x, 'storage-array', 'storage-virtualizer')) : [], arrays = vtl.length > 1 ? vtl : stores.length ? stores : gear.filter((x) => d.is(x, 'storage-array', 'storage-virtualizer', 'mainframe', 'server')), together = arrays.length > 1 && arrays[0]!.site && arrays[0]!.site === arrays[1]!.site ? arrays[0]!.site : undefined
  // "Dayton (DR): 4 R750, Zerto for 40 VMs": the copies arrive there, they do not go from one of these to the next
  const dir = together?.role === 'dr' && m.layer !== 'cluster' && !m.local ? [] : together && to && to !== together ? arrays.slice(0, 1) : arrays.length > 1 ? arrays : []
  const rpo = /\bRPO\b[^.;,]{0,24}?(\d+(?:\.\d+)?)\s*(\w+)/i.exec(own), behind = new RegExp(String.raw`\b(?:about|around|roughly|~)?\s*${VALUE}\s*(${UNIT})\s+(?:behind|lag|delay|delta)`, 'i').exec(own)
  const target = /\b(?:target|need|want|require|should|goal|they say)\b/i.test(own)
  if (m.os && m.layer !== 'array') for (const x of own.matchAll(/\b(?:from |replicat\w+ |mirrors? )([A-Z][A-Z0-9_-]{2,})\s+(?:to|->|=>)\s+([A-Z][A-Z0-9_-]{2,})\b/g)) for (const [k, n] of [x[1]!, x[2]!].entries()) if (!d.findPartition(n) && !d.named(n) && !d.matcher.scan(n).length && !d.findSite(n)) nameEnd(d, s, m, n, k > 0)
  const ends = /\b(?:from )?([\w.-]+)\s+(?:to|into|->|=>)\s+([\w.-]+)/gi
  let pair = m.layer === 'array' ? undefined : [...own.matchAll(ends)].map((x) => [d.findPartition(x[1]!), d.findPartition(x[2]!)] as const).find((x): x is [DPartition, DPartition] => !!x[0] && !!x[1] && x[0] !== x[1])
  // "ORAPRD ..., Data Guard to ORADR": the one being copied was named earlier in the sentence
  const onto = pair || m.layer === 'array' ? undefined : [...own.matchAll(/\b(?:to|into|onto)\s+(?:the\s+)?([\w.-]+)/gi)].map((x) => d.findPartition(x[1]!)).find(Boolean), source = onto && (s.partitions.find((x) => x !== onto && x.purpose !== 'dr' && x.purpose !== 'ha') ?? s.partitions.find((x) => x !== onto))
  if (onto && source) pair = [source, onto]
  if (pair && !pair[1].osId && pair[0].osId) { pair[1].osId = pair[0].osId; d.assume(pair[1], 'osId', d.shortName(pair[0].osId) ?? 'the same system', `it receives the copy of ${pair[0].name}`) }
  if (pair && (!pair[1].device || pair[1].device === pair[0].device)) d.ask(2, `Which machine does ${pair[1].name} run on, and is it in a different building from ${pair[0].name}?`)
  const p = d.protect({
    ...base, name: m.name, kind, app: m.app, standIn: m.vms && RUNS_THE_FAILOVER.test(m.text) ? true : undefined, from: pair ? pair[0].device : dir[0], to: pair ? pair[1].device : dir[1], toSite: m.local || pair ? undefined : to, automated: m.automated,
    everyMin: /^(?:async-mirror|logical-replication|db-replication|host-mirror)$/.test(kind) && !/\b(?:test|drill|exercise|check|review|report|fail)\w*/i.test(own) ? intervalIn(own) : undefined, // "replicated every 15 minutes"
    rpoMin: rpo && !target ? toMinutes(rpo[1]!, rpo[2]!) : behind ? toMinutes(behind[1]!, behind[2]!) : sync ? 0 : undefined,
  })
  if (pair) { p.from = pair[0].device; p.to = pair[1].device; p.reach = { ...reach, partitions: [pair[0]], os: new Set(), workloads: [], vms: false, said: true } }
  if (/\b(?:manual(?:ly)?|by hand|runbook)\b/i.test(own)) p.automated = false; else if (HANDS_FREE.test(own)) p.automated = !/\b(?:no|not|without|isn't|never)\b[^,;.]{0,20}$/i.test(own.slice(0, own.search(HANDS_FREE)))
  if (vtl.length > 1) { p.name = 'Virtual tape replication'; p.reach = d.reach({ devices: [vtl[0]!], said: true }); say(s, `The virtual tape libraries at ${vtl.map((x) => x.site?.name ?? 'one site').join(' and ')} copy to each other`, p); return p }
  if (m.generic) {
    d.assume(p, 'kind', plainName(kind), `the notes say data replicates but not how, so storage replication ${kind === 'sync-mirror' ? '' : 'with a short delay '}is shown`)
    d.ask(3, 'How does the data replicate between sites: by the storage, by the database, or by software on the server? How far behind is the copy?')
  }
  if (m.vms && RUNS_THE_FAILOVER.test(m.text)) { // it starts the machines at the other end; something else has to copy them there
    d.assume(p, 'kind', 'a delayed copy of the virtual machines\' disks', 'Site Recovery Manager only starts the recovery, and the text does not say what copies the data')
    d.install({ ...known(d, 'VMware Site Recovery Manager'), version: versionBeside(d, text, m), on: { kind: 'environment' }, origin: text, line: s.line.n })
  } else if (m.vms) d.assume(p, 'kind', 'a delayed copy of the virtual machines\' disks', `${m.name} sends changed disk blocks, and the copies stay switched off until they are needed`)
  if (/metro\/global/i.test(m.name)) say(s, 'A synchronous copy nearby and a delayed copy further away', p)
  say(s, `${m.name}${to && !m.local ? ` to ${to.name || 'the second site'}` : ''}${p.everyMin ? `, ${often(p.everyMin)}` : ''}${describeReach(reach)}`, p)
  return p
}

/** "MIMIX replicates PRODI to HAI" names two partitions, and the product says which system they run. */
function nameEnd(d: Draft, s: Sentence, m: CopyMention, name: string, target: boolean) {
  const os = [...d.catalog.products.values()].find((p) => p.category === 'os' && SYSTEM[m.os!].test(p.name)), p = d.partition({ name, origin: s.text, line: s.line.n })
  p.osId ??= os?.id
  if (target) p.purpose ??= 'ha'
  if (os) d.assume(p, 'osId', os.name, `${m.name} works on it`)
  s.partitions.push(p)
}
const SYSTEM: Record<NonNullable<CopyMention['os']>, RegExp> = { i: /^IBM i\b/, aix: /\bAIX\b/, z: /\bz\/OS\b/, linux: /Red Hat Enterprise Linux/, windows: /Windows Server/ }

function backup(d: Draft, s: Sentence, m: CopyMention, own: string, gear: DDevice[], to: DSite | undefined, base: { reach: Reach; productId?: string; origin: string; line: number }): DProtection {
  const has = (...c: string[]) => gear.find((x) => d.is(x, ...c)), tape = has('tape-library'), vtl = has('virtual-tape'), disk = has('backup-appliance') ?? has('file-object-storage', 'storage-array')
  let guessed: DDevice | undefined, taped = false
  const cloud = to?.kind === 'cloud' ? to : s.clouds?.[0], saysTape = /\btapes?\b|\blto\b|\bTS\d{4}\b/i.test(own) && !/\bno tapes?\b/i.test(own)
  const kinds: { kind: DProtection['kind']; to?: DDevice; toSite?: DSite; said: string }[] = []
  if (vtl || /\bvtl\b|virtual tape/i.test(own)) kinds.push({ kind: 'backup-vtl', to: vtl, said: 'virtual tape' })
  const box = disk || vtl || tape ? undefined : gear.find((x) => d.is(x, 'server') && x.origin === s.text && new RegExp(String.raw`(?:\bto|->|=>|\u2192|\bonto)\s+(?:an?\s+|the\s+|our\s+|its own\s+)?(?:[A-Z][a-z]+\s+)?${x.name.replace(/\s\d$/, '').replace(/[^\w]/g, '.')}`, 'i').test(own)) // "Veeam -> R740xd with local disk"
  if (disk || box || /\b(?:to|on) (?:\w+ ){0,3}(?:disk|nas|repo(?:sitory)?|usb|share|backup server)\b|\b(?:disk|container|directory|storage|file) pools?\b/i.test(own)) kinds.push({ kind: 'backup-disk', to: disk ?? box, said: 'disk' })
  if (tape || (saysTape && !kinds.some((k) => k.kind === 'backup-vtl' && !/\b(?:physical|real) tape|to tape\b/i.test(own)))) kinds.push({ kind: 'backup-tape', to: tape, said: 'tape' })
  if ((cloud && !(tape && !/\b(?:cloud|object|cos|s3|blob)\b/i.test(own))) || /\b(?:cloud|s3|object storage|blob|wasabi|cos)\b/i.test(own)) kinds.push({ kind: 'backup-cloud', toSite: cloud, said: 'the cloud' })
  if (!kinds.length) { // "TS4300 with 2 drives. BRMS does a full save every night": the machine was named just before
    const target = (x: DDevice) => d.is(x, 'tape-library', 'virtual-tape', 'backup-appliance'), beside = [...new Set((d.onLine.get(s.line.n) ?? []).filter(target))], ownBox = /cohesity|rubrik|datto|unitrends|data ?domain|avamar/i.test(m.name), all = ownBox ? [] : d.devices.filter((x) => target(x) && !(m.vms && d.is(x, 'virtual-tape')) && !(base.reach.vms && d.is(x, 'virtual-tape')) && (!x.site || !s.site || x.site === s.site)), x = beside.length === 1 ? beside[0] : all.length === 1 ? all[0] : undefined
    // a full system save, or BRMS with nothing else said, goes to tape or to something that behaves like tape
    if (!x && (m.kind === 'backup-tape' || /^brms$/i.test(m.name))) { kinds.push({ kind: 'backup-tape', said: 'tape' }); taped = true }
    if (x) { const kind = d.is(x, 'tape-library') ? 'backup-tape' : d.is(x, 'virtual-tape') ? 'backup-vtl' : 'backup-disk'; kinds.push({ kind, to: x, said: kind === 'backup-tape' ? 'tape' : kind === 'backup-vtl' ? 'virtual tape' : 'disk' }); if (!beside.length) guessed = x }
  }
  const removable = /\brdx\b|\b(?:removable|usb|external)[ -](?:disks?|drives?|hard drives?|cartridges?)\b/i.test(own)
  if (removable && !kinds.some((k) => k.kind === 'backup-tape')) { kinds.splice(0, kinds.length, ...kinds.filter((k) => k.kind !== 'backup-disk')); kinds.push({ kind: 'backup-disk', said: 'removable disk' }) }
  const unsure = !kinds.length
  if (unsure) kinds.push({ kind: 'backup-disk', said: 'disk' })
  const store = d.matcher.scan(own).find((h) => h.product?.category === 'cloud-storage')?.product
  const plain = /[,(]\s*(\d+)\s*(days?|weeks?|months?|years?)\s*(?=[,;.)]|$)/i.exec(own), whole = intervalIn(withoutAway(own)), keep = retentionIn(own) ?? (plain ? Math.round(toMinutes(plain[1]!, plain[2]!)! / 1440) : undefined), lock = LOCKED.exec(own), away = AWAY.exec(own)
  let first: DProtection | undefined
  const rhythms = kinds.length > 1 ? rhythmOf(withoutAway(own)) : undefined
  kinds.forEach((k, i) => {
    const every = rhythms ? rhythms(k.said) : whole
    const what = every === 1440 ? 'Nightly' : every === 10080 ? 'Weekly' : every === 60 ? 'Hourly' : ''
    const p = d.protect({ ...base, productId: base.productId ?? (k.kind === 'backup-cloud' ? store?.id : undefined), name: m.generic ? `${what || 'Backup'}${what ? ' backup' : ''} to ${k.said}` : `${m.name} to ${k.said}`, kind: k.kind, to: k.to, toSite: k.toSite ?? (to && to.kind !== 'cloud' && to !== s.site && /\bto\b/i.test(own) ? to : undefined), everyMin: every, retentionDays: i === 0 || kinds.length === 1 ? keep : undefined })
    if (unsure && !p.to) { p.name = m.generic ? 'Backup' : m.name; d.assume(p, 'kind', 'Backup to disk', 'the notes say backups run but not where they are written'); d.ask(2, `${m.generic ? 'Backups run' : `${m.name} runs the backups`}, but where are the copies written, and is any copy kept away from the building?`) }
    if (taped) { d.assume(p, 'kind', 'Backup to tape', `${m.name} normally writes to tape or virtual tape, and the text does not say which`); d.ask(2, `${m.name} runs, but what does it write to: tape, virtual tape or the cloud? And where is that copy kept?`) }
    if (guessed) d.assume(p, 'to', guessed.name, 'it is the only place for backups the notes describe')
    if ((k.kind === 'backup-tape' || k.said === 'removable disk') && away) { const st = stanceOf(s.text, s.text.indexOf(away[0]), s.text.indexOf(away[0]) + away[0].length, s.base); if (st === 'is') { p.offline = true; p.offsiteEveryMin ??= awayEvery(s.text); toWhom(d, p, s.text) } else if (st === 'no') { p.offline = false; d.remarks.push({ topic: 'offline', stance: 'no', text: s.text, line: s.line.n }) } }
    if (lock && stanceOf(s.text, s.text.indexOf(lock[0]), s.text.indexOf(lock[0]) + lock[0].length, s.base) === 'is') { if (kinds.length === 1 || locks(own, lock.index, k.said, kinds.map((x) => x.said))) p.immutable = true }
    first ??= p
    say(s, `${cap(p.name)}${k.to ? ` (${k.to.name})` : ''}${every ? `, ${often(every)}` : ''}${keep && i === 0 ? `, kept ${keep} days` : ''}${p.offline ? `, and the ${k.kind === 'backup-tape' ? 'tapes' : 'disks'} leave the building${p.offsiteEveryMin ? ` ${often(p.offsiteEveryMin)}` : ''}` : ''}${describeReach(p.reach)}`, p)
  })
  return first!
}

const WHERE: Record<string, RegExp> = { tape: /\btapes?\b|\blto\b|\bts\d{4}\b/i, 'the cloud': /\b(?:cloud|s3|object storage|blob|wasabi|cos|azure|aws)\b/i, disk: /\bdisk\b|\brepo|\bnas\b|\bappliance\b/i }
/** "to a StoreOnce plus an immutable copy in Wasabi": only the copy those words belong to is locked. */
function locks(own: string, at: number, said: string, all: string[]): boolean {
  const cuts = [0, ...[...own.matchAll(/[;,]\s|\s(?:and|then|plus|with)\s/g)].map((x) => x.index), own.length], i = cuts.findLastIndex((c) => c <= at), part = own.slice(cuts[i], cuts[i + 1]), owners = all.filter((x) => WHERE[x]?.test(part))
  return owners.length ? owners.includes(said) : said !== 'tape' || /worm/i.test(own)
}

/** "Commvault to a DD6400, copy to S3 weekly": weekly is the cloud copy. "To disk and tape nightly" is both. */
function rhythmOf(own: string): (said: string) => number | undefined {
  const target: Record<string, RegExp> = { tape: /\btapes?\b|\blto\b|\bts\d{4}\b/i, 'the cloud': /\b(?:cloud|s3|object storage|blob|wasabi|cos|azure|aws)\b/i, disk: /\bdisk\b|\brepo|\bnas\b|\bto (?:an?|the|our|their) [A-Z][\w-]*\d/ }
  const parts = own.split(/[;,]\s*|\s+(?:and|then|plus)\s+(?=(?:a |an |the )?(?:cop\w+|send\w*|dupli\w+|to|then|weekly|nightly|daily|monthly|off)\b)/i), all = intervalIn(own), owner = parts.map((p) => Object.keys(target).filter((k) => target[k]!.test(p))), rate = parts.map((p) => intervalIn(p))
  return (said) => {
    const i = owner.findIndex((o) => o.includes(said))
    if (i < 0 || rate.some((r, k) => r !== undefined && !owner[k]!.length)) return i >= 0 && rate[i] !== undefined ? rate[i] : all
    return rate[i] ?? rate.slice(0, i).findLast((r) => r !== undefined)
  }
}

function reachOf(d: Draft, s: Sentence, m: CopyMention, own: string, only: boolean): Reach {
  const scope = only ? s.text : own, r = d.reach({ os: new Set(), vms: false }), rest = `${scope.slice(0, Math.max(0, scope.indexOf(m.text)))} | ${scope.slice(scope.indexOf(m.text) + m.text.length)}`
  for (const f of familiesIn(rest)) r.os.add(f)
  r.vms = saysVms(rest)
  const at = Math.max(0, scope.indexOf(m.text)), clause = `${scope.slice(0, at).split(/[;,](?!\s*(?:and\s+)?[A-Z][\w-]+\s*(?:,|and\b))/).at(-1)} ${scope.slice(at).split(/[;,]/)[0]}`, within = (t: string) => s.partitions.filter((p) => p.named && new RegExp(`\\b${p.name.replace(/[^\w]/g, '.')}\\b`, 'i').test(t)), close = within(clause)
  r.partitions = close.length ? close : within(rest)
  if (!r.partitions.length && m.layer !== 'backup') for (const a of appsIn(d, rest)) { const w = d.workloads.find((x) => x.name === a.name); if (w && a.stance === 'is') r.workloads.push(w) }
  if (m.layer === 'backup' && /\b(?:for|of|the)\b/i.test(rest)) for (const a of appsIn(d, rest)) { const w = d.workloads.find((x) => x.name === a.name); if (w && a.stance === 'is') r.workloads.push(w) }
  if (r.partitions.length) { r.os.clear(); r.vms = false; r.workloads = [] }
  r.said = r.os.size > 0 || r.vms || r.partitions.length > 0 || r.workloads.length > 0
  if (!r.said) { if (m.os) r.os.add(m.os); r.vms = !!m.vms; if (m.app) for (const w of d.workloads) if (m.app.test(w.name)) r.workloads.push(w) } else if (m.os && !r.partitions.length && !r.os.has(m.os)) { r.os = new Set([m.os]); r.vms = false }
  r.site = s.spot ?? s.site
  return r
}
const NAMES: Record<string, string> = { i: 'IBM i', aix: 'AIX', linux: 'Linux', windows: 'Windows', z: 'z/OS' }
function describeReach(r: Reach): string {
  const bits = [...r.partitions.map((p) => p.name), ...r.workloads.map((w) => w.name), ...[...r.os].map((o) => NAMES[o] ?? o), ...(r.vms ? ['the virtual machines'] : [])]
  return bits.length ? `, for ${bits.join(', ')}` : ''
}
