import type { Draft } from '../draft'
import type { Hit } from '../matcher'
import { cap, plural, tally, toCount, COUNT_WORD } from '../text'
import { osLevel, purposeOf } from '../formats/format'
import type { DDevice, DPartition, DSite, Line } from '../types'
import { appsIn, briefName, jobAfter, fitted, placeApp, tierOf, tiersAfter, type AppMention } from './apps'
import { coresIn, memoryIn } from './figures'
import { another, CHANGED, tell, type Owner } from './later'
import { groupFor, namesIn, type Group } from './names'
import { backHome, everyServer, unitAt, unitsOf, type Unit } from './clauses'
import { listedJobs } from './lpar-lists'
import { siteAt, siteRefs } from './places'
import { say, type Sentence } from './sentences'
import { stanceOf, type Stance } from './stance'

/** What runs inside the machines: partitions, their operating systems, and the applications on them. */

interface OsMention { start: number; end: number; osId?: string; label: string; version?: string; stance: Stance; arch: 'power' | 'x86' | 'z' | undefined; count: number; counted: boolean; parts?: boolean; rough?: boolean }

const PURPOSE: [RegExp, NonNullable<DPartition['purpose']>][] = [
  [/\b(?:dev(?:elopment)?|sandbox)\b/i, 'development'], [/\b(?:test(?:ing)?|qa|uat|staging|training|quality)\b/i, 'test'], [/\bhigh availability\b|\bha (?:lpar|partition|copy|target|node)\b/i, 'ha'],
  [/\b(?:disaster recovery|dr (?:lpar|partition|copy|target|node))\b/i, 'dr'], [/\b(?:prod(?:uction)?|live)\b/i, 'production'],
]
const purposeIn = (text: string) => PURPOSE.find(([re]) => re.test(text))?.[1]
const PEOPLE = /^\s*(?:7\.\d )?(?:admin\w*|teams?|guys?|skills?|expertise|persons?|people|developers?|programmers?|consultants?|specialists?|leads?|side of the house|licen[cs]\w*|shop|knowledge|background|experience|support contract)\b/i
const AHEAD = new RegExp(String.raw`\b(\d{1,2}|${COUNT_WORD})\s*x?\s+(?:[a-z]+\s+)?(?:lpars?|partitions?|vms?|virtual machines?|guests?)\b[\s,:(-]*(?:(?:they|are|is|all|each|both|that|which|running|runs?|on|with|at|under|of)\s+)*$`, 'i')
const LPAR = /\b(?:lpars?|partitions?|vms?|virtual machines?|guests?|instances?)\b/i

/** The release said with a product. It never reaches past the next product: "the VMware side is protected by Zerto 10" says nothing about VMware's. */
export const versionAfter = (all: string, h: Hit, hits: Hit[] = []): string | undefined => {
  const text = all.slice(0, hits.find((x) => x.start >= h.end)?.start)
  // "VMware, version eight", "release seven dot five"
  const told = new RegExp(String.raw`^\s*,?\s*(?:version|release)\s+(\d{1,2}|${COUNT_WORD})(?:\s+(?:dot|point)\s+(\d|${COUNT_WORD}))?\b(?!\.?\d)`, 'i').exec(text.slice(h.end))
  if (told) return [told[1]!, told[2]].filter((x) => x !== undefined).map((x) => toCount(x) ?? x).join('.')
  const near = `${h.text}${/^\.\d/.test(text.slice(h.end)) ? '' : ' '}${text.slice(h.end, h.end + 34)}`.split(/[,;()]|\.\s| and | on | with | for | (?:runs?|running|hosts?|hosting|using) (?=[a-z])/i)[0]!
  const m = /(?:\bV\dR\d(?:M\d)?\b|\b\d{4}-\d\d(?:-\d\d(?:-\d{4})?)?|\b\d+(?:\.\d+)+\b)(?:\s*(?:TL|TR|SP|U)\s?\d+)*/i.exec(near)
  if (m) return osLevel(m[0]) + (/\bU\s?(\d)/.exec(m[0]) ? ` U${/\bU\s?(\d)/.exec(m[0])![1]}` : '')
  // "Rocky Linux 9 VMs": the library knows a release 9, so the number is not how many there are
  const inside = /(?<=[a-z\s])\d{1,2}$/i.exec(h.text)?.[0] ?? '', next = /^\s*(?:v|version |release )?(\d{1,2}(?:\s*SP\s?\d+)?)(?=\s+(?:LPARs?|partitions?|VMs?|virtual|guests?|servers?|instances?|machines?|hosts?|nodes?)\b)/i.exec(inside + text.slice(h.end))?.[1]
  if (next && h.product?.versions.some((v) => /^\D*(\d+)/.exec(v.version)?.[1] === /^\d+/.exec(next)![0])) return next.replace(/\s*SP\s?/i, ' SP')
  return /\b(20\d\d(?: ?R2|E\b)?)(?!\w)/.exec(near)?.[1] ?? /(?:^|[a-z\s])((?:1[0-6]|[6-9])\s*SP\s?\d+(?!\d)|(?:1[0-6]|[6-9])\b(?!\s*SP\s?\d)(?!\s*(?:x|cores?|c|TB|GB|LPARs?|partitions?|VMs?|servers?|users?|nodes?|years?|days?|hours?|%)))/i.exec(near.slice(2))?.[1]?.replace(/\s*SP\s?/i, ' SP')
}
/** "Oracle Linux 8 and Rocky Linux 9 VMs": the 8 belongs to the name before it. */
const versionOfAnother = (hits: Hit[], h: Hit, text: string, at: number) => /^\d/.test(text.slice(at)) && hits.some((x) => x !== h && x.start < at && /^\s*$/.test(text.slice(x.end, at)) && x.products.every((p) => !/server|mainframe|storage-array|tape|switch/.test(p.category)))
const archFor = (name: string): OsMention['arch'] => (/IBM i\b|\bAIX\b/.test(name) ? 'power' : /z\/|\bz(?:OS|VM|VSE)/.test(name) ? 'z' : /Windows/.test(name) ? 'x86' : undefined)

export interface Reading { groups: Group[]; apps: AppMention[]; os: OsMention[]; vios?: { count: number; stance: Stance; version?: string }; ownsFigures: boolean; pointed?: Owner[] }

/** First look: who is mentioned. Done before machines are read, so "8 cores" goes to the right one. */
export function survey(d: Draft, text: string, hits: Hit[], base: Stance, taken: { start: number; end: number }[]): Reading {
  const groups = namesIn(d, text, hits, taken), apps = appsIn(d, text, hits, base), os: OsMention[] = []
  let vios: Reading['vios']
  const isVios = (h: Hit) => /virtual i\/o server/i.test(h.product?.name ?? '')
  for (const h of hits) {
    const p = h.product
    if (!p || h.name || PEOPLE.test(text.slice(h.end))) continue
    const lead = new RegExp(String.raw`\b(\d{1,2}|${COUNT_WORD}|a pair of|pair of|an?)\s*x?\s+(?!cores?\b|TB\b|GB\b|%)(?:(?!running\b|cores?\b|with\b|on\b)[A-Za-z][\w-]*\s+){0,2}$`, 'i').exec(text.slice(0, h.start)), n = lead && !versionOfAnother(hits, h, text, lead.index) ? toCount(lead[1]!) : undefined, stance = stanceOf(text, h.start, h.end, base)
    // "AIX: 6 LPARs", "IBM i 7.4 (3 partitions)"
    const behind = lead || groups.length ? undefined : /^(?:\s*(?:v|version |release )?\d[\w.]*(?:\s*(?:TL|TR|SP|U)\s?\d+)*)?\s*[:=(,\u2013-]\s*(\d{1,2})\s*x?\s*(?:LPARs?|partitions?|VMs?|virtual machines?|guests?)\b(?!\s*:)/i.exec(text.slice(h.end))?.[1]
    // "4 LPARs, all IBM i 7.4", "3 partitions on AIX 7.2"
    const ahead = behind || groups.length || hits.some((x) => x !== h && x.product?.category === 'os' && x.product !== p) ? undefined : AHEAD.exec(text.slice(0, h.start))?.[1]
    if (isVios(h)) {
      const pair = /\b(?:dual|redundant|two|both|2\s*x?|pair of)\s+(?:[\w-]+\s+)?$/i.test(text.slice(0, h.start)) || /^\s*(?:pairs?|x ?2|s? \(2\))\b/i.test(text.slice(h.end)) || (h.plural && !n)
      const each = pair ? 2 : n ?? 1
      if (!vios || stance === 'is') vios = { count: Math.max(each, stance === 'is' ? vios?.stance === 'is' ? vios.count : 0 : 0), stance, version: versionAfter(text, h, hits) ?? vios?.version }
    } else if (p.category === 'os') os.push({ start: h.start, end: h.end, osId: p.id, label: p.name, version: versionAfter(text, h, hits), stance, arch: archFor(p.name), count: Math.min(n ?? (+(behind ?? 0) || (ahead ? toCount(ahead) : 0) || 1), 48), counted: (!!n && !/^an?$/i.test(lead![1]!)) || !!behind || !!ahead, parts: !!behind || !!ahead, rough: !!lead && !!n && /^[^,;.]{0,16}?\b(?:vms?|virtual|guests?)\b/i.test(text.slice(h.end)) && (/(?:\b(?:approx\.?|approximately|about|around|roughly|some|circa|maybe|probably|nearly|almost|over|more than|up to)|~)\s*$/i.test(text.slice(0, lead.index)) || /^\s*(?:-?ish|or so|\+|odd)/i.test(text.slice(lead.index + lead[1]!.length))) })
  }
  if (!vios && /\bVIOS\b|\bvirtual i\/o servers?\b/i.test(text) && !hits.some(isVios)) { const m = /\b(?:VIOS|virtual i\/o servers?)\b/i.exec(text)!, pair = /\b(?:dual|redundant|two|both|2\s*x?|pair of)\s+(?:[\w-]+\s+)?$/i.test(text.slice(0, m.index)); vios = { count: pair ? 2 : 1, stance: stanceOf(text, m.index, m.index + m[0].length, base) } }
  const firstOs = os[0]?.start ?? Infinity
  return { groups, apps, os, vios, ownsFigures: LPAR.test(text) || groups.length > 0 || (firstOs < Infinity && /\bon (?:the|that|this|it|same)\b/i.test(text.slice(firstOs)) && !/\bcores?\s+(?:active|activated|licen[cs]ed)\s+(?:out )?of\b|\b\d+\s*(?:out of|of|\/)\s*\d+\s*cores?\b|\bcores? installed\b/i.test(text)) }
}

type Was = { server?: DDevice; group?: DDevice[]; talked?: string; partitions: DPartition[] }
const holds = (d: Draft, arch: OsMention['arch']) => (x: DDevice | undefined): x is DDevice => !!x && (d.is(x, 'server', 'mainframe', 'cloud-compute')) && (!arch || !d.archOf(x) || d.archOf(x) === arch)
/** The server something runs on, preferring the one named in the same part of the sentence. */
function hostFor(d: Draft, s: Sentence, site: DSite | undefined, arch: OsMention['arch'], last: Was, at: number, end = at, unit?: Unit): DDevice | undefined {
  const fits = holds(d, arch), own = unit ? [...new Set((s.spans ?? []).filter((x) => x.start >= unit.start && x.end <= unit.end).flatMap((x) => x.devices))].filter(fits) : []
  if (own.length) return own[0]
  // "PWR2 runs ERPDR": the machine whose name is in the sentence
  const said = d.devices.filter((x) => x.named && x.name.length > 2 && fits(x)).map((x) => ({ x, at: s.text.search(new RegExp(`(?<![\\w-])${x.name.replace(/[^\w]/g, '.')}(?![\\w-])`, 'i')) })).filter((x) => x.at >= 0).sort((a, b) => Number(a.at > at) - Number(b.at > at) || b.at - a.at)[0]
  const here = s.devices.filter(fits)
  if (here.length && !(said && said.at < at)) return here.length === 1 ? here[0] : here.find((x) => x.name && s.text.indexOf(x.name) > end) ?? here[0]
  if (said) return said.x
  const inSite = (x: DDevice) => !site || !x.site || x.site === site
  if (fits(last.server) && inSite(last.server) && (!arch || d.archOf(last.server) === arch)) return last.server
  const all = d.devices.filter((x) => fits(x) && (!arch || d.archOf(x) === arch))
  return all.find((x) => (site ? x.site === site : x.site === d.home || !x.site)) ?? (site ? undefined : all[0])
}

function score(d: Draft, p: DPartition, w: { osId?: string; version?: string; purpose?: DPartition['purpose']; cores?: number; memoryGB?: number; apps: AppMention[] }): number {
  if (w.osId && p.osId && w.osId !== p.osId) return -9
  let n = w.osId && p.osId === w.osId ? 3 : 0
  if (w.version && p.osVersion) n += p.osVersion.startsWith(w.version) || w.version.startsWith(p.osVersion) ? 2 : -4
  if (w.purpose && p.purpose) n += w.purpose === p.purpose ? 2 : -4
  if (w.cores && p.cores) n += w.cores === p.cores ? 3 : -3
  if (w.memoryGB && p.memoryGB) n += w.memoryGB === p.memoryGB ? 3 : -3
  const name = p.name.toLowerCase()
  for (const a of w.apps) {
    if (a.product && [a.product.name, ...a.product.aliases].some((x) => { const k = x.toLowerCase().split(/[\s/]+/).filter((y) => y.length > 2 && !/^(?:sap|ibm|the|for)$/.test(y)); return k.some((y) => name.includes(y)) })) n += 3
    if (a.kind === 'database' && /db|ora|sql/.test(name)) n += 1
    if (a.tier === 'web' && /web|www/.test(name)) n += 2
    if (a.tier === 'app' && /app/.test(name)) n += 1
    if (d.workloads.some((x) => x.name === a.name && x.members.some((m) => m.partition === p))) n += 2
  }
  return !p.named && w.osId === p.osId ? n + 1 : n
}

export function readPartitions(d: Draft, s: Sentence, r: Reading, last: Was) {
  // "3 Ubuntu VMs run PostgreSQL. SQL Server is on a R640": the machine comes later
  const waits = r.os.filter((o) => o.stance === 'is')
  if (!r.groups.length && waits.length && waits.every((o) => !o.arch || o.arch === 'x86') && !/\bon power\b/i.test(s.text) && !d.devices.some((x) => d.is(x, 'server', 'mainframe', 'cloud-compute'))) { if (!d.waiting.includes(s)) { d.waiting.push(s); return } }
  const text = s.text, refs = siteRefs(d, text), site = siteAt(d, refs, text, 0, 0, s), origin = text, line = s.line
  const byGroup = new Map<Group, DPartition[]>()
  for (const g of r.groups) {
    const stance = stanceOf(text, g.start, g.end, s.base)
    if (stance !== 'is') { for (const n of g.names) if (!d.findPartition(n)) d.remarks.push({ topic: n, stance, text, line: line.n }); continue }
    const os = r.os.find((o) => groupFor(r.groups, text, o.start, o.end) === g), where = siteAt(d, refs, text, g.start, g.end, s)
    const parts = g.names.map((n) => {
      const had = d.findPartition(n)
      if (had) return had
      // an LPAR is on a Power server or a mainframe, whatever machine was named last
      const arch = os?.arch ?? (/\blpars?\b/i.test(text) && last.server && d.archOf(last.server) === 'x86' ? (d.devices.some((x) => d.archOf(x) === 'power') ? 'power' : 'z') : undefined), onPower = !os || arch || /\b(?:lpars?|power|aix|ibm i|[ip]series|vios)\b/i.test(text), host = hostFor(d, s, where, arch, last, g.start, g.end) ?? unknownHost(d, s, where, arch ?? (onPower ? 'power' : 'x86'))
      const unnamed = d.partitions.find((p) => !p.named && p.device === host && p.kind !== 'vios' && os && p.osId === os.osId && !p.settled && (!p.purpose || !purposeOf(n) || p.purpose === purposeOf(n)))
      if (unnamed) { d.callPartition(unnamed, n); unnamed.assumed = unnamed.assumed.filter((a) => a.field !== 'name'); return unnamed }
      // "One z16, z/OS 2.5." then "LPARs: PRDA, PRDB": the names belong to what was said about the machine
      const beside = os || /vio/i.test(n) ? [] : d.partitions.filter((p) => p.device === host && p.kind !== 'vios'), stand = beside.filter((p) => !p.named && !p.settled && !d.workloads.some((w) => w.members.some((m) => m.partition === p && m.tier !== 'all' && m.tier !== tierOf(n))))
      if (stand.length === 1 && beside.length === 1) { const p = stand[0]!; d.callPartition(p, n); p.assumed = p.assumed.filter((a) => a.field !== 'name'); p.purpose = undefined; return p }
      const p = d.partition({ name: n, device: host, kind: d.archOf(host) === 'x86' ? 'vm' : 'lpar', origin, line: line.n }), same = new Set(beside.map((x) => x.osId))
      if (beside.length && same.size === 1 && beside[0]!.osId) { p.osId = beside[0]!.osId; p.osVersion = beside[0]!.osVersion; d.assume(p, 'osId', `${d.catalog.nameOf(p.osId)}${p.osVersion ? ` ${p.osVersion}` : ''}`, `it is the only operating system named on ${host.name}`) }
      return p
    })
    byGroup.set(g, parts)
    const body = text.slice(...g.body), lead = text.slice(Math.max(0, g.start - 28), g.start)
    for (const p of parts) {
      if (os) { p.osId ??= os.osId; if (os.version && p.osId === os.osId && CHANGED.test(body)) p.osVersion = os.version; else d.settle(p, 'osVersion', os.version, 'level') }
      if (/\bdedicated\b/i.test(body)) p.mode ??= 'dedicated'; else if (/\buncapped\b/i.test(body)) p.mode ??= 'uncapped'; else if (/\bcapped\b/i.test(body)) p.mode ??= 'capped'
      p.purpose ??= purposeIn(body.split(/\b(?:runs?|for)\b.*\b(?:on)\b/)[0]!) ?? purposeOf(p.name) ?? purposeIn(lead)
      p.settled = true
      if (/\binternal (?:disk|storage|drives?|nvme|ssd)/i.test(body)) p.via = 'internal'
    }
    say(s, `${plural(parts.length, 'partition')}: ${parts.map((p) => p.name).join(', ')} on ${parts[0]!.device?.name ?? 'a server'}${os ? `, ${d.catalog.nameOf(os.osId)}${os.version ? ` ${os.version}` : ''}` : ''}${parts[0]!.purpose && parts[0]!.purpose !== 'production' ? `, ${parts[0]!.purpose}` : ''}`, ...parts)
  }

  const pointed = (r.pointed ?? []).map((o) => (o.another ? another(d, s, o) : o))
  tell(d, s, [...[...byGroup].map(([g, parts]) => ({ start: g.start, end: g.end, parts })), ...pointed].sort((a, b) => a.start - b.start))

  const loose = r.os.filter((o) => { const g = groupFor(r.groups, text, o.start, o.end); return !g || !byGroup.has(g) })
  const free: DPartition[] = [], servers = (s.spans ?? []).filter((x) => x.devices.some((y) => d.is(y, 'server', 'mainframe', 'cloud-compute')))
  const cut = r.groups.length ? [] : unitsOf(text, [...r.apps.filter((a) => a.stance === 'is').map((a) => ({ start: a.start, end: a.end, kind: 'app' as const })), ...loose.map((o) => ({ start: o.start, end: o.end, kind: 'os' as const, many: o.counted && o.count > 1 })), ...servers.map((x) => ({ start: x.start, end: x.end, kind: 'machine' as const }))])
  const units = cut.filter((u) => u.apps || u.systems).length > 1 ? cut : [], inUnit = new Map<Unit, DPartition[]>()
  loose.forEach((o, i) => {
    const unit = unitAt(units, o.start), keep = (ps: DPartition[]) => { free.push(...ps); if (unit) inUnit.set(unit, [...(inUnit.get(unit) ?? []), ...ps]) }
    // "Windows Server 2019." straight after the machines it runs on
    const bare = o.stance === 'is' && !s.devices.length && !r.groups.length && !refs.length ? last.partitions.filter((p) => !p.osId && p.line !== undefined && s.line.n - p.line < 2 && (!o.arch || !p.device || d.archOf(p.device) === o.arch)) : []
    if (bare.length) { for (const p of bare) { p.osId = o.osId; p.osVersion = o.version } say(s, `${o.label}${o.version ? ` ${o.version}` : ''} on ${bare.map((p) => p.name).join(', ')}`, ...bare); keep(bare); return }
    if (o.stance !== 'is') { d.remarks.push({ topic: `${o.label}${o.version ? ` ${o.version}` : ''}`, stance: o.stance, text, line: line.n }); say(s, `${o.stance === 'no' ? 'Said not to be in use' : o.stance === 'was' ? 'No longer in use' : 'Only being considered'}: ${o.label}${o.version ? ` ${o.version}` : ''}`); return }
    const where = siteAt(d, refs, text, o.start, o.end, s), power = /\bon power\b/i.test(text), arch = o.arch ?? (power ? 'power' : undefined)
    const upTo = loose[i + 1]?.start ?? text.length, own = r.ownsFigures ? text.slice(o.start, upTo) : '', cores = coresIn(own), mem = memoryIn(own.replace(/^.*?\d+(?:\.\d+)?\s*(?:TL|TR|SP)?\s?\d*/, ''))
    const nearApps = r.apps.filter((a) => a.stance === 'is' && (unit ? unitAt(units, a.start) === unit : a.start < upTo && (i === 0 || a.start > o.start))), want = { osId: o.osId, version: o.version, purpose: purposeIn(text.slice(Math.max(0, o.start - 24), Math.min(upTo, o.end + 40))), cores: cores.active ?? cores.installed, memoryGB: mem.memoryGB, apps: nearApps }
    const fits = holds(d, arch), levels = (x: DDevice) => d.partitions.some((p) => p.device === x && p.osId === o.osId && !!p.osVersion)
    const every = (o.counted && !/^\W*both\b/i.test(text)) || o.rough ? [] : everyServer(d, s, last.group, (x) => fits(x) && (!!arch || d.archOf(x) !== 'z'), refs.length ? where : undefined)
    if (every.length) { onEach(d, s, o, every, nearApps, keep); return }
    const home = refs.length ? [] : backHome(d, s, last.server, last.talked, (x) => fits(x) && d.archOf(x) !== undefined, levels)
    const host = home[0] ?? hostFor(d, s, where, arch, last, o.start, o.end, unit) ?? (arch === 'power' || arch === 'z' ? unknownHost(d, s, where, arch) : undefined)
    const lent = !!unit && !!host && !unit.machines && s.devices.includes(host) && units.some((u) => u !== unit && u.apps > 0 && u.machines > 0 && u.end <= unit.start)
    if (!host) {
      const known = best(d, d.partitions, want)
      if (known) { keep([known]); return }
      d.install({ productId: o.osId, version: o.version, on: where ? { kind: 'site', at: where } : { kind: 'environment' }, origin, line: line.n })
      d.ask(6, `What do the ${o.label.replace(/^(?:Microsoft|Red Hat) /, '')} servers run on: VMware, Power, or machines of their own?`)
      say(s, `${o.label}${o.version ? ` ${o.version}` : ''}, but not on which machine`)
      return
    }
    // "MIMIX for the IBM i" points at partitions already known; it does not add one
    const same = d.partitions.filter((p) => p.osId === o.osId && (!want.purpose || p.purpose === want.purpose) && (!where || p.device?.site === where || !refs.length))
    if (same.length > 1 && !o.version && !o.counted && want.cores === undefined && (!s.devices.some((x) => d.archOf(x) === d.archOf(host)) || same.some((p) => p.device === host))) { say(s, `${o.label}: ${same.slice(0, 4).map((p) => p.name).join(', ')}${same.length > 4 ? ' and others' : ''}`); return }
    const pool = d.partitions.filter((p) => p.device === host || (!s.devices.length && (!where || p.device?.site === where))), known = o.counted ? undefined : best(d, pool, want)
    const all = o.counted && (o.parts || LPAR.test(text.slice(o.end, o.end + 30)) || /^[^.;]*?\bservers?\b[^.;]*\bas (?:lpars|partitions|vms|virtual machines|guests)\b/i.test(text.slice(o.end))) ? Math.max(1, o.count) : 1
    // "approx 20 Windows VMs": worth knowing that Windows runs there, not worth twenty boxes nobody listed
    if (o.rough && all > 1) { d.counts.push({ n: all, what: d.archOf(host) === 'x86' ? 'virtual machines' : 'partitions' }); d.notes.push(text.trim()) }
    const parts = known ? [known] : Array.from({ length: o.rough ? 1 : all }, (_, k) => {
      const app = nearApps[0], base = app ? `${briefName(d, app)}${app.tier !== 'all' ? ` ${app.tier}` : ''}` : `${want.purpose && want.purpose !== 'production' ? cap(want.purpose) : host.site?.role === 'dr' ? 'DR' : 'Production'} ${o.label.replace(/^(?:IBM (?=AIX)|Microsoft |Red Hat )/, '').replace(/\s*\(.*\)/, '')}`
      const p = d.partition({ said: o.rough && all > 1 ? `About ${all} ${base}` : all > 1 ? `${base} ${k + 1}` : base, device: host, kind: d.archOf(host) === 'x86' ? (LPAR.test(text) || d.hypervised.has(host) ? 'vm' : 'bare-metal') : d.is(host, 'cloud-compute') ? 'cloud-instance' : 'lpar', origin, line: line.n })
      d.assume(p, 'name', p.name, `nobody named the ${o.label.replace(/^(?:Microsoft|Red Hat) /, '')} partition on ${host.name}`)
      if (lent) d.assume(p, 'device', `on ${host.name}`, 'it is the only server named in that sentence, and the text does not say where these run')
      return p
    })
    if (lent && !known) d.ask(3, `Which server ${parts.length > 1 ? 'do' : 'does'} ${parts.length > 1 ? `the ${parts.length} ${nearApps[0]?.name ?? o.label} machines` : parts[0]!.name} run on? The text only names ${host.name}, for something else.`)
    for (const p of parts) {
      p.osId ??= o.osId; d.settle(p, 'osVersion', o.version, 'level'); p.cores ??= want.cores; p.memoryGB ??= want.memoryGB; p.diskTB ??= mem.diskTB; p.purpose ??= want.purpose ?? (host.site?.role === 'dr' ? 'dr' : purposeOf(p.name))
      if (/\bdedicated\b/i.test(own)) p.mode ??= 'dedicated'
      if (/\binternal (?:disk|storage|drives?|nvme|ssd)/i.test(text)) p.via = 'internal'
    }
    keep(parts)
    say(s, `${o.label}${o.version ? ` ${o.version}` : ''} on ${host.name}${known ? `, taken to be ${known.name}` : ''}`, ...parts)
  })
  free.push(...listedJobs(d, s, (at, pos) => hostFor(d, s, at ?? site, undefined, last, pos), [...byGroup.values()].flat(), free.filter((p) => p.origin === text && !p.settled)).filter((p) => !free.includes(p)))
  readVios(d, s, r, site, last)
  placeApps(d, s, r, byGroup, free, last, (a) => { const u = unitAt(units, a.start); return u && { parts: inUnit.get(u), servers: servers.filter((x) => x.start >= u.start && x.end <= u.end).flatMap((x) => x.devices) } })
  const all = [...new Set([...[...byGroup.values()].flat(), ...pointed.flatMap((o) => o.parts), ...free])]
  s.partitions = all
  if (all.length) { last.partitions = all; if (all[0]!.device) last.server = all[0]!.device }
}
/** "prod IBM i + 2 VIOS" in the notes column belongs to the server on that row. */
export function partitionsOnRow(d: Draft, text: string, line: Line, device: DDevice): string[] {
  const r = survey(d, text, d.matcher.scan(text), 'is', [])
  if (!r.os.length && !r.vios) return []
  const s: Sentence = { text, line, to: line.n, base: 'is', site: device.site, said: [], objects: [], devices: [device], partitions: [] }
  readPartitions(d, s, r, { server: device, partitions: [] })
  return s.said
}

const best = (d: Draft, pool: DPartition[], want: Parameters<typeof score>[2]): DPartition | undefined => {
  const ranked = pool.filter((p) => p.kind !== 'vios').map((p) => ({ p, n: score(d, p, want) })).sort((a, b) => b.n - a.n)
  return ranked[0] && ranked[0].n >= 3 && ranked[0].n > (ranked[1]?.n ?? 0) ? ranked[0].p : undefined
}

function unknownHost(d: Draft, s: Sentence, site: DSite | undefined, arch: 'power' | 'x86' | 'z' | undefined): DDevice {
  const label = arch === 'z' ? 'IBM Z mainframe' : arch === 'x86' ? 'Server' : 'IBM Power server', category = arch === 'z' ? 'mainframe' : 'server'
  // a server said to be at the second site is not the one described before without a site
  const elsewhere = site && site.role !== 'production' ? new Set(d.devices.filter((y) => !y.site)) : undefined, x = d.device({ category, label, said: arch === 'power' ? 'Power server' : label, site, origin: s.text, line: s.line.n }, elsewhere)
  x.generic = true
  d.assume(x, 'product', label, arch === 'x86' ? 'something has to run these machines, and none was named' : `${arch === 'z' ? 'this operating system runs' : 'IBM i and AIX run'} only on ${arch === 'z' ? 'IBM Z' : 'IBM Power'}, and no server was named`)
  d.ask(3, `Which model is the ${arch === 'z' ? 'mainframe' : arch === 'x86' ? 'server' : 'Power server'}, and how old is it?`)
  return x
}

/** "Both run IBM i 7.5": one on each machine, except where that system is already known. */
function onEach(d: Draft, s: Sentence, o: OsMention, hosts: DDevice[], apps: AppMention[], keep: (ps: DPartition[]) => void) {
  const label = o.label.replace(/^(?:IBM (?=AIX)|Microsoft |Red Hat )/, '').replace(/\s*\(.*\)/, ''), all: DPartition[] = []
  for (const x of hosts) {
    const had = d.partitions.filter((p) => p.device === x && p.osId === o.osId), dr = x.site?.role === 'dr'
    for (const p of had) d.settle(p, 'osVersion', o.version, 'level')
    if (had.length) { all.push(...had); continue }
    const p = d.partition({ said: apps[0] ? `${dr ? 'DR ' : ''}${briefName(d, apps[0])}` : `${dr ? 'DR' : 'Production'} ${label}`, device: x, kind: d.archOf(x) === 'x86' ? (LPAR.test(s.text) || d.hypervised.has(x) ? 'vm' : 'bare-metal') : 'lpar', origin: s.text, line: s.line.n })
    p.osId = o.osId; p.osVersion = o.version; if (dr) p.purpose = 'dr'
    d.assume(p, 'name', p.name, `nobody named the ${o.label.replace(/^(?:Microsoft|Red Hat) /, '')} partition on ${x.name}`)
    all.push(p)
  }
  keep(all)
  say(s, `${o.label}${o.version ? ` ${o.version}` : ''} on ${tally(hosts.map((x) => x.name))}`, ...all)
}

function readVios(d: Draft, s: Sentence, r: Reading, site: DSite | undefined, last: Was) {
  if (!r.vios) return
  if (r.vios.stance !== 'is') { d.remarks.push({ topic: 'Virtual I/O Server', stance: r.vios.stance, text: s.text, line: s.line.n }); say(s, r.vios.stance === 'no' ? 'No further Virtual I/O Server, so none is added' : 'A Virtual I/O Server is only being considered, so not drawn'); return }
  const power = (x: DDevice) => d.archOf(x) === 'power' && !d.is(x, 'cloud-compute'), named = s.devices.filter(power), home = site ? [] : backHome(d, s, last.server, last.talked, power, (x) => d.partitions.some((p) => p.device === x && p.kind === 'vios'))
  let on = named.length ? named : home.length ? home : last.server && power(last.server) && (!site || last.server.site === site) ? d.devices.filter((x) => power(x) && x.productId === last.server!.productId && x.site === last.server!.site) : d.devices.filter((x) => power(x) && (!site || x.site === site || !x.site))
  if (!on.length) on = [unknownHost(d, s, site, 'power')]
  const made: DPartition[] = []
  for (const x of on) {
    const had = d.partitions.filter((p) => p.device === x && p.kind === 'vios')
    for (const p of had) p.osVersion ??= r.vios.version
    for (let k = had.length; k < r.vios.count; k++) {
      const p = d.partition({ said: on.length > 1 ? `${x.name} VIOS${k + 1}` : `VIOS${k + 1}`, device: x, kind: 'vios', origin: s.text, line: s.line.n })
      p.osId = d.matcher.best('VIOS')?.product?.id; p.osVersion = r.vios.version; p.purpose = 'infrastructure'
      had.push(p)
    }
    made.push(...had)
  }
  if (r.vios.count === 1) d.ask(3, /\b(?:only|just|single|sole)\b/i.test(s.text) ? `There is only one Virtual I/O Server${on.length === 1 ? ` on ${on[0]!.name}` : ''}. What stops when it is updated, and who has to be told?` : `Only one Virtual I/O Server is mentioned${on.length === 1 ? ` on ${on[0]!.name}` : ''}. Is there a second? With one, updating it stops every partition that depends on it.`)
  say(s, `${plural(r.vios.count, 'Virtual I/O Server')} on ${tally(on.map((x) => x.name))}`, ...made)
}

function placeApps(d: Draft, s: Sentence, r: Reading, byGroup: Map<Group, DPartition[]>, free: DPartition[], last: Was, unitOf: (a: AppMention) => { parts?: DPartition[]; servers: DDevice[] } | undefined) {
  for (const a of r.apps) {
    const told = (r.pointed ?? []).find((o) => o.start <= a.start && o.end >= a.end) // already drawn: the words point at it
    if (told) { if (!s.said.length) say(s, `About ${tally(told.parts.map((p) => p.name))}`, ...told.parts); continue }
    if (a.stance === 'plan' && (/\b(?:RPO|RTO|back (?:with)?in|be down|lose|lost)\b/i.test(s.text) || d.workloads.some((w) => w.name === a.name && w.members.length))) a.stance = 'is' // "they want core banking back in 2 hours" is a target
    if (a.stance !== 'is') { d.remarks.push({ topic: a.name, stance: a.stance, text: s.text, line: s.line.n }); say(s, `${a.stance === 'was' ? 'No longer in use' : a.stance === 'no' ? 'Said not to be in use' : 'Only being considered'}: ${a.name}`); continue }
    if (PEOPLE.test(s.text.slice(a.end))) continue
    const g = groupFor(r.groups, s.text, a.start, a.end), tiers = g ? [] : tiersAfter(s.text, a.end), x86 = s.devices.filter((x) => d.archOf(x) === 'x86')
    if (tiers.length && x86.length && a.kind === 'app') { // "two ESXi hosts for the JDE web and logic servers"
      const made = tiers.map((t, k) => {
        const host = x86[k % x86.length]!, p = d.partition({ said: `${briefName(d, a)} ${t.word}`, device: host, kind: d.hypervised.has(host) || /\b(?:esx|vmware|vms?|virtual|hyper-v)/i.test(s.text) ? 'vm' : 'bare-metal', origin: s.text, line: s.line.n })
        p.purpose = 'production'
        d.assume(p, 'name', p.name, 'the notes mention these servers without naming them')
        const w = placeApp(d, { ...a, tier: t.tier, version: undefined }, [p], s.line, s.text)
        say(s, `${a.name} ${t.word} server on ${host.name}`, p, w)
        return p
      })
      free.push(...made)
      continue
    }
    const unit = unitOf(a)
    // its own part of the sentence names a machine and no system, so it is not on the systems named elsewhere
    if (unit && !unit.parts && unit.servers.length && !g) { const on = [...new Set(unit.servers)]; d.unplaced.push({ app: a, on: on.length === 1 || a.kind === 'app' ? on[0] : undefined, own: free.length > 0, line: s.line, origin: s.text }); say(s, `${a.name}${a.version ? ` ${a.version}` : ''} on ${on[0]!.name}`); if (a.kind === 'app') touch(d, a, s); continue }
    let parts = (g && byGroup.get(g)) ?? unit?.parts ?? free
    const namesake = parts.filter((p) => p.named && [a.text, a.name].some((x) => x.toLowerCase() === p.name.toLowerCase()))
    if (g && namesake.length && namesake.length < parts.length) parts = namesake // "IBM i 7.4 (JDE and EDI)"
    // "the web tier runs on the VMware hosts" when the machines themselves are already known by name
    if (!parts.length && /\b(?:it|that|this|same|there|which)\b/i.test(s.text) && !a.product) parts = last.partitions.slice(0, 1)
    if (!parts.length && a.product) parts = d.partitions.filter((p) => p.kind !== 'vios' && score(d, p, { apps: [a] }) >= 5)
    const servers = s.devices.filter((x) => d.is(x, 'server', 'mainframe', 'cloud-compute'))
    if (!parts.length && servers.length) { d.unplaced.push({ app: a, on: servers.length === 1 ? servers[0] : undefined, line: s.line, origin: s.text }); say(s, `${a.name} on ${servers[0]!.name}`); if (a.kind === 'app') touch(d, a, s); continue }
    const job = a.kind !== 'app' && parts.length ? jobAfter(d, s.text, a.end) : undefined
    if (job) { const w = d.workload(job); w.origin ??= s.text; w.line ??= s.line.n; for (const p of parts) d.join(w, p, a.kind === 'database' ? 'db' : a.tier); say(s, `Application: ${job}, on ${parts.map((p) => p.name).join(', ')}`, w) }
    if (parts.length) { const w = placeApp(d, a, parts, s.line, s.text), seen = fitted(d, a, parts); say(s, `${seen.name}${a.version ? ` ${a.version}` : ''}${parts.length === 1 && parts[0]!.name === seen.name ? `, in a partition named after it${parts[0]!.device ? ` on ${parts[0]!.device.name}` : ''}` : ` on ${parts.map((p) => p.name).join(', ')}`}`, w, ...(w ? [] : parts)) } else if (a.product || a.candidates || a.name === 'SAP') { touch(d, a, s); d.unplaced.push({ app: a, line: s.line, origin: s.text }); say(s, `Application: ${a.name}`) } else if (/\b(?:runs?|uses?|have|has|on)\b/i.test(s.text)) { d.unplaced.push({ app: a, line: s.line, origin: s.text }); if (a.kind === 'app') touch(d, a, s); say(s, `Application: ${a.name}`) }
    const w = d.workloads.find((x) => x.name === a.name)
    if (w && /\b(?:mission[- ]critical|business[- ]critical|tier[- ]?(?:1|one)|most important|whole (?:business|company)|entire business|everything stops|lifeblood|can(?:no|')t (?:be down|run without))\b/i.test(s.text)) w.criticality = 'mission'
  }
}
function touch(d: Draft, a: AppMention, s: Sentence) { if (a.kind !== 'app') return; const w = d.workload(a.name, a.product?.id, a.candidates); w.origin ??= s.text; w.line ??= s.line.n }
