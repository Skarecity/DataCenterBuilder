import type { Draft } from '../draft'
import type { Hit } from '../matcher'
import { osLevel } from '../formats/format'
import type { DDevice, DPartition, DWorkload } from '../types'
import { appsIn } from './apps'
import { partSizes } from './figures'
import { say, type Sentence } from './sentences'
import { stanceOf, type Stance } from './stance'

/**
 * People introduce a partition once and go on talking about it: "PRODI has 14TB", "the JDE web and logic servers take
 * 2TB each", "DEVI is on 7.5 now". This finds what such words point at, and adds what they say to it.
 */

/** Words that point at partitions, by name or by description. `another` asks for one more like them. */
export interface Owner { start: number; end: number; parts: DPartition[]; another?: boolean; many?: boolean }

const SIZE = String.raw`(?:about |around |roughly |some |only |another |~)*\d[\d,]*(?:\.\d+)?\s*(?:TB|GB|T|G|gigs?|cores?)\b(?:\s+of (?:data|disk|storage|memory))?`
const TIER = String.raw`(?:web|html|logic|app(?:lication)?|batch|enterprise|database|db)`
const THING = String.raw`(?:servers?|tiers?|vms?|machines?|box(?:es)?|lpars?|partitions?|instances?|nodes?)`
const USE = String.raw`(production|prod|dev(?:elopment)?|test|qa|uat|training|sandbox)`
const purposeFor = (w: string): DPartition['purpose'] => (/^prod/i.test(w) ? 'production' : /^(?:dev|sand)/i.test(w) ? 'development' : 'test')

/** The newer of two figures is the one the text calls new, or calls a correction. */
export const CHANGED = /\b(?:now|currently|these days|nowadays|as of|correction|actually|up to|since (?:then|grown|gone)|doubled|(?:should|ought to) (?:be|read|say)|(?:bump|rais|increas|upgrad|updat|expand|extend|patch|reduc|drop|mov|chang)ed\b|grown|grew|went\s+(?:up\s+)?to|(?:taken|took|brought|gone|cut) (?:it |them |up |down )?to)\b/i

/** "grew to 60TB" gives the new size even without the word usable. */
export const GREW = /\b(?:grew|grown|expanded|extended|upgraded|increased|raised|taken|up)\s+(?:\w+\s+){0,2}to\s+(?:about |around |~)?\d/i

const fitsTier = (d: Draft, p: DPartition, word: string, w?: DWorkload) => {
  const name = p.name.toLowerCase(), tier = /web|html/i.test(word) ? 'web' : /^(?:db|data)/i.test(word) ? 'db' : 'app'
  if (w ? !w.members.some((m) => m.partition === p) : false) return false
  if (/^(?:logic|batch|enterprise)$/i.test(word) && d.partitions.some((x) => x.name.toLowerCase().includes(word.toLowerCase()))) return name.includes(word.toLowerCase())
  return (w ? [w] : d.workloads).some((x) => x.members.some((m) => m.partition === p && m.tier === tier))
}

/** "PRODI is the big one. It has 14TB." */
export const pronoun = (text: string, spoke: DPartition[] | undefined): Owner[] => { const m = spoke?.length === 1 ? /^\W*(?:it|this one|that one)\b/i.exec(text) : null; return m ? [{ start: 0, end: m[0].length, parts: spoke! }] : [] }

/** "It has about 900GB of data", said of a server that runs one system. */
export function soleSystem(d: Draft, x: DDevice | undefined, text: string): DPartition[] | undefined {
  if (!x || !/\bholds?\b[^.;]{0,16}\d|\d\s*[TG]B?\s+(?:of\s+)?(?:data|used)\b/i.test(text)) return undefined
  return d.partitions.filter((p) => p.device === x && p.kind !== 'vios')
}

/** Descriptions of partitions already on the list. When one could mean several, it means none: the figure is reported as unread instead. */
export function pointedAt(d: Draft, text: string, hits: Hit[], taken: { start: number; end: number }[]): Owner[] {
  const out: Owner[] = [], free = (a: number, b: number) => ![...out, ...taken].some((x) => a < x.end && b > x.start)
  const live = d.partitions.filter((p) => p.kind !== 'vios'), apps = appsIn(d, text, hits).filter((a) => a.kind === 'app')
  const family = /\b(?:ibm i|the i|i side|iseries|as\/?400)\b/i.test(text) ? /IBM i/ : /\baix\b/i.test(text) ? /AIX/ : undefined
  const main = (ps: DPartition[]) => { const p = ps.filter((x) => !/^(?:development|test|dr|ha)$/.test(x.purpose ?? '')); return p.length ? p : ps }
  const add = (start: number, end: number, parts: DPartition[], many: boolean, another = false) => { if (parts.length && (many || parts.length === 1 || another) && free(start, end)) out.push({ start, end, parts, many, another }) }

  // "the JDE web and logic servers", "web server"
  for (const m of text.matchAll(new RegExp(String.raw`\b(${TIER}(?:\s*(?:,|and|&|\/|\+)\s*(?:the\s+)?${TIER})*)(?:\s+(?:${THING}|sides?)\b|(?=\s*(?:[:=]|(?:is|are|has|have|takes?|holds?|uses?)\b)))`, 'gi'))) {
    const words = m[1]!.match(new RegExp(TIER, 'gi'))!, end = m.index + m[0].length, app = apps.find((a) => a.start < m.index + m[0].length && m.index - a.end < 6), w = app && d.workloads.find((x) => x.name === app.name)
    if ((app && !w) || (!w && !new RegExp(String.raw`(?:${THING}|sides?)$`, 'i').test(m[0]))) continue
    const start = app ? Math.min(app.start, m.index) : m.index, plain = words.length === 1 && !/(?<!s)s$/i.test(m[0]), found = words.map((x) => main(live.filter((p) => fitsTier(d, p, x, w))))
    const sets = found.flat().map((p) => d.workloads.filter((x) => x.members.some((y) => y.partition === p)))
    if (found.some((f) => !f.length || (plain && f.length > 1)) || (!w && !d.workloads.some((x) => sets.every((y) => y.includes(x))))) continue
    add(start, end, [...new Set(found.flat())], words.length > 1 || !plain, words.length === 1 && /\b(?:another|(?:a|one) (?:second|third|further|additional|extra|new)|one more|an (?:additional|extra))\s+(?:\w+\s+)?$/i.test(text.slice(0, start)))
  }
  // "the JDE database", "JDE has about 14TB"
  for (const a of apps) {
    const w = d.workloads.find((x) => x.name === a.name), db = /^\s*(?:database|db|data)\b/i.exec(text.slice(a.end)), then = /^\s*(?:is|holds|has|takes|uses|needs)\b/i.test(text.slice(a.end)) && /\d\s*TB?\b|\bdata\b/i.test(text.slice(a.end))
    if (!w || (!db && !then)) continue
    const all = main(w.members.map((m) => m.partition)), dbs = all.filter((p) => w.members.some((m) => m.partition === p && m.tier === 'db'))
    add(a.start, a.end + (db?.[0].length ?? 0), dbs.length ? dbs : all, false)
  }
  // "the production LPAR", and "14TB for production and 5TB for dev"
  const kinds = (word: string, noun = '') => live.filter((p) => p.purpose === purposeFor(word) && (!/^lpar/i.test(noun) || p.kind === 'lpar') && (!/^vm/i.test(noun) || p.kind === 'vm') && (!family || family.test(d.catalog.nameOf(p.osId))))
  for (const m of text.matchAll(new RegExp(String.raw`\b${USE}\s+(?:(?:IBM i|AIX|i|Linux|Windows)\s+)?(lpars?|partitions?|vms?|instances?|environments?|systems?)\b`, 'gi'))) add(m.index, m.index + m[0].length, kinds(m[1]!, m[2]!), /s$/i.test(m[2]!))
  for (const m of text.matchAll(new RegExp(String.raw`${SIZE}\s+(?:is |are )?(?:for|on|in|is)\s+(?:the\s+)?${USE}\b`, 'gi'))) { const at = m.index + m[0].length - m[1]!.length; add(at, at + m[1]!.length, kinds(m[1]!), false) }
  // "14 TB production, 5 TB development"
  for (const m of text.matchAll(new RegExp(String.raw`${SIZE}\s+${USE}(?=\s*(?:[,;.)]|$|and\b))`, 'gi'))) { const at = m.index + m[0].length - m[1]!.length; add(at, at + m[1]!.length, kinds(m[1]!), false) }
  // "the Windows VMs"
  for (const m of text.matchAll(/\b(Windows|AIX|IBM i|Linux)\s+(?:server\s+)?(?:vms|lpars|partitions)\b/gi)) add(m.index, m.index + m[0].length, live.filter((p) => new RegExp(/linux/i.test(m[1]!) ? 'linux|suse|red hat|ubuntu' : m[1]!, 'i').test(d.catalog.nameOf(p.osId))), true)
  return out.sort((a, b) => a.start - b.start)
}

const LEAD = new RegExp(String.raw`(?:^|[\s,;(:])(${SIZE}\s*(?:(?:is|are|goes|belongs|sits)\s+)?(?:for|on|in|to|is|are)?\s+(?:the\s+)?(?:\w+\s+){0,1}?)$`, 'i')
/** The words that belong to each owner: what follows its name, and a figure put in front of it, as in "14TB on PRODI, 5TB on DEVI". */
function wordsOf(text: string, owners: Owner[]): string[] {
  const lead = owners.map((o, i) => { const from = owners[i - 1]?.end ?? 0, m = LEAD.exec(text.slice(from, o.start)); return m && !(i > 0 && /\b(?:is|are|has|have|holds?|with)\s*$/i.test(text.slice(from, o.start - m[1]!.length))) && (/\b(?:for|on|in|to|is|are)\s+(?:the\s+)?(?:\w+\s+)?$/i.test(m[1]!) || !/\d/.test(/^[^,;]*/.exec(text.slice(o.end, owners[i + 1]?.start))![0])) ? m[1]!.length : 0 })
  return owners.map((o, i) => {
    const next = owners[i + 1], own = text.slice(o.end, next ? next.start - lead[i + 1]! : text.length), front = lead[i] ? text.slice(o.start - lead[i]!, o.start) : ''
    if (front && !/^\s*(?:has|holds|with|at|:|=)/i.test(own)) return front
    // brackets describe the name before them; what follows does too when it goes on with a verb
    const bracket = /^\s*\([^)]*\)/.exec(own)?.[0]
    return bracket && !/^\s*(?:has|holds|is|takes|uses|needs|now|:|=|~?\d[\d.]*\s*(?:TB|GB|T|G|cores?)\b)/i.test(own.slice(bracket.length)) ? bracket : own
  })
}

/** "PRODI 14TB, DEVI 5": the second figure is in the unit of the first. */
function sameUnit(words: string[]): string[] {
  let unit = ''
  return words.map((w) => {
    const units = [...w.matchAll(/\d\s*(TB|GB|cores?)\b/gi)].map((m) => m[1]!), alone = /^\s*(?:'s\s+)?(?:has |is |at |on |to |just |only |about |now |~|=|:|-)*\s*\d+(?:\.\d+)?\s*[.,;)]?\s*$/i.test(w)
    if (alone && unit) return w.replace(/(\d+(?:\.\d+)?)/, `$1 ${unit}`)
    unit = units.length === 1 ? units[0]! : ''
    return w
  })
}

const RATE = String.raw`\s*(?:(?:a|per|every|each)\s+(?:night|day|week|month|quarter|year|hour|run)\b|\/\s*(?:day|night|week|month|year)|nightly|daily|weekly|monthly|yearly|free\b|spare\b|to spare\b)`
/** The same text with every figure blanked that is not about how things are now: the old value, a plan, a daily amount. */
export function presentFigures(text: string, base: Stance = 'is'): string {
  const blank = (x: string) => ' '.repeat(x.length)
  let t = text.replace(/\bfrom\s+(?:about\s+)?(?:\d[\d,.]*\s*(?:TB|GB|T|G|cores?)?|V\d+R\d+)(?=\s+(?:up\s+|down\s+)?to\b)/gi, blank).replace(new RegExp(String.raw`\d[\d,]*(?:\.\d+)?\s*(?:TB|GB|T|G)${RATE}`, 'gi'), blank)
  t = t.replace(/(\d[\d,.]*)(\s*(?:TB\s*)?(?:out )?of (?:the |that )?\d[\d,.]*\s*)(TB|T)\b(\s*(?:used|total|allocated))?/gi, (x, n: string, _m: string, u: string) => `${n}${u}`.padEnd(x.length)) // "14 of the 33 TB used"
  return t.replace(/\d[\d,]*(?:\.\d+)?/g, (x, at: number) => (stanceOf(t, at, at + x.length, base) === 'is' ? x : blank(x)))
}

/** An operating system level given without the name: "now on 7.4 TR8", "went to TR11". */
function levelIn(words: string, p: DPartition): string | undefined {
  const had = p.osVersion ?? '', m = /\b(?:on|to|at|running|runs|level|release|version|v)\s+(?:the\s+)?(?:IBM i\s+|AIX\s+|OS\s+|RHEL\s+|SLES\s+)?(V\dR\d(?:M\d)?|\d{1,2}\.\d{1,2}(?!\s*(?:TB|GB|T\b|G\b))(?:\s*(?:TR|TL|SP)\s?\d+)*|(?:TR|TL)\s?\d+)\b/i.exec(words)?.[1]
  if (!m || !had) return undefined
  if (/^T/i.test(m)) return `${had.replace(/\s*(?:TR|TL)\s?\d+.*$/i, '')} ${m.toUpperCase().replace(/\s/, '')}`
  const next = osLevel(m) ?? m
  return Math.abs(parseFloat(next) - parseFloat(had)) < 3 ? next : undefined // "JDE went to 9.2" is not the operating system
}

const FIELDS = { cores: 'cores', virtualProcessors: 'virtual processors', memoryGB: 'GB of memory', diskTB: 'TB of data' } as const
type Field = keyof typeof FIELDS
const close = (a: number, b: number) => Math.abs(a - b) <= 0.02 * Math.max(a, b)

/** Fills an empty field, replaces a value the text says has changed, and asks when two values simply differ. Returns what to report. */
export function revise<T extends DPartition | DDevice['config']>(d: Draft, on: T, name: string, key: keyof T & string, value: number | undefined, unit: string, changed: boolean, rough = false): string | undefined {
  if (value === undefined) return undefined
  const of = (n: number) => `${n} ${n === 1 ? unit.replace(/s$/, '') : unit}`, box = on as unknown as Record<string, number | undefined>, had = box[key]
  if (had === undefined || close(had, value) || (rough && Math.abs(had - value) <= 0.12 * Math.max(had, value))) { box[key] = had ?? value; return of(value) }
  if (changed) { box[key] = value; return `${of(value)}, ${had} before` }
  d.ask(3, `Two sources disagree about ${name}: one says ${of(had)}, another says ${of(value)}. Which is right?`)
  return `${of(value)} here, ${had} earlier`
}

/** The same for a machine's size. False when a size without a label turned out not to be the size of the machine. */
export function reviseMachine(d: Draft, x: DDevice, c: DDevice['config'], percent: number | undefined, bare: boolean, changed: boolean, grew = false): boolean {
  const had = x.config, use = { ...c }
  if (c.coresInstalled !== undefined && c.coresActive === undefined && had.coresActive === c.coresInstalled) delete use.coresInstalled // "6 cores" of a machine with 6 active of 8
  let kept = true
  for (const [k, unit] of [['coresInstalled', 'cores'], ['coresActive', 'active cores'], ['memoryGB', 'GB of memory'], ['usableTB', 'TB usable']] as const) {
    if (use[k] === undefined || had[k] === undefined || close(had[k]!, use[k]!)) continue
    if (k === 'usableTB' && bare && !(changed && grew)) { kept = false; continue }
    revise(d, had, x.name, k, use[k], unit, changed)
    if (changed && k === 'usableTB' && x.usedPercent !== undefined && c.usedTB === undefined) had.usedTB = +((had.usableTB! * x.usedPercent) / 100).toFixed(2)
  }
  if (percent !== undefined && x.usedPercent !== undefined && Math.abs(percent - x.usedPercent) > 2) {
    if (changed) { x.usedPercent = percent; if (had.usableTB) had.usedTB = +((had.usableTB * percent) / 100).toFixed(2) } else d.ask(3, `Two sources disagree about ${x.name}: one says ${x.usedPercent}% full, another says ${percent}% full. Which is right?`)
  }
  return kept
}

/** One partition can hold one figure; two partitions sharing one figure hold nothing certain, unless the text says each. */
function shares(d: Draft, words: string, o: Owner): Partial<Record<Field, number>>[] {
  const hana = (p: DPartition) => /hana/i.test(p.name) || d.software.some((x) => x.on.kind === 'partition' && x.on.at === p && /hana/i.test(x.productId ?? ''))
  if (o.parts.length === 1 || /\b(?:each|apiece|both (?:have|hold|take|use|are|at|on)|per (?:server|vm|lpar|box|partition))\b/i.test(words)) return o.parts.map((p) => partSizes(words, hana(p)))
  const listed = [...words.matchAll(/\d[\d,]*(?:\.\d+)?\s*(?:TB|GB|T|G|cores?|v?CPUs?)\b/gi)].map((m) => partSizes(m[0]))
  return listed.length === o.parts.length && new Set(listed.map((x) => Object.keys(x).join())).size === 1 ? listed : o.parts.map(() => ({}))
}

/** Adds what the sentence says to each partition it points at. Figures it cannot place stay unread. */
export function tell(d: Draft, s: Sentence, owners: Owner[]): void {
  // "DEVI is a copy of PRODI, 14TB as well" says nothing new about PRODI
  owners = owners.filter((o, i) => !(i > 0 && /\b(?:copy|clone|twin|replica|image|backup)\s+of\s+$|\b(?:like|than|same as|what|as much as|as many as|(?:half|twice|double)(?: of)?)\s+$/i.test(s.text.slice(owners[i - 1]!.end, o.start))))
  if (!owners.length) return
  const text = presentFigures(s.text, s.base), words = sameUnit(wordsOf(text, owners)), box = d.matcher.scan(s.text).filter((h) => h.product && /^(?:server|mainframe)$/.test(h.product.category))
  owners.forEach((o, i) => {
    // "PRODI on the S914 (8 cores, 256GB)" gives the size of the server
    const machine = box.find((h) => h.start >= o.end && h.start < (owners[i + 1]?.start ?? Infinity)), own = machine ? words[i]!.slice(0, Math.max(0, machine.start - o.end)) : words[i]!
    const facts = shares(d, own, o), changed = CHANGED.test(own) || CHANGED.test(s.text.slice(owners[i - 1]?.end ?? 0, o.start))
    o.parts.forEach((p, k) => {
      const got = (Object.keys(FIELDS) as Field[]).map((f) => revise(d, p, p.name, f, facts[k]![f], FIELDS[f], changed, /\b(?:about|around|roughly|approx\w*|some|circa|nearly|almost|ish)\b|~/i.test(own)))
      const level = o.parts.length === 1 || /\b(?:both|all|each)\b/i.test(s.text) ? levelIn(words[i]!, p) : undefined
      if (level && level !== p.osVersion && !level.startsWith(`${p.osVersion} `) && changed) { got.push(`level ${level}, ${p.osVersion} before`); p.osVersion = level } else if (level) { d.settle(p, 'osVersion', level, 'level'); got.push(`level ${level}`) }
      const bits = got.filter(Boolean)
      if (bits.length) say(s, `${p.name}: ${bits.join(', ')}`, p)
    })
  })
}

/** One more of something already drawn, put beside it until the text says where it runs. */
export function another(d: Draft, s: Sentence, o: Owner): Owner {
  const like = o.parts[0]!, base = like.name.replace(/\s\d+$/, ''), n = d.partitions.filter((p) => p.name.replace(/\s\d+$/, '') === base).length + 1
  const p = d.partition({ said: `${base} ${n}`, device: like.device, kind: like.kind, origin: s.text, line: s.line.n })
  p.purpose = like.purpose; p.osId = like.osId; p.osVersion = like.osVersion
  d.assume(p, 'name', p.name, 'the notes mention another one without naming it')
  d.assume(p, 'deviceId', `runs on ${like.device?.name ?? 'the same machine'}`, `the text does not say where it runs, so it is drawn beside ${like.name}`)
  if (p.osId) d.assume(p, 'osId', d.catalog.nameOf(p.osId), `the same as ${like.name}`)
  for (const w of d.workloads) { const m = w.members.find((x) => x.partition === like); if (m) d.join(w, p, m.tier) }
  say(s, `One more like ${like.name}, on ${like.device?.name ?? 'the same machine'}`, p)
  return { ...o, parts: [p], another: false }
}
