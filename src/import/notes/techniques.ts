import type { ProtectionKind } from '@/model/environment'
import type { Draft } from '../draft'
import type { Hit } from '../matcher'
import { squash } from '../text'
import type { DPartition } from '../types'
import { stanceOf, type Stance } from './stance'

/** The words people use for protecting data, and what each one does. Which products exist comes from the catalog; what a technique is does not change. */

export type Family = 'i' | 'aix' | 'linux' | 'windows' | 'z'
export interface Technique { kind: ProtectionKind; name: string; layer: 'array' | 'server' | 'cluster' | 'copy' | 'backup'; os?: Family; vms?: boolean; app?: RegExp; automated?: boolean; immutable?: boolean; local?: boolean }
export interface CopyMention extends Technique { start: number; end: number; text: string; productId?: string; stance: Stance; generic: boolean }

const T = (kind: ProtectionKind, layer: Technique['layer'], name: string, more: Partial<Technique> = {}): Technique => ({ kind, layer, name, ...more })
const WORDS: [RegExp, Technique][] = [
  [/\bmetro\s*\/\s*global mirror\b|\bMGM\b/gi, T('sync-mirror', 'array', 'Metro/Global Mirror')],
  [/\b(?:hyperswap|policy-based (?:ha|high availability)|activecluster|srdf\/?metro|global-active device|metrocluster|peer persistence|metro volumes?)\b/gi, T('active-active', 'array', 'HyperSwap')],
  [/\b(?:metro mirror(?:ing)?|pprc|srdf\/?s\b|truecopy|snapmirror sync(?:hronous)?|synchronous(?:ly)? (?:storage |array |disk )?(?:replicat\w+|mirror\w*|cop(?:y|ies))|(?:replicat\w+|mirror\w*) synchronously)\b/gi, T('sync-mirror', 'array', 'Metro Mirror')],
  [/\b(?:global mirror(?:ing)?(?: with change volumes)?|gmcv|srdf\/?a\b|snapmirror|policy-based replication|pbr|recoverpoint|universal replicator|activedr|async(?:hronous(?:ly)?)? (?:storage |array |disk )?(?:replicat\w+|mirror\w*)|(?:replicat\w+|mirror\w*) asynchronously|(?:array|storage)[- ](?:based |level )?(?:replication|mirroring))\b/gi, T('async-mirror', 'array', 'Global Mirror')],
  [/\b(?:safeguarded (?:cop(?:y|ies)|snapshots?|flashcopy)|safemode|snaplock|immutable (?:snapshots?|cop(?:y|ies)|snaps?))\b/gi, T('immutable-snapshot', 'copy', 'Safeguarded Copy', { immutable: true, local: true })],
  [/\b(?:flash ?cop(?:y|ies)|snapshots?|snaps|point[- ]in[- ]time copies)\b/gi, T('snapshot', 'copy', 'Snapshots', { local: true })],
  [/\b(?:mimix|icluster|maxava|quick[- ]edd|robot ?ha|hvr)\b/gi, T('logical-replication', 'server', 'MIMIX', { os: 'i' })],
  [/\b(?:remote journal(?:ing|s)?)\b/gi, T('logical-replication', 'server', 'Remote journaling', { os: 'i' })],
  [/\b(?:zerto|vsphere replication|hyper-v replica|recoverpoint for (?:vms?|virtual machines)|vmware live (?:site )?recovery|veeam (?:(?:also|only|then|just) )?(?:cdp|replicas?|replication|replicat(?:es|ing)))\b/gi, T('async-mirror', 'array', 'vSphere Replication', { vms: true })], // these copy the disks of virtual machines, not a database
  [/\b(?:azure site recovery|(?:azure )?ASR(?=[^.;]{0,40}\bazure)|azure ASR|(?:aws )?elastic disaster recovery)\b/gi, T('async-mirror', 'array', 'Azure Site Recovery', { vms: true })],
  [/\b(?:site recovery manager|vmware srm|SRM)\b/gi, T('async-mirror', 'array', 'Site Recovery Manager', { vms: true, automated: true })],
  [/\b(?:(?:oracle )?(?:active )?data ?guard|goldengate)\b/gi, T('db-replication', 'server', 'Data Guard', { app: /oracle/i })],
  [/\b(?:hana (?:system )?replication|hsr|system replication)\b/gi, T('db-replication', 'server', 'HANA System Replication', { app: /hana|s\/4|\bsap\b/i })],
  [/\b(?:always ?on(?: availability groups?)?|availability groups?|(?:sql )?log shipping)\b/gi, T('db-replication', 'server', 'Always On availability group', { app: /sql server/i })],
  [/\bHADR\b/g, T('db-replication', 'server', 'Db2 HADR', { app: /db2/i })],
  [/\bdb2 mirror(?: for i)?\b/gi, T('db-active-active', 'server', 'Db2 Mirror', { os: 'i' })],
  [/\b(?:geographic mirroring|geo-?mirror(?:ing)?)\b/gi, T('host-mirror', 'server', 'Geographic mirroring', { os: 'i' })],
  [/\b(?:glvm|lvm mirror(?:ing|ed)?|lvm mirrors)\b/gi, T('host-mirror', 'server', 'LVM mirroring', { os: 'aix' })],
  [/\b(?:powerha|hacmp|power ha)\b/gi, T('cluster-ha', 'cluster', 'PowerHA')],
  [/\b(?:oracle )?(?:RAC|real application clusters?)\b/g, T('cluster-ha', 'cluster', 'Oracle RAC', { app: /oracle/i })],
  [/\b(?:parallel sysplex)\b/gi, T('cluster-ha', 'cluster', 'Parallel Sysplex', { os: 'z' })],
  [/\bgdps\b/gi, T('cluster-ha', 'cluster', 'GDPS', { os: 'z', automated: true })],
  [/\b(?:pacemaker|suse ha(?: extension)?|rhel ha)\b/gi, T('cluster-ha', 'cluster', 'Pacemaker', { os: 'linux' })],
  [/\b(?:windows |microsoft |sql )?failover cluster(?:ing|s)?\b/gi, T('cluster-ha', 'cluster', 'Windows failover cluster', { os: 'windows' })],
  [/\b(?:vsphere ha|vmware ha|ha cluster|vm (?:auto-?)?restart)\b/gi, T('restart-ha', 'cluster', 'vSphere HA', { vms: true, automated: true, local: true })],
  [/\b(?:vm recovery manager(?: (?:ha|dr))?|vmrm)\b/gi, T('restart-ha', 'cluster', 'VM Recovery Manager', { automated: true })],
]
const PRODUCT_WORDS = /\b(?:brms|veeam|(?:ibm )?(?:spectrum|storage) protect(?: plus)?|tsm|commvault|net ?backup|rubrik|cohesity|avamar|networker|data protector|copy services manager|acronis|arcserve|backup exec|rubrick|nakivo|dfsmshsm|fdr\w*|hycu|proxmox backup server|azure backup|aws backup)\b/gi
const BACKUP = /\b(?:back(?:s|ed|ing)?[- ]?(?:it |them |everything |that |this |all |these )?up(?:s)?|backups?|saves|save (?:to|goes|everything|system)|saved to|full saves?|(?:gets?|is|are|all) saved|dumps? to)\b/gi
/** Products that run a failover for copies something else makes. */
export const RUNS_THE_FAILOVER = /^(?:GDPS|(?:VMware )?SRM|(?:VMware )?Site Recovery Manager)$/i
const RHYTHM = /\b(?:nightly|daily|weekly|monthly)\s+(?:fulls?|incrementals?|saves?|dumps?)\b(?=[^.;]*\b(?:tapes?|disk|lto|cloud|ts\d{4})\b)|^\W*tapes?\s*[:-]\s*(?:nightly|daily|weekly|monthly|every)\b/gi // "Weekly full to LTO-8 tape", "Tapes: nightly"
/** Option 21 of the SAVE menu writes the whole system, and it does so to tape or to something that behaves like tape. */
export const SAVE_21 = /\b(?:go\s+)?(?:save\s+(?:menu\s+)?(?:option\s+)?21|option\s+21\s+(?:full\s+|system\s+)?saves?|(?:full|system)\s+saves?\s*\(?option\s+21\)?)(?!\s*(?:%|percent|[A-Za-z]*\s*(?:dollars|euros?|pounds|hours?|minutes))|[\d.,]*\d)/gi
const REPLICATE = /\b(?:replicat(?:es?|ed|ing|ion)|mirror(?:s|ed|ing)?)\b(?!\s+(?:pair|of the))/gi

const BACKED = /\b(?:back(?:ed|s)?[- ]?ups?|saves?|saved|tapes?|cartridges?)\b/i

/** Every protection a sentence mentions, with where the words are, so the right schedule and target go to each. */
export function copiesIn(d: Draft, text: string, hits: Hit[], base: Stance): CopyMention[] {
  const out: CopyMention[] = [], free = (s: number, e: number) => !out.some((m) => s < m.end && e > m.start)
  const productAt = (s: number, e: number) => hits.find((h) => h.start < e && h.end > s && h.products.some((p) => /ha-dr|backup|storage-software|hypervisor|feature|automation|virtualization-management|cloud-service/.test(p.category)))
  for (const [re, t] of WORDS) for (const m of text.matchAll(re)) {
    const start = m.index, end = start + m[0].length, h = productAt(start, end)
    if (!free(start, end) || (t.name === 'vSphere HA' && /^ha cluster$/i.test(m[0]) && !/vmware|vsphere|esx/i.test(text))) continue
    // "Veeam to a StoreOnce plus an immutable copy in Wasabi": the locked copy is one of the backups
    if (/^immutable cop/i.test(m[0]) && /^\s+(?:[\w-]+\s+){0,3}?(?:in|to|on|at|into|with)\s+(?:the\s+|an?\s+)?(?:\w+\s+)?(?:cloud|wasabi|s3|azure|aws|amazon|blob|object|google|backblaze|cos|tape|worm)\b/i.test(text.slice(end)) && new RegExp(PRODUCT_WORDS.source, 'i').test(text.slice(0, start))) continue
    const own = tidy(m[0]), named = /^(?:replicat|mirror|sync|async|array|storage|snap|point|immutable)/i.test(own) ? plainName(t.kind) : own
    out.push({ ...t, name: named, text: m[0], start, end, productId: h?.product && !/array/.test(h.product.category) ? h.product.id : undefined, stance: stanceOf(text, start, end, base), generic: false, immutable: t.immutable })
  }
  for (const m of text.matchAll(PRODUCT_WORDS)) if (free(m.index, m.index + m[0].length)) out.push(backup(d, text, m.index, m.index + m[0].length, tidy(m[0]), productAt(m.index, m.index + m[0].length)?.product?.id, base, false))
  for (const h of hits) if (h.product && /^(?:backup|ha-dr)$/.test(h.product.category) && !h.name && free(h.start, h.end)) {
    out.push(h.product.category === 'backup' ? backup(d, text, h.start, h.end, tidy(h.text), h.product.id, base, false) : { ...T('logical-replication', 'server', tidy(h.text)), text: h.text, start: h.start, end: h.end, productId: h.product.id, stance: stanceOf(text, h.start, h.end, base), generic: false })
  }
  for (const m of text.matchAll(REPLICATE)) {
    const start = m.index, end = start + m[0].length
    if (!free(start, end) || out.some((x) => x.layer !== 'backup' && x.layer !== 'copy' && !RUNS_THE_FAILOVER.test(x.text) && !(x.stance === 'is' ? /[.;]/ : /[.;,]|\b(?:but|and|now|so)\b/).test(text.slice(Math.min(x.end, end), Math.max(x.start, start))))) continue
    out.push({ ...T('async-mirror', 'array', 'Replication'), text: m[0], start, end, stance: stanceOf(text, start, end, base), generic: true })
  }
  // "the virtual machines get copied across to Dayton": copying to a known place is replication, unless it is the backups that are copied
  const sent = out.length || BACKED.test(text) ? null : /\bcop(?:ies|ied)\b[^.;,]{0,30}?\bto\s+(?:the\s+|our\s+|their\s+)?(?=([\w. '-]+))/i.exec(text), to = sent?.[1]!.toLowerCase().split(/[^a-z\d]+/).slice(0, 3) ?? []
  if (sent && d.sites.some((x) => x.kind !== 'cloud' && to.some((w) => w.length > 2 && x.aka.has(w)))) out.push({ ...T('async-mirror', 'array', 'Replication'), text: sent[0], start: sent.index, end: sent.index + 6, stance: stanceOf(text, sent.index, sent.index + 6, base), generic: true })
  if (!out.some((m) => m.layer === 'backup' && !m.generic)) for (const m of [...text.matchAll(SAVE_21)].slice(0, 1)) if (free(m.index, m.index + m[0].length)) out.push({ ...backup(d, text, m.index, m.index + m[0].length, 'Full system save', undefined, base, false), kind: 'backup-tape', os: 'i' })
  for (const m of text.matchAll(BACKUP)) {
    const start = m.index, end = start + m[0].length
    if (!free(start, end) || /\b(?:backup|dr)\s+(?:site|data ?cent(?:er|re)|lpar|server|generator|plan|window|link|line|circuit|power)\b/i.test(text.slice(start, end + 14)) || /^(?:back(?:ed)? up)$/i.test(m[0]) && /\b(?:come|came|get|be|bring|is|was) $/i.test(text.slice(0, start)) && !/\b(?:to|with|by|nightly|daily)\b/i.test(text.slice(end))) continue
    const near = out.find((x) => x.layer === 'backup' && !x.generic && !apart(text, x, { start, end }))
    if (near) { if (near.stance === 'is') { const s = stanceOf(text, start, end, base); if (s === 'no') near.stance = s } continue }
    const suite = hits.find((h) => h.product?.category === 'cyber-resilience' && !h.name && stanceOf(text, h.start, h.end, base) === 'is')?.product
    out.push(backup(d, text, start, end, suite ? suite.name.replace(/^IBM /, '') : 'Backup', suite?.id, base, !suite))
  }
  if (!out.some((m) => m.layer === 'backup')) for (const m of [...text.matchAll(RHYTHM)].slice(0, 1)) out.push(backup(d, text, m.index, m.index + m[0].length, 'Backup', undefined, base, true))
  return out.sort((a, b) => a.start - b.start)
}
/** Two mentions are about different backups when each clause names its own target. */
function apart(text: string, a: { start: number; end: number }, b: { start: number; end: number }): boolean {
  const [x, y] = a.start < b.start ? [a, b] : [b, a], between = text.slice(x.end, y.start), cut = /[;.]|,|\b(?:and|but|while)\b/.exec(between)
  if (!cut) return false
  const target = /\b(?:tape|disk|cloud|nas|appliance|vtl|object|s3|azure|data ?domain|TS\d{4})\b/i, at = x.end + cut.index
  return target.test(text.slice(0, at)) && target.test(text.slice(at))
}
function backup(d: Draft, text: string, start: number, end: number, name: string, productId: string | undefined, base: Stance, generic: boolean): CopyMention {
  const os: Family | undefined = /^brms$/i.test(name) || /for i\b/i.test(d.catalog.product(productId)?.name ?? '') ? 'i' : /dfsmshsm|fdr/i.test(name) ? 'z' : undefined
  return { ...T('backup-disk', 'backup', name, { os, vms: /veeam|nakivo|hycu/i.test(name) || undefined }), text: text.slice(start, end), start, end, productId, stance: stanceOf(text, start, end, base), generic }
}
const ACRONYM = /^(?:brms|tsm|glvm|pprc|gmcv|hadr|hsr|srm|vmrm|rac|gdps|srdf.*|pbr|hvr|hacmp)$/i
const tidy = (s: string) => { const t = s.trim().replace(/\s+/g, ' ').replace(/\bmirroring$/i, 'Mirror'); return /^vsphere rep/i.test(t) ? 'vSphere Replication' : /^veeam (?:(?:also|only|then|just) )?(?:rep|cdp)/i.test(t) ? 'Veeam replication' : /^recoverpoint/i.test(t) ? t.replace(/^recoverpoint/i, 'RecoverPoint') : /^(?:SRM|vmware srm|site recovery manager)$/i.test(t) ? 'Site Recovery Manager' : ACRONYM.test(t) ? t.toUpperCase() : /^[a-z]/.test(t) || t === t.toUpperCase() && t.length > 5 ? t.toLowerCase().replace(/\b(?!of\b|for\b|with\b)[a-z]/g, (c, i: number) => (i === 0 || /mirror|copy|manager|guard|replication|journal|protect|sysplex|recovery/i.test(t) ? c.toUpperCase() : c)) : t }
export const plainName = (k: ProtectionKind): string => ({ 'async-mirror': 'Storage replication', 'sync-mirror': 'Synchronous storage mirroring', snapshot: 'Snapshots', 'immutable-snapshot': 'Locked snapshots' } as Partial<Record<ProtectionKind, string>>)[k] ?? 'Protection'

/** The operating system family of a partition, by name rather than by id. */
export function familyOf(d: Draft, p: DPartition): Family | undefined {
  const n = `${d.catalog.nameOf(p.osId)} ${p.osLabel ?? ''}`
  if (p.osId || p.osLabel) return /\bIBM i\b|i5\/OS|OS\/400/i.test(n) ? 'i' : /\bAIX\b/i.test(n) ? 'aix' : /z\/OS|z\/VM|z\/VSE|z\/TPF/i.test(n) ? 'z' : /windows/i.test(n) ? 'windows' : /linux|suse|sles|ubuntu|debian|centos|rocky|oracle linux|red ?hat|rhel|photon/i.test(n) ? 'linux' : undefined
  return undefined
}
export function familiesIn(text: string): Set<Family> {
  const out = new Set<Family>()
  if (/\bIBM ?i\b|\biSeries\b|\bAS\/?400\b|\bi5\/OS\b|\bi ?OS\/400\b/i.test(text) || /\bthe i\b/.test(text)) out.add('i')
  if (/\bAIX\b/i.test(text)) out.add('aix')
  if (/\bz\/OS\b|\bmainframe\b|\bIBM Z\b/i.test(text)) out.add('z')
  if (/\bLinux\b|\bRHEL\b|\bSLES\b/i.test(text)) out.add('linux')
  if (/\bWindows\b/.test(text)) out.add('windows')
  return out
}
export const saysVms = (text: string) => /\b(?:VMs?|virtual machines?|vmware|vsphere|esxi?|hyper-v|virtual servers?)\b/i.test(text)
export const sameWords = (a: string, b: string) => squash(a) === squash(b)
