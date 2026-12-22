import { COUNT_WORD, num, toCount, toGB, toTB } from '../text'
import type { DeviceConfig } from '../types'

/** Sizes and settings in plain sentences: "8 cores active of 16, 1TB", "60TB usable, 85% full". */

const N = String.raw`(\d[\d,]*(?:\.\d+)?)`, ON = '(?:active|activated|licen[cs]ed|enabled|turned on|switched on|in use)'

export function coresIn(text: string): { installed?: number; active?: number } {
  // "Oracle 19c" is a release, not 19 cores
  const t = (/\b(?:oracle|database|db|rdbms|asm)\b/i.test(text) ? text.replace(/\b(?:10|11|12|18|19|21|23)[cg](?:ai)?\b/gi, ' ') : text).replace(/\b(?:dedicated|physical|power\d*|entitled|shared|processor|cpu)\s+(?=cores?\b)/gi, '')
  let m = new RegExp(String.raw`\b${N}\s*(?:of|out of|\/)\s*(?:the\s+)?${N}\s*(?:installed\s+)?(?:cores?|c)\b`, 'i').exec(t)
  if (m) return { active: num(m[1]), installed: num(m[2]) }
  m = new RegExp(String.raw`\b${N}\s*(?:${ON}\s+)?cores?\s*(?:are\s+)?(?:${ON})?\s*,?\s*(?:of|out of)\s*(?:the\s+)?${N}(?!\s*(?:TB|GB|%))`, 'i').exec(t)
  if (m) return { active: num(m[1]), installed: num(m[2]) }
  m = new RegExp(String.raw`\b${N}[\s-]*(?:cores?|c)\b\s*(?:each|installed|total|per (?:box|server|system))?(?:\s*each)?\s*[,(;/]?\s*(?:with |and |only |but )*${N}\s*(?:cores?\s*)?(?:are\s+|is\s+)?${ON}`, 'i').exec(t)
  if (m) return { installed: num(m[1]), active: num(m[2]) }
  m = new RegExp(String.raw`\b${N}\s*(?:cores?\s*(?:are\s+)?${ON}|${ON}\s*cores?)`, 'i').exec(t)
  if (m) return { active: num(m[1]) }
  m = /\b(\d)\s*x\s*(\d+)[\s-]*cores?\b/i.exec(t)
  if (m) return { installed: +m[1]! * +m[2]! }
  m = new RegExp(String.raw`\b${N}[\s-]*(?:cores?\b|c\b(?![:/\\])|-?way\b)`, 'i').exec(t) ?? new RegExp(String.raw`\bcores?\s*[:=]\s*${N}`, 'i').exec(t)
  if (m) return { installed: num(m[1]) }
  const w = new RegExp(String.raw`\b(${COUNT_WORD})\s+cores?\b(\s*${ON})?`, 'i').exec(t)
  return w ? (w[2] ? { active: toCount(w[1]!) } : { installed: toCount(w[1]!) }) : {}
}

/** Memory, and any disk mentioned after it: "6 cores 256GB, roughly 8TB". */
export function memoryIn(text: string): { memoryGB?: number; diskTB?: number } {
  const said = new RegExp(String.raw`\b${N}\s*([TG])B?\s*(?:of\s+)?(?:memory|mem|ram)\b`, 'i').exec(text) ?? new RegExp(String.raw`\b(?:memory|mem|ram)\s*(?:is|of|:|=)?\s*${N}\s*([TG])B?\b`, 'i').exec(text)
  const sizes = [...text.matchAll(new RegExp(String.raw`\b${N}\s*(T|G)i?B\b(?!\s*(?:/s|ps|per|FC\b|fib(?:er|re)|eth|ports?\b|nics?\b|links?\b|iscsi|san\b|lan\b|network|adapters?|hbas?\b|switch|uplinks?))(?:\s*(?:of\s+)?(disk|storage|usable|used|on|internal|data|nvme|ssd|flash))?`, 'gi'))]
  const disk = sizes.find((m) => m[3] && m.index !== said?.index)
  if (said) { const other = disk ?? sizes.find((m) => m.index !== said.index && /t/i.test(m[2]!)); return { memoryGB: toGB(said[1]! + said[2]), diskTB: other ? toTB(`${other[1]}${other[2]}b`) : undefined } }
  const gig = sizes.length ? undefined : /\bcores?\b[^.;]{0,24}?\b(\d{2,4})\s*gigs?\b/i.exec(text)?.[1] // "4 core, 128 gig"
  if (gig) return { memoryGB: +gig }
  const [first, second] = sizes.filter((m) => m !== disk)
  const d = disk ?? second
  return { memoryGB: first ? toGB(first[1]! + first[2]) : undefined, diskTB: d ? toTB(`${d[1]}${d[2]}b`) : undefined }
}

/**
 * The same for a partition, where people quote data as often as memory. The larger unit is the data: "PRODI: 14TB, 160GB".
 * A size in TB by itself is data, unless it follows a number of cores it could go with, or the partition runs HANA, whose size is its memory.
 */
export function partSizes(words: string, hana = false): { cores?: number; virtualProcessors?: number; memoryGB?: number; diskTB?: number } {
  const t = words.replace(/\b(\d[\d,]*(?:\.\d+)?)\s?(?:t|tbs|terabytes?|teras?)\b/gi, '$1TB').replace(/\b(\d[\d,]*(?:\.\d+)?)\s?(?:g|gbs|gigs?|gigabytes?)\b/gi, '$1GB'), v = new RegExp(String.raw`\b${N}\s*(?:x\s*)?(?:v(?:irtual\s*)?-?(?:CPUs?|procs?|processors?|cores?))\b`, 'i').exec(t)
  const c = coresIn(v ? t.replace(v[0], ' ') : t), cores = c.active ?? c.installed, named = /\b(?:memory|mem|ram)\b/i.test(t), m = memoryIn(t), units = [...t.matchAll(/\d\s*([TG])i?B\b/gi)].map((x) => x[1]!.toUpperCase())
  const out = { cores, virtualProcessors: v ? num(v[1]) : undefined, ...m }
  if (named || !units.length) return out
  if (units.length > 1 && !hana && cores === undefined && units.every((u) => u === 'T')) return { ...out, memoryGB: undefined, diskTB: undefined } // "the database is 11TB, the rest 3TB": which of them is the whole?
  if (units.length === 1) {
    const tb = m.diskTB ?? (m.memoryGB ?? 0) / 1024, holds = /\b(?:holds?|holding|stores?|storing|(?:data|disks?|storage|database|db)\s*(?:is|of|:|=)?)\s*(?:only |about |around |roughly |some |~)*\d|\dT?G?B\s*(?:of\s+)?(?:data|disks?|storage|used|usable|full|database)\b/i.test(t)
    if (m.memoryGB !== undefined && (holds || (units[0] === 'T' && !hana && (cores === undefined ? !v : m.memoryGB / cores > 256)))) { out.memoryGB = undefined; out.diskTB = +(units[0] === 'T' ? tb : m.memoryGB / 1000).toFixed(3) }
  } else if (units[0] === 'T' && units[1] === 'G' && m.memoryGB !== undefined && m.diskTB !== undefined && m.memoryGB / 1024 > m.diskTB) { out.memoryGB = Math.round(m.diskTB * 1000); out.diskTB = +(m.memoryGB / 1024).toFixed(3) }
  return out
}

export interface Capacity { usableTB?: number; usedTB?: number; effectiveTB?: number; percent?: number; bare?: boolean; raw?: number }
export function capacityIn(text: string): Capacity {
  const out: Capacity = {}, tb = (m: RegExpExecArray | null) => (m ? toTB(`${m[1]}${m[2]}b`) : undefined)
  const size = String.raw`\b${N}\s*([TP])i?B?\b`
  const both = new RegExp(String.raw`\b${N}\s*(?:TB\s*)?(?:of|out of|\/)\s*(?:the\s+)?${N}\s*([TP])i?B?\b\s*(?:usable\s*)?(?:is |are )?(used|full|allocated|in use|consumed)?`, 'i').exec(text)
  if (both) { out.usedTB = toTB(`${both[1]}${both[3]}b`); out.usableTB = toTB(`${both[2]}${both[3]}b`) }
  // "45TB used of 70"
  const spent = both ? null : new RegExp(String.raw`\b${N}\s*([TP])i?B?\s*(?:used|full|allocated|consumed|written)\s*(?:of|out of|\/)\s*(?:the\s+|about\s+|~)?${N}\s*(?:([TP])i?B?)?\b(?!\s*%)`, 'i').exec(text)
  if (spent) { out.usedTB = toTB(`${spent[1]}${spent[2]}b`); out.usableTB = toTB(`${spent[3]}${spent[4] ?? spent[2]}b`) }
  out.usableTB ??= tb(new RegExp(String.raw`${size}\s*(?:of\s+)?(?:usable|useable|net\b)`, 'i').exec(text)) ?? tb(new RegExp(String.raw`(?:usable|useable)(?: capacity)?\s*(?:is|of|:|=)?\s*${size}`, 'i').exec(text))
  out.usedTB ??= tb(new RegExp(String.raw`${size}\s*(?:is |are |of data |of it )?(?:used|allocated|written|consumed|in use|occupied)\b`, 'i').exec(text))
  out.effectiveTB = tb(new RegExp(String.raw`${size}\s*effective`, 'i').exec(text))
  out.raw = tb(new RegExp(String.raw`${size}\s*raw`, 'i').exec(text))
  const p = /(\d{1,3}(?:\.\d+)?)\s*(?:%|percent|pct)\s*(?:full|used|utili[sz]ed|allocated|consumed|capacity)/i.exec(text) ?? /\b(?:full|used|utili[sz]ation)\s*(?:to|at|is|:)?\s*(?:about |around |~)?(\d{1,3})\s*(?:%|percent)/i.exec(text), free = /(\d{1,3})\s*(?:%|percent)\s*free/i.exec(text)
  // "the V5030 is at 88% now"
  const at = p || free ? null : /\b(?:is|at|to|hit|hits|reached|over)\s+(?:now |about |around |~)*(\d{1,3})\s*(?:%|percent\b)(?!\s*(?:\w+\s+)?(?:cpu|busy|compress|reduc|hit|cache|load|of|growth|a|per|discount|off)\b)/i.exec(text)
  if (p) out.percent = +p[1]!; else if (free) out.percent = 100 - +free[1]!; else if (at && !/\b(?:cpu|processors?|busy|compress\w*|latency|availability|uptime)\b/i.test(text)) out.percent = +at[1]!
  if (out.usableTB === undefined && out.effectiveTB === undefined && out.raw === undefined) { const any = tb(new RegExp(String.raw`${size}(?!\s*(?:/s|used|allocated|written|memory|mem|ram))`, 'i').exec(text)); if (any && any !== out.usedTB) { out.usableTB = any; out.bare = true } }
  return out
}

const COUNTED = String.raw`(\d{1,3}|${COUNT_WORD})`
/** Everything a phrase says about a machine of this kind. */
export function configIn(text: string, category?: string): DeviceConfig & { percent?: number; bare?: boolean } {
  const c: DeviceConfig & { percent?: number; bare?: boolean } = {}
  if (/^(?:server|mainframe|cloud-compute)$/.test(category ?? '')) {
    const cores = coresIn(text)
    c.coresInstalled = cores.installed; c.coresActive = cores.active; c.memoryGB = memoryIn(text).memoryGB
    const inside = new RegExp(String.raw`\b${N}\s*([TG])i?B?\s*(?:of\s+)?(?:usable\s+)?(?:internal|local|direct[- ]attached)\s+(?:disks?|storage|drives?|ssds?|nvme|flash)\b`, 'i').exec(text) ?? new RegExp(String.raw`\b(?:internal|local)\s+(?:disks?|storage|drives?|ssds?|nvme|flash)\s*(?:is|are|of|:|=|,|-)?\s*(?:about |around |roughly |only |~)*${N}\s*([TG])i?B?\b(?!\s*(?:of\s+)?(?:data|memory|ram|used))`, 'i').exec(text)
    if (inside) c.usableTB = toTB(`${inside[1]}${inside[2]}b`)
    const frames = new RegExp(String.raw`\b${COUNTED}[\s-]+frames?\b`, 'i').exec(text)
    if (category === 'mainframe' && frames) c.frames = toCount(frames[1]!)
    const engines = category === 'mainframe' ? new RegExp(String.raw`\b${COUNTED}\s*(?:x\s*)?(?:active\s+)?(?:general[- ]purpose\s+|general\s+)?(?:CPs?|GPs?|engines?|IFLs?|processors?)\b`, 'i').exec(text) : null
    if (engines && c.coresInstalled === undefined && c.coresActive === undefined) c.coresActive = toCount(engines[1]!)
    c.firmware = /\bFW\s?\d{3,4}(?:\.\w+)?\b/i.exec(text)?.[0].replace(/\s/, '').toUpperCase()
  }
  if (category === 'storage-array' || category === 'storage-virtualizer' || category === 'virtual-tape' || category === 'backup-appliance' || category === 'file-object-storage') {
    const s = capacityIn(text)
    c.usableTB = s.usableTB; c.usedTB = s.usedTB; c.effectiveTB = s.effectiveTB; c.percent = s.percent; c.bare = s.bare
    if (s.usedTB === undefined && s.percent !== undefined && s.usableTB) c.usedTB = +((s.usableTB * s.percent) / 100).toFixed(2)
    if (s.raw) c.notes = `${s.raw} TB raw`
    const drives = new RegExp(String.raw`\b${COUNTED}\s*(?:x\s*)?(?:[\d.]+\s?TB\s+)?(?:flashcore modules?|fcms?|flash modules?|nvme drives?|ssds?|drives?)\b`, 'i').exec(text)
    if (drives) c.drives = toCount(drives[1]!)
    c.firmware = /\b[78]\.\d(?:\.\d+){0,2}\b(?!\s*(?:TB|GB|PB|%|ms|cores?|km|x))/i.exec(text)?.[0]
    if (/\b(?:not|isn't|un)\s*-?\s*encrypted|no encryption/i.test(text)) c.encrypted = false; else if (/\bencrypted|encryption (?:is )?on\b/i.test(text)) c.encrypted = true
  }
  if (category === 'tape-library') {
    const drives = new RegExp(String.raw`\b${COUNTED}\s*(?:x\s*)?(?:lto[\s-]?\d+|ts11\d\d|full[- ]height|half[- ]height|tape|fc|sas)?\s*(?:lto[\s-]?\d+|tape|fc|sas)?\s*drives?\b`, 'i').exec(text)
    if (drives) c.drivesInstalled = toCount(drives[1]!)
    const lto = /\bLTO[\s-]?(\d+)\b/i.exec(text)
    if (lto) c.notes = `LTO-${lto[1]}`
  }
  c.serial = /\b(?:serial(?: number| no\.?)?|s\/n|sn)\s*[:#]?\s*([A-Z0-9][A-Z0-9-]{4,})\b/i.exec(text)?.[1]?.toUpperCase()
  if (c.serial && !/\d/.test(c.serial)) c.serial = undefined
  c.machineType = /\b(\d{4}-[0-9A-Z]{3})\b/.exec(text)?.[1]
  if (/\b(?:single|one) power (?:feed|cord|supply|source)/i.test(text)) c.powerFeeds = 1
  for (const k of Object.keys(c) as (keyof typeof c)[]) if (c[k] === undefined) delete c[k]
  return c
}

/** "about 70 miles" in kilometres. */
export function distanceIn(text: string): number | undefined {
  const m = /(\d[\d,]*(?:\.\d+)?)\s*-?\s*(km|kms|kilomet(?:er|re)s?|k away|miles?|mi)\b/i.exec(text)
  return m ? +(num(m[1])! * (/^m/i.test(m[2]!) ? 1.609 : 1)).toFixed(m[2]!.startsWith('m') ? 0 : 1) : undefined
}
