import type { Draft } from '../draft'
import type { Sentence } from './sentences'
import { stanceOf } from './stance'
import { unusedFigures } from './unused'

/**
 * Finds the parts of a sentence that led to nothing, so a line counts as read only as far as it was.
 * It looks for something specific: a name, a figure or a kind of application that appears nowhere in the result.
 */

const CUT = /,(?!\d{3}\b)|[;:()"\u201c\u201d]|\s[-\u2013\u2014]\s|\.\s|\b(?:and|but|with|for|plus|while|so|because|which|that|as well as|running|runs?|on|at|from|to|in)\b/gi
/** Words the readers act on, or that carry nothing by themselves. Capital letters alone do not make these a name. */
const KNOWN = new Set(`dr ha san lan wan fc ficon lpar lpars vm vms os rpo rto lto hmc vios npiv ups it is ok pc hw sw cpu ram tb gb mb pb us uk eu q1 q2 q3 q4 ha/dr no yes not i i'm i've we they he she it's nfs iscsi smb san/lan pdu rdx vtl mtm sn s/n ip vlan dns
erp s3 blob dwdm cwdm mpls vpn sd-wan expressroute fcip
monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec power storage server servers production prod dev test site data
center centre main primary secondary second backup backups tape tapes disk array switch switches network fabric fiber fibre channel ethernet cloud database databases linux windows unix unit units rack racks room core active serial type model gen gen1 gen2 gen3 release version
easter christmas xmas none all both two three four five six one everything nothing today currently also only new old recovery disaster replication cluster console mainframe firewall firewalls library director directors lic licence license support maintenance a b c x`.split(/\s+/))
const JOB = /\b(?:web ?(?:apps?|sites?|shops?|servers?|store)|(?:custom|in-?house|bespoke|legacy|small|other|various|several|some|few)\s+(?:\w+\s+)?(?:apps?|applications?|systems?|databases?)|portals?|e-?mail|file ?shares?|print(?:ing)? servers?|intranet|payroll|e-?commerce|edi\b|crm\b|voip|phone system|call cent(?:er|re)|cameras?|cctv|data warehouse|report(?:s|ing)(?: \w+)?)\b/i
const FIGURE = /\b\d+(?:[.,]\d+)*\s*-?\s*(?:x\b|k(?:m|ilomet)\w*|mi(?:n|le)?s?\b|min(?:ute)?s?\b|h(?:ou)?rs?\b|h\b|days?\b|weeks?\b|months?\b|years?\b|yrs?\b|sec(?:ond)?s?\b|ms\b|%|percent\b|[TGMP]i?B\b|T\b|G\b|[GM]b(?:ps|E|\/s|it)?\b|gig\w*|FC\b|cores?\b|ways?\b|CPs?\b|IFLs?\b|zIIPs?\b|cpus?\b|sockets?\b|virtual\b|VMs?\b|LPARs?\b|partitions?\b|drives?\b|ports?\b|nodes?\b|racks?\b|sites?\b|U\b|TR\s?\d+|TL\s?\d+|(?:st|nd|rd|th)\b)|\b(?:TR|TL|SP|LTO|V|U|gen|R)[- ]?\d+\w*\b|\b(?:19|20)\d\d\b|\bV\dR\d(?:M\d)?\b|\b\d+(?:\.\d+)+\b|\b\d{1,2}(?::\d\d)?\s*(?:am|pm)\b/gi

export function leftovers(d: Draft, s: Sentence): string[] {
  const t = s.text
  if (d.notes.some((n) => n.includes(t.trim())) || s.base !== 'is') return []
  let rest = t
  const blank = (from: number, to: number) => { rest = rest.slice(0, from) + ' '.repeat(Math.max(0, to - from)) + rest.slice(to) }
  for (const h of d.matcher.scan(t)) if (h.products.some((p) => drawn(d, p.id)) || remarked(d, s, h.text) || stanceOf(t, h.start, h.end, s.base) !== 'is') blank(h.start, h.end)
  for (const o of s.pointed ?? []) blank(o.start, o.end)
  for (const n of namesKnown(d, s)) for (let i = rest.toLowerCase().indexOf(n); i >= 0; i = rest.toLowerCase().indexOf(n, i + 1)) if (!/\w/.test(rest[i - 1] ?? ' ') && !/[a-z0-9]/i.test((rest[i + n.length] ?? ' ').replace(/s/i, ' '))) blank(i, i + n.length)
  rest = rest.replace(/\b(?:as far as|according to|per|says|thinks|said|asked)\s+[A-Z]\w+(?:\s+knows?)?|\b[A-Z][a-z]+\s+(?:says?|thinks?|said|knows?|reckons?|believes?|is asking)\b/g, (x) => ' '.repeat(x.length)) // who said it is not a fact about the machines
  const ignored = unusedFigures(d, s, (a, b) => !/\S/.test(rest.slice(a, b)) || (/^\d+[A-Z]$/i.test(t.slice(a, b)) && /[^\s]\s$/.test(t.slice(0, a)) && !/\S\s$/.test(rest.slice(0, a)))) // the 1200T of "PowerStore 1200T"
  rest = rest.replace(FIGURE, (x) => ' '.repeat(x.length))

  const said = `${s.said.join(' ')} ${s.objects.map((o) => ('config' in o ? `${o.name} ${o.label ?? ''} ${o.role ?? ''} ${o.config.notes ?? ''} ${o.config.serial ?? ''} ${o.config.machineType ?? ''}` : 'name' in o ? o.name : '')).join(' ')}`.toLowerCase()
  const cuts = [...t.matchAll(CUT)].map((m) => [m.index, m.index + m[0].length] as const), parts: { from: number; to: number; open: boolean }[] = []
  let from = 0
  for (const [a, b] of [...cuts, [t.length, t.length] as const]) { if (/\w/.test(t.slice(from, a))) parts.push({ from, to: a, open: specific(rest.slice(from, a), from === 0 || /^\W*$/.test(t.slice(0, from)), said) }); from = b }
  // "replicates to spokane", typed without capitals
  const to = t === t.toLowerCase() ? /\b(?:replicat|mirror)\w*\b[^.;,]{0,30}?\bto\s+([a-z]{4,})\b/.exec(t) : null, place = to ? to.index + to[0].length - to[1]!.length : 0
  if (to && rest.slice(place, place + 4).trim() && !KNOWN.has(to[1]!) && !said.includes(to[1]!) && !/^(?:an?other|remote|offsite|their|same|each|keep|protect|make|them|that|this)$/.test(to[1]!)) for (const p of parts) if (p.from <= place && p.to >= place + to[1]!.length) p.open = true
  // neighbours read better as one piece: "Office 365 and some web apps"
  const out: { from: number; to: number }[] = []
  for (const p of parts) if (p.open && stanceOf(t, p.from + /^\W*/.exec(t.slice(p.from, p.to))![0].length, p.to, s.base) === 'is') { const last = out.at(-1); if (last && /^\s*(?:,|and|or|,\s*and)?\s*$/i.test(t.slice(last.to, p.from))) last.to = p.to; else out.push({ from: p.from, to: p.to }) }
  // an ignored figure is shown with the words around it, so it can be recognised
  for (const f of ignored) {
    const before = [...t.slice(0, f.at).matchAll(/[,;:(]\s|\s[-\u2013\u2014]\s|\.\s/g)].at(-1), after = /[,;:)]\s|[,;:)]$|\s[-\u2013\u2014]\s|\.\s/.exec(t.slice(f.end)), p = { from: before ? before.index + before[0].length : 0, to: after ? f.end + after.index : t.length }
    const over = out.filter((x) => x.from < p.to && x.to > p.from)
    for (const x of over) { p.from = Math.min(p.from, x.from); p.to = Math.max(p.to, x.to); out.splice(out.indexOf(x), 1) }
    out.push(p)
  }
  out.sort((a, b) => a.from - b.from)
  return out.map((p) => t.slice(p.from, p.to).trim().replace(/[.,]+$/, '')).filter(Boolean)
}

function specific(part: string, opens: boolean, said: string): boolean {
  const job = JOB.exec(part)?.[0]
  if (job && !said.includes(job.toLowerCase().split(/\s+/).at(-1)!.replace(/s$/, ''))) return true
  const words = [...part.matchAll(/[A-Za-z0-9][\w/&'.+-]*/g)].map((m) => m[0].replace(/[.'-]+$/, ''))
  return words.some((w, i) => {
    const k = w.toLowerCase().replace(/'s$/, '')
    if (KNOWN.has(k) || KNOWN.has(k.replace(/s$/, '')) || said.includes(k)) return false
    if (/^\d+$/.test(w)) return w.length > 1 && !!words[i + 1] // "200 users"
    return /^[A-Z]/.test(w) && w.length > 1 && !(opens && i === 0 && !/^[A-Z][a-z]/.test(words[1] ?? '') && !(/^[A-Z][A-Z\d_-]{3,}$/.test(w) && /[a-z]/.test(part))) // a sentence opens with a capital, a name goes on with one
  })
}
const drawn = (d: Draft, id: string) => d.devices.some((x) => x.productId === id || x.candidates?.includes(id)) || d.software.some((x) => x.productId === id) || d.workloads.some((x) => x.productId === id) || d.partitions.some((x) => x.osId === id) || d.protections.some((x) => x.productId === id) || d.sites.some((x) => x.providerId === id) || d.unplaced.some((x) => x.app.product?.id === id)
const remarked = (d: Draft, s: Sentence, words: string) => d.remarks.some((r) => r.line === s.line.n && r.text.includes(words))
function namesKnown(d: Draft, s: Sentence): string[] {
  const out = [d.clientName, ...d.sites.flatMap((x) => [x.name, x.location, x.location?.replace(',', ''), ...x.aka]), ...d.partitions.map((x) => x.name), ...d.devices.flatMap((x) => [x.name, x.label]), ...d.workloads.map((x) => x.name), ...d.software.map((x) => x.label), ...d.protections.map((x) => x.name), s.label]
  return [...new Set(out.filter((x): x is string => !!x && x.length > 1).map((x) => x.toLowerCase()))].sort((a, b) => b.length - a.length)
}
