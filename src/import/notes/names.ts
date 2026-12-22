import type { Draft } from '../draft'
import type { Hit } from '../matcher'
import { toCount } from '../text'

/** Partition and server names in running text: "LPARs: KRPROD (IBM i 7.3), KRDEV" or "JDE runs on ORAPRD1 and ORAPRD2". */

export interface Group { names: string[]; start: number; end: number; body: [number, number]; shut?: number }

const NOT_NAMES = new Set(`IBM AIX LPAR LPARS VIOS HMC VHMC SAN LAN WAN RPO RTO ERP MPLS HADR NPIV SMTP VLAN VLANS RAID SSD SSDS NVME FICON LUNS LUN JBOD DWDM ASAP HIPAA PCI DORA SOX MFA SIEM TSM VTL VTLS CICS EDI SQL
RACF JCL TCP HTTP HTTPS SFTP FTP DHCP DNS LDAP CPU CPUS CPW RPERF RAM DIMM DIMMS FCM FCMS SAS SATA HBA HBAS WWPN WWPNS SFP QSFP MDS NOTE NOTES TODO TBD TBC FYI ETA CIO CTO CFO CISO COO CEO MSP ISV KVM PDU UPS CRAC HVAC GDPS SRDF SVC
ISL ISLS QSYS IASP ASP PTF PTFS TR SP TL CUM GROUP SITE DATA CENTER CENTRE STORAGE SERVER SERVERS NETWORK BACKUP TAPE POWER CLOUD NONE ONLY EVERY WITH FROM THIS THAT WHAT WHEN HAVE THEY YES ALL AND THE FOR NOT ARE HAS PROD PRODUCTION TEST DEV DEVELOPMENT QA UAT
PRIMARY SECONDARY MAIN LINUX WINDOWS RHEL SLES VMWARE ESX ESXI RVTOOLS HANA EASE SRM HSR RAC ADG CDC DRAAS SAAS IAAS NFS SMB ISCSI IPSEC VPN SDWAN OSPF BGP LACP PACS LTO WORM GDPR SLA SLAS KPI ROI TCO USA`.split(/\s+/))
const LIST_NOUN = String.raw`(?:LPARs?|lpars?|[Pp]artitions?|VMs?|[Vv]irtual [Mm]achines?|[Gg]uests?|[Ii]nstances?|[Nn]odes?)`
const TOKEN = String.raw`[A-Za-z][A-Za-z0-9_-]{1,22}`
const ENGLISH = /^(?:and|or|the|a|an|are|is|on|in|with|for|of|to|all|each|both|running|runs|run|have|has|were|was|under|across|per|at|that|which|from|plus|but|so|no|not|one|two|three|four|five|six|only|about|some|most|over|called|named|there|they|we|it|hosted|spread|total)$/i

const strong = (t: string) => !/^V\dR\d(?:M\d)?$/i.test(t) && (/^[A-Z][A-Z0-9_-]{3,}$/.test(t) || (/^[a-z][a-z_-]{2,}\d{1,3}[a-z]?$/.test(t) && !/^(?:raid|lto|gen|tier|vlan|sha|http|power|level|phase|day|week|fcm|release|version|rack|site|aes|ts|fs|sap|ecc|db|p|z)[-_]?\d+$/.test(t)) || (/^[A-Z][A-Za-z]*[-_]?[A-Za-z]*\d{1,3}$/.test(t) && /\d$/.test(t) && t.length > 4 && !/^(?:Power|Tier|Phase|Gen|Rack|Site|Room|Hall|Level|Version|Release|Exchange|Windows|Server)\d+$/i.test(t))) && !NOT_NAMES.has(t.toUpperCase()) && !NOT_NAMES.has(t.replace(/\d+$/, '').toUpperCase())

/** "a server called APP1" names the machine, not a partition on it. */
export const CALLED = /\b(?:servers?|hosts?|box(?:es)?|machines?|arrays?|switch(?:es)?|mainframes?|librar(?:y|ies)|firewalls?)\s*,?\s+(?:is\s+)?(?:called|named|known as)\s+["']?$/i

export function namesIn(d: Draft, text: string, hits: Hit[], taken: { start: number; end: number }[]): Group[] {
  const shouting = text.length > 14 && text === text.toUpperCase()
  const free = (s: number, e: number) => !hits.some((h) => s < h.end && e > h.start) && !taken.some((h) => s < h.end && e > h.start)
  const spots: { name: string; start: number; end: number }[] = []
  const add = (name: string, start: number) => { if (!spots.some((x) => x.start === start) && free(start, start + name.length)) spots.push({ name, start, end: start + name.length }) }

  for (const m of text.matchAll(new RegExp(String.raw`(?<![\w.-])${TOKEN}(?![\w]|\.\w)`, 'g'))) {
    const t = m[0], at = m.index
    const known = d.findPartition(t)
    if (known && (strong(t) || /\d/.test(t) || t !== t.toLowerCase())) { add(t, at); continue }
    // someone typing in a hurry leaves out the capitals: "prodi 14t"
    if (known?.named && t.length > 3 && !NOT_NAMES.has(t.toUpperCase()) && /^(?:'?s(?=\s))?\s*(?:[:=]|-?\s*~?\d|(?:at|on|is|has|holds?|takes?|uses?|needs?|runs?|now|went|got|only)\b)/i.test(text.slice(at + t.length))) { add(known.name, at); continue }
    if (!strong(t) || shouting || d.named(t) || CALLED.test(text.slice(0, at))) continue
    const after = text.slice(at + t.length), before = text.slice(0, at)
    // a bare capitalised word is only a name when the words around it treat it as one
    const listed = at === 0 && /^\s+[-\u2013\u2014]\s/.test(after), host = /([\w.-]+)\s+(?:runs?|hosts?|has|holds?|carries)\s+$/i.exec(before)?.[1]
    if (host && d.named(host)) { add(t, at); continue } // "PWR1 runs ERPPROD"
    if (listed || /^\s*(?:\(|:|=|,?\s*(?:is|runs?|hosts?|holds?|has|does|serves)\b|,\s*(?:and\s+)?[A-Z][A-Z0-9_-]{3,}|\s*(?:and|&|\/)\s*[A-Za-z][\w-]*\d)/.test(after) || (at === 0 && /^\s+(?:is |runs |lives |sits )?on\s+(?:an?|the|our|one)\s/i.test(after)) || (/\bwith\s*$/i.test(before) && /^\s+on\s+(?:IBM i|AIX|Linux|RHEL|SLES|Windows|z\/OS)\b/i.test(after)) || /\b(?:on|called|named|lpars?|partitions?|vms?|server|from|to|between|and|,|&|\/|:)\s*$/i.test(before) || /^\s*(?:lpars?|partitions?|vms?|server)\b/i.test(after)) if (/\d|PRD|PROD|DEV|TST|TEST|QA|DB|APP|WEB|SQL|SAP|ERP/i.test(t) || listed || new RegExp(LIST_NOUN).test(text) || /^\s*\(/.test(after)) add(t, at)
  }
  // "LPARs: PROD, DEV and TEST" and "PROD, DEV and TEST LPARs": here even plain words are names
  const item = String.raw`(?:the\s+)?(${TOKEN})(?:\s*\([^)]*\))?`
  for (const m of text.matchAll(new RegExp(String.raw`${LIST_NOUN}(?:\s*(?:are|is|:|=|-|\u2013|called|named|include|includes|\()|\s+(?:on|in|at|under)\s+[^:;()]{2,40}:)\s*${item}(?:\s*(?:,\s*(?:and\s+)?|and\s+|&\s*|\/\s*)${item.replace('(' + TOKEN + ')', TOKEN)})*`, 'g'))) {
    const under = /^\S+(?:\s+[Mm]achines?)?\s+(?:on|in|at|under)\s[^:]*:/.exec(m[0]), inner = under ?? /[:=(-]|\b(?:are|is|called|named|includes?)\b/.exec(m[0])!, from = m.index + inner.index + inner[0].length
    let depth = 0
    for (const t of text.slice(from, m.index + m[0].length).matchAll(new RegExp(String.raw`[()]|${TOKEN}`, 'g'))) {
      if (t[0] === '(') depth++; else if (t[0] === ')') depth--; else if (depth <= 0 && (under ? /\d$|^[A-Z]{2}[A-Z0-9_-]+$/ : /^[A-Z]|\d$/).test(t[0]) && !ENGLISH.test(t[0]) && !/^(?:IBM|AIX|LPARS?|VIOS|RHEL|SLES|Linux|Windows)$/i.test(t[0]) && !d.matcher.scan(t[0]).length) add(t[0], from + t.index)
    }
  }
  for (const m of text.matchAll(new RegExp(String.raw`((?:${TOKEN}\s*(?:,\s*(?:and\s+)?|and\s+|&\s*|\/\s*))*${TOKEN})\s+${LIST_NOUN}\b`, 'g'))) {
    const all = [...m[1]!.matchAll(new RegExp(TOKEN, 'g'))].filter((t) => !ENGLISH.test(t[0]))
    if (all.length > 1 || (all[0] && strong(all[0][0]))) for (const t of all) if (/^[A-Z][A-Z0-9_-]+$/.test(t[0]) && !/^(?:IBM|AIX|RHEL|SLES|VIOS|SAP|SQL)$/.test(t[0])) add(t[0], m.index + t.index)
  }
  // "2 x IBM i 7.5 (ERPPROD and EDI)": as many names as there are partitions, or at least one that can be nothing else
  for (const h of hits) {
    const m = h.product?.category === 'os' ? /^(?:\s*(?:v|version |release )?\d[\w.]*(?:\s*(?:TL|TR|SP)\s?\d+)*)?\s*(?:lpars?|partitions?|vms?)?\s*\(([^()]*)\)/i.exec(text.slice(h.end)) : null, items = m?.[1]!.split(/\s*,\s*(?:and\s+)?|\s+(?:and|&|\+)\s+|\s*\/\s*/) ?? []
    if (!m || items.length < 2 || !items.every((x) => new RegExp(`^${TOKEN}$`).test(x) && !ENGLISH.test(x) && !/^(?:prod\w*|test|dev\w*|qa|uat|dr|ha|live|staging|training)$/i.test(x))) continue
    const n = toCount(/(\w+)\s*x?\s*$/i.exec(text.slice(0, h.start))?.[1] ?? ''), ofApps = (s: number, e: number) => hits.some((x) => x.start === s && x.end === e && x.products.every((p) => p.category === 'application'))
    if (n !== items.length && !items.some(strong)) continue
    let at = h.end + m[0].length - m[1]!.length - 1
    for (const x of items) { at = text.indexOf(x, at); if (ofApps(at, at + x.length) && !spots.some((y) => y.start === at)) spots.push({ name: x, start: at, end: at + x.length }); else add(x, at); at += x.length }
  }
  spots.sort((a, b) => a.start - b.start)

  const groups: Group[] = []
  for (const x of spots) {
    const g = groups.at(-1)
    if (g && /^\s*(?:,\s*(?:and\s+)?|and\s+|&\s*|\/\s*|\s+to\s+)\s*(?:the\s+)?$/i.test(text.slice(g.end, x.start))) { g.names.push(x.name); g.end = x.end } else groups.push({ names: [x.name], start: x.start, end: x.end, body: [x.end, x.end] })
  }
  groups.forEach((g, i) => { // what follows a name, up to the next one, describes it
    const bracket = /^\s*\(([^)]*)\)/.exec(text.slice(g.end)), stop = groups[i + 1]?.start ?? text.length
    const open = text.lastIndexOf('(', g.start), close = open >= 0 && !text.slice(open, g.start).includes(')') ? text.indexOf(')', g.end) : -1
    if (close >= 0 && hits.some((h) => h.product?.category === 'os' && h.end <= open && open - h.end < 24)) g.shut = close
    g.body = [g.end, g.shut !== undefined ? Math.min(stop, g.shut) : bracket ? Math.min(stop, g.end + bracket[0].length) : stop]
  })
  return groups
}

/** The group a word belongs to: "JDE on KRPROD" looks ahead, "KRPROD runs JDE" looks back. */
export function groupFor(groups: Group[], text: string, start: number, end: number): Group | undefined {
  const next = groups.find((g) => g.start >= end)
  if (next) {
    const gap = text.slice(end, next.start), quiet = !/[.;](?=\s|$)|,\s*(?:and\s+)?(?:the|a|an)\b/.test(gap)
    if (quiet && (/\b(?:on|in|under|inside|across|between|to)\s+(?:the\s+|an?\s+|their\s+)?(?:[\w-]+\s+){0,3}$/i.test(gap) || /^[\s,]*(?:[\w.-]+\s+){0,3}(?:lpars?|partitions?|vms?|servers?|called|named)\s*(?:called|named|:|-|\()?\s*$/i.test(gap) || /^\s*(?:\d[\w.]*\s*)?(?:-|:|\()?\s*$/.test(gap))) return next
  }
  const inBracket = groups.find((g) => start >= g.body[0] && end <= g.body[1])
  return inBracket ?? groups.filter((g) => g.end <= start && !(g.shut !== undefined && start > g.shut)).at(-1)
}
