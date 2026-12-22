import { useId, useState, type ReactNode } from 'react'
import { catalog } from '@/catalog/browser'
import type { Category } from '@/catalog/schema'
import { add, patch, problem, remove, type Kind } from '@/model/edit'
import { ProtectionKind, type Device, type Environment } from '@/model/environment'
import { Assumed, drawnByUs } from './bits'
import { protectionName } from './Inspector'
import { useStore } from './store'

const TABS: [Kind, string, string][] = [['sites', 'Sites', 'site'], ['devices', 'Machines', 'machine'], ['partitions', 'Partitions and VMs', 'partition'], ['workloads', 'Applications', 'application'], ['links', 'Connections', 'connection'], ['protections', 'Protection', 'protection']]
type Item = Record<string, unknown> & { id: string }
type Opt = readonly (readonly [string, string])[]

/** Says why a value was not kept, or nothing when it was. */
type Keep = string | null | undefined | void

function Text({ label, value, onChange, number, hint }: { label: string; value: unknown; onChange: (v: unknown) => Keep; number?: boolean; hint?: string }) {
  const [draft, setDraft] = useState<string | null>(null), [why, setWhy] = useState<string | null>(null)
  const commit = () => {
    if (draft === null) return
    const v = draft.trim(), n = Number(v.replace(/,(?=\d{3})/g, ''))
    const refused = number && v !== '' && !Number.isFinite(n) ? 'Has to be a number.' : onChange(v === '' ? undefined : number ? n : v) || null
    setWhy(refused); if (!refused) setDraft(null)
  }
  return <Field label={label} why={why}><input value={draft ?? String(value ?? '')} inputMode={number ? 'decimal' : undefined} placeholder={hint} aria-invalid={!!why} onChange={(e) => { setDraft(e.target.value); setWhy(null) }} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} /></Field>
}
const Field = ({ label, why, children }: { label: string; why: string | null; children: ReactNode }) => <label className="field">{label}{children}{why && <span role="alert" className="refused">{why}</span>}</label>
function Pick({ label, value, options, onChange, blank }: { label: string; value: unknown; options: Opt; onChange: (v: string | undefined) => void; blank?: string }) {
  return <label className="field">{label}<select value={String(value ?? '')} onChange={(e) => onChange(e.target.value || undefined)}>{blank !== undefined && <option value="">{blank}</option>}{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
}
/**
 * Type a name or a model number. With `free`, something the library does not know is kept as the client's own label.
 * Anywhere else the old choice stays, because an empty field would lose it.
 */
function ProductPick({ label, value, own, cats, free, hint = 'Not in the library. Pick the closest one in the list.', onChange }: { label: string; value?: string; own?: string; cats?: Category[]; free?: boolean; hint?: string; onChange: (productId: string | undefined, label: string | undefined, level?: string) => Keep }) {
  const list = useId(), all = [...catalog.products.values()].filter((p) => !cats || cats.includes(p.category))
  const [draft, setDraft] = useState<string | null>(null), [why, setWhy] = useState<string | null>(null)
  const commit = () => {
    if (draft === null) return
    const typed = draft.trim(), q = typed.toLowerCase(), names = (p: (typeof all)[number]) => [p.name, ...p.aliases, ...p.machineTypes].map((n) => n.toLowerCase())
    const hit = all.find((p) => names(p).includes(q))
    // "AIX 7.2 TL5" names a product and its level at once.
    const start = hit || free ? undefined : all.flatMap((p) => names(p).filter((n) => q.startsWith(`${n} `) && /^v?\d/.test(q.slice(n.length + 1))).map((n) => ({ p, n }))).sort((a, b) => b.n.length - a.n.length)[0]
    const refused = typed && !hit && !start && !free ? hint : onChange((hit ?? start?.p)?.id, free && !hit ? typed || undefined : undefined, start && typed.slice(start.n.length + 1)) || null
    setWhy(refused); if (!refused) setDraft(null)
  }
  return <Field label={label} why={why}><input list={list} value={draft ?? catalog.product(value)?.name ?? own ?? ''} placeholder={free ? 'Type a model, for example S1022' : 'Type a name'} aria-invalid={!!why} onChange={(e) => { setDraft(e.target.value); setWhy(null) }} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} /><datalist id={list}>{all.map((p) => <option key={p.id} value={p.name} />)}</datalist></Field>
}
const Tick = ({ label, value, onChange }: { label: string; value: unknown; onChange: (v: boolean) => void }) => <label className="check"><input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} />{label}</label>

const SOFT: Category[] = ['application', 'database', 'middleware', 'integration']
const HARD: Category[] = ['server', 'mainframe', 'storage-array', 'storage-virtualizer', 'tape-library', 'virtual-tape', 'backup-appliance', 'san-switch', 'san-director', 'san-extension', 'lan-switch', 'router', 'firewall', 'load-balancer', 'wan-optical', 'expansion', 'management-console', 'cloud-compute', 'cloud-storage', 'cloud-network', 'cloud-service', 'cloud-provider', 'power', 'cooling']

function Form({ env, kind, item, set }: { env: Environment; kind: Kind; item: Item; set: (change: object) => string | null }): ReactNode {
  const devices: Opt = env.devices.map((d) => [d.id, d.name]), sites: Opt = env.sites.map((s) => [s.id, s.name])
  const t = (label: string, key: string, number = false, hint?: string) => <Text key={key} label={label} value={item[key]} number={number} hint={hint} onChange={(v) => (v === undefined && key === 'name' ? 'Needs a name.' : set({ [key]: v }))} />
  if (kind === 'sites') return <>{t('Name', 'name')}<Pick label="Role" value={item.role} options={[['production', 'Production'], ['ha', 'High availability'], ['dr', 'Recovery'], ['backup', 'Backups only'], ['branch', 'Branch'], ['cloud', 'Cloud']]} onChange={(role) => set({ role })} /><Pick label="Whose building" value={item.kind} options={[['own', 'Their own'], ['colo', 'Colocation'], ['cloud', 'Cloud']]} onChange={(k) => set({ kind: k })} />
    {item.kind === 'cloud' ? <><ProductPick label="Provider" value={item.providerId as string} cats={['cloud-provider', 'cloud-compute']} onChange={(providerId) => set({ providerId })} />{t('Region', 'region')}</> : <><Pick label="Power feeds" value={item.powerFeeds} options={[['1', 'One'], ['2', 'Two, separate']]} onChange={(v) => set({ powerFeeds: Number(v) })} /><Tick label="Has a UPS" value={item.ups} onChange={(ups) => set({ ups })} /><Tick label="Has a generator" value={item.generator} onChange={(generator) => set({ generator })} /></>}{t('Distance from production, km', 'distanceKm', true)}</>
  if (kind === 'devices') { const c = (item.config ?? {}) as Record<string, unknown>; const n = (label: string, key: string, number = true) => <Text key={key} label={label} value={c[key]} number={number} onChange={(v) => set({ config: { ...c, [key]: v } })} />
    return <>{t('Name', 'name')}<ProductPick label="Product" value={item.productId as string} own={item.label as string} cats={HARD} free onChange={(productId, label) => set({ productId, label })} /><Pick label="Site" value={item.siteId} options={sites} onChange={(siteId) => set({ siteId })} /><Pick label="Rack" value={item.rackId} blank="Place it for me" options={env.racks.filter((r) => r.siteId === item.siteId).map((r) => [r.id, r.name])} onChange={(rackId) => set({ rackId, u: undefined })} />{t('Lowest rack unit', 'u', true, 'Automatic')}{n('Cores installed', 'coresInstalled')}{n('Cores active', 'coresActive')}{n('Memory, GB', 'memoryGB')}{n('Usable capacity, TB', 'usableTB')}{n('Used, TB', 'usedTB')}{n('Firmware', 'firmware', false)}</> }
  if (kind === 'partitions') { const st = (item.storage ?? []) as { deviceId: string; via: string; usableTB?: number }[], s0 = st[0]
    return <>{t('Name', 'name')}<Pick label="Runs on" value={item.deviceId} options={devices} onChange={(deviceId) => set({ deviceId })} /><Pick label="Kind" value={item.kind} options={[['lpar', 'Logical partition'], ['vios', 'Virtual I/O Server'], ['vm', 'Virtual machine'], ['container-node', 'Container node'], ['bare-metal', 'Whole server'], ['cloud-instance', 'Cloud instance']]} onChange={(k) => set({ kind: k })} /><Pick label="Purpose" value={item.purpose} options={[['production', 'Production'], ['ha', 'High availability'], ['dr', 'Recovery'], ['test', 'Test'], ['development', 'Development'], ['infrastructure', 'Infrastructure']]} onChange={(purpose) => set({ purpose })} />
      <ProductPick label="Operating system" value={item.osId as string} cats={['os', 'hypervisor']} onChange={(osId, _, level) => set({ osId, ...(level && { osVersion: level }) })} />{t('Level', 'osVersion', false, '7.4')}{t('Cores', 'cores', true)}{t('Memory, GB', 'memoryGB', true)}
      <Pick label="Storage" value={s0?.deviceId} blank="None" options={devices} onChange={(id) => set({ storage: id ? [{ via: 'npiv', ...s0, deviceId: id }, ...st.slice(1)] : [] })} />{s0 && <><Pick label="Reached by" value={s0.via} options={[['npiv', 'Virtual Fibre Channel'], ['vscsi', 'Virtual SCSI'], ['fc', 'Fibre Channel, direct'], ['iscsi', 'iSCSI'], ['nvme-of', 'NVMe over fabric'], ['nfs', 'NFS'], ['ficon', 'FICON'], ['internal', 'Internal drives'], ['cloud', 'Cloud storage']]} onChange={(via) => set({ storage: [{ ...s0, via }, ...st.slice(1)] })} /><Text label="Capacity, TB" number value={s0.usableTB} onChange={(usableTB) => set({ storage: [{ ...s0, usableTB }, ...st.slice(1)] })} /></>}</> }
  if (kind === 'workloads') { const m = item.members as { partitionId: string; tier: string }[]
    return <>{t('Name', 'name')}<ProductPick label="Product" value={item.productId as string} cats={SOFT} hint="Not in the library. Put it in the Name field instead." onChange={(productId) => set({ productId })} /><Pick label="If it stops" value={item.criticality} options={[['mission', 'The business stops'], ['business', 'Daily work suffers'], ['support', 'Few people notice']]} onChange={(criticality) => set({ criticality })} />{t('Data they can afford to lose, minutes', 'rpoTargetMin', true)}{t('Time it can be down, minutes', 'rtoTargetMin', true)}
      <fieldset className="span"><legend>Runs in</legend>{env.partitions.filter((p) => p.kind !== 'vios').map((p) => { const on = m.find((x) => x.partitionId === p.id); return <div key={p.id} className="member"><Tick label={p.name} value={on} onChange={(v) => { const next = v ? [...m, { partitionId: p.id, tier: 'all' }] : m.filter((x) => x.partitionId !== p.id); if (next.length) set({ members: next }) }} />{on && <select aria-label={`What ${p.name} does`} value={on.tier} onChange={(e) => set({ members: m.map((x) => (x.partitionId === p.id ? { ...x, tier: e.target.value } : x)) })}><option value="all">Everything</option><option value="web">Web</option><option value="app">Application</option><option value="db">Database</option></select>}</div> })}</fieldset></> }
  if (kind === 'links') return <><Pick label="From" value={item.a} options={devices} onChange={(a) => set({ a })} /><Pick label="To" value={item.b} options={devices} onChange={(b) => set({ b })} /><Pick label="Type" value={item.kind} options={[['fc', 'Fibre Channel'], ['ficon', 'FICON'], ['eth', 'Ethernet'], ['sas', 'SAS'], ['wan', 'Wide area network'], ['dark-fibre', 'Dark fiber'], ['internet', 'Internet'], ['coupling', 'Coupling link']]} onChange={(k) => set({ kind: k })} /><Pick label="Used for" value={item.purpose} options={[['san', 'Storage'], ['isl', 'Switch to switch'], ['lan', 'Local network'], ['mgmt', 'Management'], ['replication', 'Replication'], ['backup', 'Backup'], ['wan', 'Between sites'], ['cloud', 'Cloud']]} onChange={(purpose) => set({ purpose })} /><Pick label="Fabric" value={item.fabric} blank="Not a fabric" options={[['A', 'A'], ['B', 'B']]} onChange={(fabric) => set({ fabric })} />{t('Cables', 'count', true)}{t('Speed, Gb', 'speedGb', true)}{t('Distance, km', 'distanceKm', true)}{t('Round trip, ms', 'rttMs', true)}<Tick label="Encrypted" value={item.encrypted} onChange={(encrypted) => set({ encrypted })} /></>
  const scope = item.scope as { partitionIds: string[]; deviceIds: string[] }
  return <>{t('Name', 'name')}<Pick label="Type" value={item.kind} options={ProtectionKind.options.map((k) => [k, protectionName(k)])} onChange={(k) => set({ kind: k })} /><ProductPick label="Product" value={item.productId as string} hint="Not in the library. Put it in the Name field instead." onChange={(productId) => set({ productId })} /><Pick label="From" value={item.fromDeviceId} blank="Not stated" options={devices} onChange={(fromDeviceId) => set({ fromDeviceId })} /><Pick label="To machine" value={item.toDeviceId} blank="Not stated" options={devices} onChange={(toDeviceId) => set({ toDeviceId })} /><Pick label="To site" value={item.toSiteId} blank="Not stated" options={sites} onChange={(toSiteId) => set({ toSiteId })} />{t('Behind by, minutes', 'rpoMin', true)}{t('Runs every, minutes', 'everyMin', true)}{item.kind === 'backup-tape' && t('Tapes leave the building every, minutes', 'offsiteEveryMin', true, '1440 is daily')}{t('Kept for, days', 'retentionDays', true)}{t('Last tested', 'lastTested', false, 'Date, or never')}{t('That recovery took, minutes', 'testTookMin', true)}
    <Tick label="Cannot be altered or deleted" value={item.immutable} onChange={(immutable) => set({ immutable })} /><Tick label="Kept offline" value={item.offline} onChange={(offline) => set({ offline })} /><Tick label="Recovery is automated" value={item.automated ?? item.kind === 'cluster-ha'} onChange={(automated) => set({ automated })} />
    <fieldset className="span"><legend>Protects</legend>{env.partitions.map((p) => <Tick key={p.id} label={p.name} value={scope.partitionIds.includes(p.id)} onChange={(v) => set({ scope: { ...scope, partitionIds: v ? [...scope.partitionIds, p.id] : scope.partitionIds.filter((x) => x !== p.id) } })} />)}</fieldset></>
}

const title = (env: Environment, kind: Kind, x: Item) => (kind === 'links' ? `${env.devices.find((d) => d.id === x.a)?.name} to ${env.devices.find((d) => d.id === x.b)?.name}` : String(x.name))

export function Editor({ env }: { env: Environment }) {
  const { edit, undo, past } = useStore()
  const [kind, setKind] = useState<Kind>('devices'), [open, setOpen] = useState<string | null>(null), [q, setQ] = useState('')
  const list = (env[kind] as unknown as Item[]).filter((x) => title(env, kind, x).toLowerCase().includes(q.toLowerCase()))
  const noun = TABS.find((t) => t[0] === kind)![2]
  const make = () => { const r = add(env, kind); if (r) { edit(r.env); setOpen(r.id); setQ('') } }
  const possible = add(env, kind) !== null
  return <div className="editor">
    <div className="seg wrap" role="group" aria-label="What to edit">{TABS.map(([k, t]) => <button key={k} aria-pressed={k === kind} onClick={() => { setKind(k); setOpen(null); setQ('') }}>{t} <span className="num">{env[k].length}</span></button>)}</div>
    <div className="tags"><button className="btn main" onClick={make} disabled={!possible}>Add a {noun}</button><button className="btn" onClick={undo} disabled={!past.length}>Undo</button>{env[kind].length > 8 && <input className="input" style={{ width: 200 }} type="search" aria-label="Filter" placeholder="Filter" value={q} onChange={(e) => setQ(e.target.value)} />}{!possible && <span className="soft small">{{ partitions: 'Add a machine first.', workloads: 'Add a partition first.', links: 'Add two machines first.', protections: 'Add a machine first.', devices: 'Add a site first.', sites: '' }[kind]}</span>}</div>
    <ul className="items">{list.slice(0, 200).map((x) => <li key={x.id}>
      <button className="head" aria-expanded={open === x.id} onClick={() => setOpen(open === x.id ? null : x.id)}><b>{title(env, kind, x)}</b><span className="soft small">{kind === 'devices' ? catalog.product(x.productId as string)?.name ?? `${x.label ?? 'No product chosen'}${drawnByUs(x as unknown as Device) ? '' : ', model not known'}` : kind === 'partitions' ? `${catalog.nameOf(x.osId as string)} ${x.osVersion ?? ''}` : kind === 'protections' ? protectionName(x.kind as string) : ''}</span>{(x.assumed as unknown[]).length > 0 && <span className="tag assumed">Has assumptions</span>}</button>
      {open === x.id && <div className="form"><Form env={env} kind={kind} item={x} set={(c) => { const next = patch(env, kind, x.id, c), why = problem(kind, next[kind].find((y) => y.id === x.id)!); if (!why) edit(next); return why }} /><div className="span"><Assumed items={x.assumed as never} /></div><div className="span"><button className="btn danger compact" disabled={kind === 'sites' && env.sites.length === 1} onClick={() => { edit(remove(env, kind, x.id)); setOpen(null) }}>Remove this {noun}{['sites', 'devices'].includes(kind) && ' and everything on it'}</button></div></div>}
    </li>)}</ul>
    {list.length > 200 && <p className="soft small">Showing 200 of {list.length}. Filter to find the rest.</p>}
    {!list.length && <p className="soft">{q ? `Nothing matches “${q}”.` : `No ${TABS.find((t) => t[0] === kind)![1].toLowerCase()} yet.`}</p>}
  </div>
}
