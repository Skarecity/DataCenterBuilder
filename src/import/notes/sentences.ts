import type { Line } from '../types'
import type { DDevice, DObject, DPartition, DSite } from '../types'
import { airport } from '../gazetteer'
import { isCity, isTown } from './cities'
import { NOUN, ROLE_WORD } from './place-words'
import { JOB, labelStance, type Stance } from './stance'

/** Notes cut into sentences that remember which line they came from and which heading they sit under. */
export interface Sentence {
  text: string; line: Line; to: number
  label?: string // "Storage" in "Storage: two arrays"
  base: Stance // from the heading or label
  site?: DSite; heading?: string
  said: string[]; objects: DObject[] // what it was understood to say
  devices: DDevice[]; partitions: DPartition[]; spot?: DSite; clouds?: DSite[]
  spans?: { start: number; end: number; devices: DDevice[] }[] // where in the sentence each machine is named
  pointed?: { start: number; end: number }[] // words that describe partitions already drawn
}
export interface Heading { text: string; line: Line; level: number; closed?: boolean }
export type Piece = { heading: Heading } | { sentence: Sentence }

const VERB = /\b(?:is|are|was|were|has|have|had|runs?|uses?|goes|gets|do|does|did|can|could|will|would|need|needs|want|wants|said|says|thinks?|keeps?|lives?|sits?|replicates?|backs?|been)\b/i
const BULLET = /^\s*(?:[-*\u2022\u25CF\u25E6\u2013\u2023>]|\d{1,2}[.)]|[a-z][.)]|\[[ x]?\])\s+/i
const GENERAL = /\b(?:backups?|protection|resilien\w*|recovery|applications?|business|workloads?|network(?:ing)?|wan|general|overall|overview|notes|other|people|commercial|security|summary|between|how|what|who|why|cop(?:y|ies)|replication|targets?|questions?|next steps)\b/i

export const stripBullet = (s: string) => s.replace(BULLET, '').replace(/\*\*|__/g, '').trim()

function headingText(lines: Line[], i: number, isProduct: (s: string) => boolean): { text: string; level: number } | null {
  const raw = lines[i]!.text, t = raw.trim()
  const md = /^(#{1,6})\s+(.*?)\s*#*$/.exec(t)
  if (md) return { text: md[2]!.replace(/:$/, ''), level: md[1]!.length }
  const bold = /^(?:\*\*|__)(.+?)(?:\*\*|__):?$/.exec(t)
  if (bold) return { text: bold[1]!.replace(/:$/, ''), level: 3 }
  if (/^[=\-~_]{3,}$/.test(lines[i + 1]?.text.trim() ?? '') && t && t.length < 80) return { text: t.replace(/:$/, ''), level: 2 }
  const wrapped = /^[=\-~*\[]{2,}\s*(.+?)\s*[=\-~*\]]{2,}$/.exec(t)
  if (wrapped && /[a-z]/i.test(wrapped[1]!)) return { text: wrapped[1]!.replace(/:$/, ''), level: 2 }
  const star = /^(?:\*\s*([^*]+?)\s*\*|\[\s*([^\]]{3,}?)\s*\]):?$/.exec(t), starred = star?.[1] ?? star?.[2]
  if (starred && starred.split(/\s+/).length < 8 && !isProduct(starred)) return { text: starred.replace(/:$/, ''), level: 3 }
  const town = townLine(raw, lines[i + 1]?.text ?? '')
  if (town) return { text: town, level: 3 }
  if (t.length < 110 && JOB.test(t) && /\b(?:19|20)\d\d\s*(?:-|\u2013|\u2014|to|until)\s*(?:(?:19|20)\d\d|present|current|now|today)\W*$/i.test(t) && !/[.!?]\s+\S/.test(t)) return { text: t, level: 3 }
  const alone = !lines[i - 1]?.text.trim() && !!lines[i + 1]?.text.trim()
  if (alone && !BULLET.test(raw) && t.split(/\s+/).length < (labelStance(t) ? 11 : 7) && !/[.!?,;]$/.test(t) && BULLET.test(lines[i + 1]!.text) && !isProduct(t) && (labelStance(t) || GENERAL.test(t) || /^[a-z&\/ $]+:?$/.test(t))) return { text: t.replace(/:$/, ''), level: 4 } // "wants" above a list
  if (BULLET.test(raw) || t.length > 72 || t.split(/\s+/).length > 9) return null
  if (/[.!?,;]$/.test(t) || VERB.test(t) || isProduct(t)) return null
  if (/:$/.test(t)) return { text: t.slice(0, -1), level: 4 }
  if (/\d\s*(?:x|TB|GB|cores?|%)/i.test(t)) return null
  const shouty = t === t.toUpperCase() && /[A-Z]{3}/.test(t) && !/:\s/.test(t)
  const titled = /^(?:the )?(?:production|prod|primary|main|secondary|second|third|dr|ha|disaster recovery|recovery|backup|head ?office|hq|site|data ?cent(?:er|re)|colo|branch|cloud)\b/i.test(t) && !/:\s*\S/.test(t)
  return (alone && (titled || /^[A-Z][\w /&,()'\u2013-]+$/.test(t))) || shouty || (titled && /[-\u2013\u2014(,]/.test(t) && !lines[i - 1]?.text.trim()) ? { text: t, level: 4 } : null
}

const TOWN_LINE = new RegExp(String.raw`^([A-Za-z][\w'. -]*?)(?:,?\s+([A-Z]{2}))?(?:\s*(?:\(([^()]{1,30})\)|(?:\s[-\u2013\u2014]|[:,\/])\s*([\w \/&-]{1,30})))?\s*:?$`), PURPOSE = new RegExp(String.raw`^(?:the\s+)?(?:(?:${ROLE_WORD}|${NOUN}|live|active|passive|plant|store|shop|yard|mill|factory|small|big|old|new|own|and)[\s\/,&-]*)+$`, 'i')
/** "BEAUMONT (DR)", "Rockford, IL:", "2. Reno - main": a town on a line of its own stands above what is there. */
function townLine(raw: string, next: string): string | null {
  const listed = BULLET.test(raw), t = raw.trim().replace(BULLET, '')
  if (!next.trim() || !townHeading(t)) return null
  if (listed && !(/^\s*(?:\d|[a-z][.)]|>)/.test(raw) && (/^\s+\S/.test(next) || (BULLET.test(next) && !/^\s*(?:\d|>)/.test(next)) || (/^\s*>/.test(raw) && !/^\s*>/.test(next))))) return null
  return t.replace(/:$/, '')
}
/** The town a heading names, with the state and the part it plays when those are given. */
export function townHeading(text: string): { name: string; state?: string; said?: string } | null {
  const m = text.length < 60 ? TOWN_LINE.exec(text.trim()) : null, said = (m?.[3] ?? m?.[4])?.trim(), name = m?.[1]
  if (!m || !name || !(isTown(name) || airport(name)) || (said ? !PURPOSE.test(said) : !(isCity(name) || m[2] || (name === name.toUpperCase() && name.length > 3)))) return null
  return { name: airport(name) || /[A-Z][a-z]/.test(name) ? name : name.toLowerCase().replace(/(?<![\w'])[a-z]/g, (c) => c.toUpperCase()), state: m[2], said }
}

/** Splits on full stops, not on "7.3", "Inc." or "St. Louis". */
function split(text: string): { text: string; at: number }[] {
  const out: { text: string; at: number }[] = []
  let from = 0
  for (const m of text.matchAll(/[.!?]["')]?\s+(?=["'(]?(?:[A-Z0-9]|(?<=[a-z]{4}\.\s|\b[A-Z]{2}\.\s)[a-z]{3,}|(?:they|we|it|he|she|there|no|also|but|and|not|then|their|our|the|everything|nothing|z1\d|i\d{1,2}|iSeries|pSeries|iCluster|vSphere|vCenter|x86)\b))|;\s+|\s+\/\/\s+/g)) {
    const end = m.index + 1, before = text.slice(from, end)
    if (/\b(?:e\.g|i\.e|vs|approx|inc|ltd|corp|co|st|mt|mr|mrs|ms|dr|no|rel|ver|incl|etc|dept|ext|est|min|max|gen|info|spec|specs|misc|equiv|config|prod|maint|mgmt|admin|assy|avail|temp|orig|curr|appr|mins|secs|hrs)\.$/i.test(before) && !/\b(?:DR|no)\.$/.test(before)) continue
    out.push({ text: before, at: from }); from = m.index + m[0].length
  }
  out.push({ text: text.slice(from), at: from })
  return out.filter((s) => /[\p{L}\p{N}]/u.test(s.text))
}

/** "disk: PRODI=14TB" and "web server has 2TB" start a line of their own. Nobody's editor wraps past 100 characters, or in front of a label. */
const ownLine = (line: string, next: string) => /^\s*[a-z][\w &/-]{0,24}[:=]/.test(next) || (line.trimEnd().length > 100 && !/(?:,|\b(?:and|with|to|the|of|a|an|on|in|at|for|by|from|or|is|are|has|have|about|than|over))\s*$/i.test(line))

/** An editor breaks a line only when the next word would not fit. Someone who types without capitals ends lines wherever a thought ends. */
function wrapped(lines: Line[], j: number): boolean {
  let from = j, to = j
  while (lines[from - 1]?.text.trim()) from--
  while (lines[to + 1]?.text.trim()) to++
  const run = lines.slice(from, to + 1).map((l) => l.text.trimEnd()), casual = run.filter((x) => /^\s*[a-z]/.test(x)).length, width = Math.max(...run.map((x) => x.length))
  if (run.length < 4 || casual < run.length - 1) return true
  return lines[j]!.text.trimEnd().length + 1 + (/^\s*(\S+)/.exec(lines[j + 1]!.text)?.[1]!.length ?? 0) > width && width <= 100
}

export function toPieces(lines: Line[], isProduct: (s: string) => boolean): Piece[] {
  const out: Piece[] = []
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!
    if (!l.text.trim() || /^[\s\-=_*~#|+.]+$/.test(l.text)) continue
    const h = headingText(lines, i, isProduct)
    if (h) { out.push({ heading: { text: h.text, line: l, level: h.level } }); continue }
    // a sentence wrapped by the editor it was typed in continues in lower case on the next line
    let text = stripBullet(l.text), j = i
    const marks = [{ at: 0, line: l }]
    while (j + 1 < lines.length && !ownLine(lines[j]!.text, lines[j + 1]!.text) && lines[j]!.text.trim().length > 44 && !/[.!?:;]\s*$/.test(lines[j]!.text) && !BULLET.test(lines[j + 1]!.text) && ((/^\s*[a-z(]/.test(lines[j + 1]!.text) && wrapped(lines, j)) || /(?:,|\b(?:and|with|to|the|of|a|an|on|in|at|for|by|from|or|is|are|has|have|about|than|over))\s*$/i.test(lines[j]!.text)) && lines[j + 1]!.text.trim()) {
      j++
      marks.push({ at: text.length + 1, line: lines[j]! })
      text += ` ${lines[j]!.text.trim()}`
    }
    const label = /^([A-Za-z][\w /&()'.-]{0,42}?)\s*(?::\s+|\s[-\u2013]\s)(?=\S)/.exec(text)?.[1], named = label && label.split(/\s+/).length <= 6 && !VERB.test(label.replace(/\b(?:wants?|needs?)\b/i, '')) ? label : undefined
    let role: string | undefined // "S1022. DR: S914.": what follows belongs to DR
    for (const part of split(text)) {
      const inner = part.at ? /^((?:dr|disaster recovery|recovery|prod(?:uction)?|primary|secondary|standby)(?: (?:site|side|dc|data ?cent(?:er|re)))?)\s*:\s+\S/i.exec(part.text.trim())?.[1] : undefined
      if (inner) role = inner
      const first = marks.filter((m) => m.at <= part.at).at(-1)!, last = marks.filter((m) => m.at < part.at + part.text.length).at(-1)!
      out.push({ sentence: { text: part.text.trim(), line: first.line, to: last.line.n, label: inner ?? (role ? undefined : named), base: (named && /:/.test(text.slice(named.length, named.length + 3)) && labelStance(named)) || 'is', said: [], objects: [], devices: [], partitions: [] } })
    }
    i = j
  }
  return out
}
export const isGeneral = (heading: string) => GENERAL.test(heading)

export function say(s: Sentence, as: string, ...objects: (DObject | undefined)[]) { if (!s.said.includes(as)) s.said.push(as); for (const o of objects) if (o && !s.objects.includes(o)) s.objects.push(o) }
