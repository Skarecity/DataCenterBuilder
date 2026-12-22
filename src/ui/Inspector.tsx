import { catalog } from '@/catalog/browser'
import { siteOf, type Device, type Environment } from '@/model/environment'
import { Assumed, Points, Section, kilos, span, when } from './bits'
import { AddOns, ComponentCard, Lifecycle, PhysicalFacts, Ref, Status, Versions } from './ProductPage'
import { facilitiesOf, sceneOf, useIssues, useWeakPoint, useWeakPoints } from './derive'
import { useStore, type Selection } from './store'
import { versionOf } from '@/engine/findings/lifecycle'
import { protectionsFor } from '@/engine/drills-protection'
import { connection } from '@/engine/connect'
import { distance, inFeet } from './units'

const PROTECTION: Record<string, string> = {
  'active-active': 'Both arrays live', 'sync-mirror': 'Synchronous mirror', 'async-mirror': 'Asynchronous mirror', 'logical-replication': 'Logical replication',
  'db-replication': 'Database replication', 'db-active-active': 'Two live databases', 'host-mirror': 'Host mirroring', 'cluster-ha': 'Failover cluster', 'restart-ha': 'Restart on another server',
  snapshot: 'Snapshot', 'immutable-snapshot': 'Immutable snapshot', 'backup-disk': 'Backup to disk', 'backup-vtl': 'Backup to virtual tape', 'backup-tape': 'Backup to tape', 'backup-cloud': 'Backup to cloud', vault: 'Isolated vault',
}
export const protectionName = (k: string) => PROTECTION[k] ?? k
const num = (n?: number) => n?.toLocaleString('en-US')

function Findings({ env, ids }: { env: Environment; ids: string[] }) {
  const { go, set } = useStore.getState()
  const all = useIssues(env)
  if (!all) return <p className="soft small" role="status">Looking for what stands out here. With this many machines that takes a moment.</p>
  const list = all.filter((f) => f.evidence.some((e) => ids.includes(e.id)))
  if (!list.length) return null
  return <Section title="What stands out"><div style={{ display: 'grid', gap: 7 }}>{list.map((f) => <button key={f.id} className="rowbtn" onClick={() => { set({ finding: f.id }); go('improve') }}><span><span className={`tag ${f.severity}`}>{f.severity[0]!.toUpperCase() + f.severity.slice(1)}</span></span><b>{f.title}</b></button>)}</div></Section>
}

function DeviceView({ env, d }: { env: Environment; d: Device }) {
  const { opened, part, open, select } = useStore()
  const p = catalog.product(d.productId)
  const parts = env.partitions.filter((x) => x.deviceId === d.id)
  const users = env.partitions.filter((x) => x.storage.some((s) => s.deviceId === d.id))
  const links = env.links.filter((l) => l.a === d.id || l.b === d.id)
  const other = (l: (typeof links)[number]) => env.devices.find((x) => x.id === (l.a === d.id ? l.b : l.a))
  const c = d.config
  const rows: [string, string | undefined][] = [
    ['Processor cores', c.coresInstalled ? `${num(c.coresInstalled)}${c.coresActive ? `, ${num(c.coresActive)} active` : ''}` : undefined], ['Memory', c.memoryGB ? `${num(c.memoryGB)} GB` : undefined],
    ['Usable capacity', c.usableTB ? `${num(c.usableTB)} TB${c.usedTB ? `, ${Math.round((c.usedTB / c.usableTB) * 100)}% full` : ''}` : undefined], ['Drives', num(c.drives ?? c.drivesInstalled)],
    ['Firmware', c.firmware], ['Machine type', c.machineType], ['Position', env.racks.find((r) => r.id === d.rackId)?.name], ['Notes', c.notes],
  ]
  const weak = useWeakPoint(env, d.id)
  const chosen = part && p?.components.filter((x) => x.kind === part.component)
  return <div className="stack">
    <section>
      <h2>{d.name}</h2>
      <p className="soft">{p ? p.name : d.label ?? 'Model not known'} {p && <Status p={p} />}</p>
      {p ? <p>{p.oneLiner}</p> : <p>This was in the inventory, but it does not match anything in the library, so it is drawn as a plain box. Pick the right product in Build to fill it in.</p>}
      <div className="tags" style={{ marginTop: 4 }}>
        <button className="btn main" onClick={() => open(opened === d.id ? null : d.id)}>{opened === d.id ? 'Close the machine' : 'Open the machine'}</button>
        {p && <button className="btn" onClick={() => useStore.getState().lookUp(p.id)}>Full specification</button>}
      </div>
    </section>
    {part && <section>{chosen?.length ? chosen.map((x) => <ComponentCard key={x.id} c={x} owner={p!.id} current />) : <div className="part current"><h4>{part.label}</h4><p>The library has no notes on this part for this machine.</p></div>}</section>}
    {weak && <section><h3>If this fails</h3><p>{weak.why}</p></section>}
    <Findings env={env} ids={[d.id, ...parts.map((x) => x.id)]} />
    {rows.some(([, v]) => v) && <Section title="As installed"><dl className="facts">{rows.filter(([, v]) => v).map(([k, v]) => [<dt key={k}>{k}</dt>, <dd key={`${k}v`} className="num">{v}</dd>])}</dl></Section>}
    {parts.length > 0 && <Section title="Running on it"><div style={{ display: 'grid', gap: 6 }}>{parts.map((x) => <button key={x.id} className="rowbtn" onClick={() => select({ kind: 'partition', id: x.id })}><b>{x.name}</b><span className="soft small">{catalog.nameOf(x.osId)}{x.osVersion && ` ${x.osVersion}`}{x.cores && `, ${x.cores} ${x.cores === 1 ? 'core' : 'cores'}`}{x.memoryGB && `, ${num(x.memoryGB)} GB`}</span></button>)}</div></Section>}
    {users.length > 0 && <Section title="Keeps data for"><p>{users.map((x, i) => <span key={x.id}>{i > 0 && ', '}<button className="linkish" onClick={() => select({ kind: 'partition', id: x.id })}>{x.name}</button></span>)}</p></Section>}
    {links.length > 0 && <Section title="Connected to"><ul className="points">{links.map((l) => <li key={l.id}><button className="linkish" onClick={() => select({ kind: 'device', id: l.a === d.id ? l.b : l.a })}>{other(l)?.name}</button><small>{l.count} x {l.speedGb ? `${l.speedGb} Gb ` : ''}{l.kind === 'fc' ? 'Fibre Channel' : l.kind === 'eth' ? 'Ethernet' : l.kind}{l.fabric && `, fabric ${l.fabric}`}{l.assumed.length > 0 && ', assumed'}</small></li>)}</ul></Section>}
    {p && !opened && p.components.length > 0 && <details><summary>What is inside</summary>{p.components.map((x) => <ComponentCard key={x.id} c={x} owner={p.id} />)}</details>}
    {p && <><Section title="Where it is strong"><Points items={p.strengths.slice(0, 4)} owner={p.id} tone="good" /></Section><Section title="Where it falls short"><Points items={p.limits} owner={p.id} tone="bad" /></Section><AddOns p={p} /><PhysicalFacts p={p} /><Lifecycle p={p} /></>}
    <Assumed items={d.assumed} />
    {d.origin && <p className="soft small">Read from: “{d.origin}”</p>}
  </div>
}

function PartitionView({ env, id }: { env: Environment; id: string }) {
  const { select, go, setJourney } = useStore.getState()
  const p = env.partitions.find((x) => x.id === id)
  if (!p) return null
  const os = catalog.product(p.osId), known = versionOf(os, p.osVersion), level = known?.v
  const host = env.devices.find((d) => d.id === p.deviceId)
  const work = env.workloads.filter((w) => w.members.some((m) => m.partitionId === id))
  const guard = protectionsFor(env, p)
  return <div className="stack">
    <section><h2>{p.name}</h2><p className="soft">{p.kind === 'vios' ? 'Virtual I/O Server' : p.kind === 'lpar' ? 'Logical partition' : p.kind === 'vm' ? 'Virtual machine' : p.kind === 'cloud-instance' ? 'Cloud instance' : p.kind} on <button className="linkish" onClick={() => host && select({ kind: 'device', id: host.id })}>{host?.name}</button>, {p.purpose}</p></section>
    <Findings env={env} ids={[p.id]} />
    <Section title="Set up as"><dl className="facts">
      <dt>Operating system</dt><dd>{p.osId ? <Ref id={p.osId} /> : 'Not stated'} {p.osVersion}</dd>
      {level && <><dt>Support ends</dt><dd>{when(level.endOfSupport) || 'Not announced'}{!known!.exact && level.endOfSupport && ' at the latest, depending on the level'}{level.endOfExtendedSupport && `, paid extension to ${when(level.endOfExtendedSupport)}`}</dd></>}
      {p.cores != null && <><dt>Processor</dt><dd>{p.cores} {p.cores === 1 ? 'core' : 'cores'}{p.mode && `, ${p.mode}`}{p.virtualProcessors && `, ${p.virtualProcessors} virtual`}</dd></>}
      {p.memoryGB != null && <><dt>Memory</dt><dd>{num(p.memoryGB)} GB</dd></>}
      {p.storage.map((s) => [<dt key={s.deviceId}>Storage</dt>, <dd key={`${s.deviceId}v`}>{s.usableTB ? `${num(s.usableTB)} TB on ` : ''}<button className="linkish" onClick={() => select({ kind: 'device', id: s.deviceId })}>{env.devices.find((d) => d.id === s.deviceId)?.name}</button> {({ npiv: 'through virtual Fibre Channel', vscsi: 'through virtual SCSI', fc: 'over Fibre Channel', iscsi: 'over iSCSI', internal: 'on internal drives' } as Record<string, string>)[s.via] ?? `over ${s.via}`}</dd>])}
    </dl></Section>
    {level && <Section title={`What ${os!.name} ${level.version} gives and lacks`}><Versions p={{ ...os!, versions: [level] }} /></Section>}
    <Section title="Protected by">{guard.length ? <ul className="points">{guard.map((g) => <li key={g.id}>{g.name}<small>{protectionName(g.kind)}{g.rpoMin != null && (g.rpoMin ? `, up to ${span({ min: g.rpoMin, max: g.rpoMin })} behind` : ', no data lost')}{g.everyMin && `, every ${span({ min: g.everyMin, max: g.everyMin })}`}{g.lastTested === 'never' && ', never tested'}</small></li>)}</ul> : <p>Nothing we were told about.</p>}</Section>
    {work.length > 0 && <Section title="Part of">{work.map((w) => <div key={w.id} style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}><button className="linkish" onClick={() => select({ kind: 'workload', id: w.id })}>{w.name}</button><button className="btn compact" onClick={() => { setJourney({ workloadId: w.id, kind: null, hop: 0 }); go('follow') }}>Follow its data</button></div>)}</Section>}
    <Assumed items={p.assumed} />
    {p.origin && <p className="soft small">Read from: “{p.origin}”</p>}
  </div>
}

function SiteView({ env, id }: { env: Environment; id: string }) {
  const us = useStore((s) => s.units === 'us')
  const s = env.sites.find((x) => x.id === id), f = facilitiesOf(env).find((x) => x.siteId === id)
  if (!s) return null
  const weak = (useWeakPoints(env) ?? []).filter((w) => w.kind !== 'site' && (w.id === id || siteOf(env, w.id)?.id === id))
  return <div className="stack">
    <section><h2>{s.name}</h2><p className="soft">{s.kind === 'cloud' ? `${catalog.nameOf(s.providerId)}${s.region ? `, ${s.region}` : ''}` : s.location ?? { own: 'Client-owned room', colo: 'Colocation space' }[s.kind]}{s.distanceKm ? `, ${distance(s.distanceKm, us)} from production` : ''}</p></section>
    <Findings env={env} ids={[id]} />
    {f && s.kind !== 'cloud' && <Section title="The room"><dl className="facts">
      <dt>Rack space used</dt><dd className="num">{f.rackUnitsUsed} of {f.rackUnitsTotal}U</dd>
      <dt>Power</dt><dd className="num">{f.unknownPower.length > 0 && 'At least '}{(f.watts / 1000).toFixed(1)} kW</dd>
      <dt>Heat</dt><dd className="num">{Math.round(f.btuPerHour).toLocaleString('en-US')} BTU per hour</dd>
      <dt>Weight</dt><dd className="num">{f.unknownWeight.length > 0 && 'At least '}{kilos(f.kg, us)}</dd>
      <dt>Power feeds</dt><dd>{s.powerFeeds}{s.ups && ', with UPS'}{s.generator && ' and generator'}</dd></dl>
      {f.unknownPower.length > 0 && <p className="soft small">No published power figure for {f.unknownPower.join(', ')}, so the totals leave {f.unknownPower.length === 1 ? 'it' : 'them'} out.</p>}
      {f.racks.flatMap((r) => r.warnings.map((w) => <p key={r.rackId + w} className="small"><span className="tag high">{env.racks.find((x) => x.id === r.rackId)?.name ?? 'Rack'}</span> {w}</p>))}
    </Section>}
    {weak.length > 0 && <Section title="One failure away"><ul className="points bad">{weak.map((w) => <li key={w.id}>{w.why}</li>)}</ul></Section>}
    <Assumed items={s.assumed} />
  </div>
}

function LinkView({ env, id }: { env: Environment; id: string }) {
  const { select } = useStore.getState(), us = useStore((s) => s.units === 'us')
  const l = env.links.find((x) => x.id === id)
  if (!l) return null
  const name = (d: string) => <button className="linkish" onClick={() => select({ kind: 'device', id: d })}>{env.devices.find((x) => x.id === d)?.name}</button>
  const c = connection(env, catalog, l, sceneOf(env).cables.find((x) => x.linkId === id)?.lengthM)
  const about = l.kind === 'fc' ? 'dual-fabric' : l.kind === 'ficon' ? 'ficon-channel-subsystem' : l.purpose === 'replication' ? 'sync-vs-async' : l.kind === 'dark-fibre' ? 'dwdm' : l.purpose === 'cloud' ? 'cloud-connectivity' : l.kind === 'wan' || l.kind === 'internet' ? 'latency-vs-bandwidth' : l.kind === 'coupling' ? 'parallel-sysplex' : l.purpose === 'mgmt' ? 'out-of-band-management' : l.kind === 'eth' ? 'link-aggregation-mlag' : ''
  return <div className="stack"><section><h2>{l.fabric ? `Fabric ${l.fabric} connection` : l.purpose === 'replication' ? 'Replication link' : 'Connection'}</h2><p>{name(l.a)} to {name(l.b)}</p></section>
    <dl className="facts"><dt>Cables</dt><dd>{l.count}</dd><dt>Type</dt><dd>{{ fc: 'Fibre Channel', eth: 'Ethernet', ficon: 'FICON', sas: 'SAS', wan: 'Wide area network', 'dark-fibre': 'Dark fiber', internet: 'Internet', coupling: 'Coupling link' }[l.kind]}</dd>{l.speedGb ? <><dt>Speed</dt><dd>{l.speedGb} Gb each</dd></> : c.shared.length > 0 && <><dt>Speed</dt><dd>{c.speed ? `Not stated. Left to themselves, the two would settle on the fastest they share, up to ${c.speed} Gb` : 'Not stated. The adapters and the switch ports decide it'}</dd></>}{c.shared.length > 0 && <><dt>Both ends offer</dt><dd>{c.shared.join(', ')} Gb</dd></>}{c.cable && <><dt>Optics and cable</dt><dd>{us ? inFeet(c.cable) : c.cable}</dd></>}{l.distanceKm != null && <><dt>Distance</dt><dd>{distance(l.distanceKm, us)}</dd></>}{l.rttMs != null && <><dt>Round trip</dt><dd>{l.rttMs} ms</dd></>}<dt>Encrypted</dt><dd>{l.encrypted == null ? 'Not stated' : l.encrypted ? 'Yes' : 'No'}</dd></dl>
    {c.problems.map((x) => <p key={x}><span className="tag high">Check</span> {us ? inFeet(x) : x}</p>)}
    {catalog.concepts.has(about) && <section><h3>Why it is built this way</h3><p>{catalog.concepts.get(about)!.why}</p><p><Ref id={about}>How it works</Ref></p></section>}
    <Assumed items={l.assumed} /></div>
}

function RackView({ env, id }: { env: Environment; id: string }) {
  const { select } = useStore.getState(), us = useStore((s) => s.units === 'us')
  const r = env.racks.find((x) => x.id === id), site = facilitiesOf(env).find((x) => x.racks.some((y) => y.rackId === id)), f = site?.racks.find((x) => x.rackId === id)
  const some = (unknown?: string[]) => (env.devices.some((d) => d.rackId === id && unknown?.includes(d.name)) ? 'at least ' : '')
  if (!r) return null
  const list = env.devices.filter((d) => d.rackId === id).sort((a, b) => (b.u ?? 0) - (a.u ?? 0))
  return <div className="stack"><section><h2>{r.name}</h2>{f && <p className="soft num">{f.units} of {r.units}U used, {some(site?.unknownPower)}{(f.watts / 1000).toFixed(1)} kW, {some(site?.unknownWeight)}{kilos(f.kg, us)} of equipment</p>}</section>
    {f?.warnings.map((w) => <p key={w}><span className="tag high">Check</span> {w}</p>)}
    <Findings env={env} ids={[id]} />
    <div style={{ display: 'grid', gap: 6 }}>{list.map((d) => <button key={d.id} className="rowbtn" onClick={() => select({ kind: 'device', id: d.id })}><b>{d.name}</b><span className="soft small">{d.u && `U${d.u}. `}{catalog.product(d.productId)?.name ?? d.label ?? 'Model not known'}</span></button>)}</div><Assumed items={r.assumed} /></div>
}

function WorkloadView({ env, id }: { env: Environment; id: string }) {
  const { select, go, setJourney } = useStore.getState()
  const w = env.workloads.find((x) => x.id === id)
  if (!w) return null
  const p = catalog.product(w.productId)
  return <div className="stack"><section><h2>{w.name}</h2><p className="soft">{{ mission: 'The business stops without it', business: 'Important to daily work', support: 'Supporting system' }[w.criticality]}</p>{p && <p>{p.oneLiner} <Ref id={p.id}>Read more</Ref></p>}<div className="tags"><button className="btn main" onClick={() => { setJourney({ workloadId: id, kind: null, hop: 0 }); go('follow') }}>Follow its data</button></div></section>
    <Findings env={env} ids={[id]} />
    <Section title="Made of"><div style={{ display: 'grid', gap: 6 }}>{w.members.map((m) => { const x = env.partitions.find((y) => y.id === m.partitionId); return <button key={m.partitionId} className="rowbtn" onClick={() => select({ kind: 'partition', id: m.partitionId })}><b>{x?.name}</b><span className="soft small">{{ web: 'Web tier', app: 'Application tier', db: 'Database tier', all: 'Everything in one place' }[m.tier]}, on {env.devices.find((d) => d.id === x?.deviceId)?.name}</span></button> })}</div></Section>
    <Section title="What the business expects"><dl className="facts"><dt>Data it can afford to lose</dt><dd>{w.rpoTargetMin == null ? 'Not stated' : span({ min: w.rpoTargetMin, max: w.rpoTargetMin })}</dd><dt>Time it can be down</dt><dd>{w.rtoTargetMin == null ? 'Not stated' : span({ min: w.rtoTargetMin, max: w.rtoTargetMin })}</dd></dl></Section>
    <Assumed items={w.assumed} /></div>
}

export function Inspector({ env, selection }: { env: Environment; selection: Selection | null }) {
  if (!selection) return <div className="stack"><section><h2>{env.name}</h2><p className="soft">{env.sites.length} {env.sites.length === 1 ? 'site' : 'sites'}, {env.devices.length} machines, {env.partitions.length} partitions and virtual machines, {env.workloads.length} {env.workloads.length === 1 ? 'application' : 'applications'}</p><p>Choose a room, a rack or a machine. Machines open up to show what is inside.</p></section>
    {env.workloads.length > 0 && <Section title="Applications"><div style={{ display: 'grid', gap: 6 }}>{env.workloads.map((w) => <button key={w.id} className="rowbtn" onClick={() => useStore.getState().select({ kind: 'workload', id: w.id })}><b>{w.name}</b></button>)}</div></Section>}</div>
  const d = selection.kind === 'device' ? env.devices.find((x) => x.id === selection.id) : undefined
  if (d) return <DeviceView env={env} d={d} />
  if (selection.kind === 'partition') return <PartitionView env={env} id={selection.id} />
  if (selection.kind === 'site') return <SiteView env={env} id={selection.id} />
  if (selection.kind === 'rack') return <RackView env={env} id={selection.id} />
  if (selection.kind === 'link') return <LinkView env={env} id={selection.id} />
  if (selection.kind === 'workload') return <WorkloadView env={env} id={selection.id} />
  return null
}
