import { useMemo, useState } from 'react'
import { catalog } from '@/catalog/browser'
import { drill, type Fault } from '@/engine/drills'
import type { DeviceState } from '@/scene/Machines'
import { LENSES } from '@/scene/palette'
import { Stage } from '@/scene/Stage'
import { duration, span } from '../bits'
import { racked, sceneOf, useProposal, useView, useWeakPoints } from '../derive'
import { WhichView } from '../WhichView'
import { useStore } from '../store'
import { spoken } from '../units'

/** One ransomware attack at a time, however long it hid. */
const same = (a: Fault, b: Fault) => (a.kind === 'ransomware' ? b.kind === 'ransomware' : JSON.stringify(a) === JSON.stringify(b))
const BASIS = { catalog: 'published figure', physics: 'line rate', typical: 'our typical range' } as const
/** A fabric or feed fault names one side of one site, 'dallas:A'. */
const sideOf = (id: string) => ({ site: id.includes(':') ? id.slice(0, id.lastIndexOf(':')) : null, side: id.slice(id.lastIndexOf(':') + 1) })
const WORD = { unaffected: ['good', 'Keeps running'], degraded: ['medium', 'Running, but exposed'], interrupted: ['high', 'Short stop'], down: ['critical', 'Stopped'] } as const

export function Break() {
  const view = useView(), env = racked(view), scene = sceneOf(view)
  const { faults: chosen, set, proposed, presenting, units } = useStore()
  const plan = useProposal()
  // Something broken in the proposal may not exist today. It comes back when the proposal does.
  const faults = useMemo(() => {
    const has = (list: { id: string }[], id: string) => list.some((x) => x.id === id)
    return chosen.filter((f) => f.kind === 'ransomware' || (f.kind === 'admin-error' ? has(env.partitions, f.partitionId) : f.kind === 'partition' ? has(env.partitions, f.id) : f.kind === 'device' ? has(env.devices, f.id) : f.kind === 'link' ? has(env.links, f.id) : has(env.sites, f.kind === 'site' ? f.id : sideOf(f.id).site ?? env.sites[0]!.id)))
  }, [chosen, env])
  const [days, setDays] = useState(21), struck = faults.find((f) => f.kind === 'ransomware'), dwell = struck?.dwellDays ?? days
  const result = useMemo(() => (faults.length ? spoken(drill(env, catalog, faults), units === 'us') : null), [env, faults, units])
  const device = (id: string) => env.devices.find((d) => d.id === id)
  const toggle = (f: Fault) => set({ faults: faults.some((x) => same(x, f)) ? chosen.filter((x) => !same(x, f)) : [...chosen, f] })
  const has = (f: Fault) => faults.some((x) => same(x, f))
  const nameOf = (f: Fault) => (f.kind === 'ransomware' ? 'Ransomware' : f.kind === 'admin-error' ? `Data deleted on ${env.partitions.find((p) => p.id === f.partitionId)?.name}` : f.kind === 'site' ? `${env.sites.find((s) => s.id === f.id)?.name} is lost` : f.kind === 'fabric' ? `Fabric ${sideOf(f.id).side} is down` : f.kind === 'power-feed' ? 'One power feed is lost' : f.kind === 'partition' ? `${env.partitions.find((p) => p.id === f.id)?.name} stops` : f.kind === 'device' ? `${device(f.id)?.name} fails` : 'A cable is cut')
  const inFabric = (f: Fault, link: { a: string; b: string; fabric?: string } | undefined) => {
    if (f.kind !== 'fabric' || !link) return false
    const { site, side } = sideOf(f.id)
    return link.fabric === side && (!site || [link.a, link.b].some((id) => device(id)?.siteId === site))
  }
  const partition = (id: string) => env.partitions.find((p) => p.id === id)?.name ?? id
  const cyber = faults.some((f) => f.kind === 'ransomware' || f.kind === 'admin-error')
  const states = useMemo(() => {
    const m = new Map<string, DeviceState>()
    for (const f of faults) {
      if (f.kind === 'device') m.set(f.id, 'failed')
      if (f.kind === 'fabric') for (const l of env.links) if (inFabric(f, l)) for (const e of [l.a, l.b]) if (/^san-/.test(catalog.product(device(e)?.productId)?.category ?? '')) m.set(e, 'failed')
    }
    for (const w of result?.workloads ?? []) if (w.status !== 'unaffected') for (const p of env.partitions.filter((x) => env.workloads.find((y) => y.id === w.workloadId)?.members.some((q) => q.partitionId === x.id))) for (const id of [p.deviceId, ...(cyber ? p.storage.map((s) => s.deviceId) : [])]) if (!m.has(id)) m.set(id, w.status === 'degraded' ? 'affected' : cyber || w.status === 'down' ? 'failed' : 'affected')
    return m
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [faults, result, env])
  const dark = useMemo(() => new Set(faults.flatMap((f) => (f.kind === 'site' ? [f.id] : []))), [faults])
  const dead = useMemo(() => new Set(scene.cables.filter((c) => [c.fromDeviceId, c.toDeviceId].some((id) => faults.some((f) => f.kind === 'device' && f.id === id) || dark.has(device(id)?.siteId ?? '')) || faults.some((f) => (f.kind === 'link' && f.id === c.linkId) || inFabric(f, env.links.find((l) => l.id === c.linkId)))).map((c) => c.id)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scene, faults, dark, env])
  const points = useWeakPoints(env), weak = points ?? []
  const main = env.sites.find((s) => s.role === 'production') ?? env.sites[0]!
  const fabrics = [...new Set(env.links.flatMap((l) => (l.fabric && device(l.a)?.siteId === main.id ? [l.fabric] : [])))].sort()
  const hit = result?.workloads.filter((w) => w.status === 'down' || w.status === 'interrupted').length ?? 0, all = result?.workloads.length ?? 0
  const every = all === 1 ? 'The application' : all === 2 ? 'Both applications' : `All ${all} applications`, s = all === 1 ? 's' : ''
  const verdict = !all ? 'No applications are recorded' : !hit ? (result!.workloads.some((w) => w.mayStop) ? `${every} may stop. It depends on something nobody recorded` : `${every} keep${s} running${result!.workloads.some((w) => w.status === 'degraded') ? ', with less protection' : ''}`) : hit === all ? `${every} stop${s}` : `${hit} of ${all} applications ${hit === 1 ? 'stops' : 'stop'}`
  const press = (f: Fault, title: string, note: string) => <button key={title} className="rowbtn" aria-current={has(f)} onClick={() => toggle(f)}><b>{title}</b><span className="soft small">{note}</span></button>
  const maxAt = Math.max(1, ...(result?.timeline.map((t) => t.atMin) ?? []))
  return (
    <div className={presenting ? 'work no-left' : 'work'}>
      {!presenting && <aside className="side left pad"><div className="stack">
        <section><h2>Break something</h2><p className="soft small">Choose below, or click any machine in the room.</p></section>
        <div style={{ display: 'grid', gap: 7 }}>
          {press({ kind: 'site', id: main.id }, `Lose ${main.name}`, 'Fire, flood, or a long power cut')}
          {fabrics.map((x) => press({ kind: 'fabric', id: `${main.id}:${x}` }, `Lose fabric ${x}`, fabrics.length > 1 ? `One half of the storage network in ${main.name}` : `The whole storage network in ${main.name}`))}
          {press({ kind: 'power-feed', id: `${main.id}:A` }, main.powerFeeds === 1 ? 'Lose the power feed' : 'Lose one power feed', main.powerFeeds === 1 ? `The only one into ${main.name}` : `Half the power into ${main.name}`)}
          {press({ kind: 'ransomware', dwellDays: dwell }, 'Ransomware', `Hidden for ${dwell} days before it struck`)}
          {env.workloads[0] && press({ kind: 'admin-error', partitionId: (env.workloads[0].members.find((m) => m.tier === 'db') ?? env.workloads[0].members[0]!).partitionId }, 'Someone deletes the wrong library', `On ${env.partitions.find((p) => p.id === (env.workloads[0]!.members.find((m) => m.tier === 'db') ?? env.workloads[0]!.members[0]!).partitionId)?.name}`)}
        </div>
        <label className="field">Days the attacker was hidden<input type="range" min={1} max={120} value={dwell} onChange={(e) => { const d = Number(e.target.value); setDays(d); if (struck) set({ faults: chosen.map((f) => (f.kind === 'ransomware' ? { ...f, dwellDays: d } : f)) }) }} /><span className="num">{dwell} days</span></label>
        <label className="field">Any machine<select value="" onChange={(e) => e.target.value && toggle({ kind: 'device', id: e.target.value })}><option value="">Choose one to break</option>{env.devices.filter((d) => !has({ kind: 'device', id: d.id })).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
        {!points && <p className="soft small" role="status">Trying out the failure of each machine, one by one, to find the weak points.</p>}
        {weak.length > 0 && <section><h3>One failure away</h3><p className="soft small">Each of these, alone, stops an application.</p><div style={{ display: 'grid', gap: 6 }}>{weak.filter((w) => w.kind === 'device').slice(0, 12).map((w) => <button key={w.id} className="rowbtn" aria-current={has({ kind: 'device', id: w.id })} onClick={() => toggle({ kind: 'device', id: w.id })}><b>{device(w.id)?.name}</b><span className="soft small">Stops {w.workloads.map((x) => env.workloads.find((y) => y.id === x)?.name ?? x).join(', ')}</span></button>)}</div></section>}
      </div></aside>}
      <div className="stage">
        <Stage scene={scene} focus={{ kind: 'all' }} side="front" selected={null} opened={null} part={null} kinds={LENSES[0].kinds} darkSites={dark} states={states} deadCables={dead} onDevice={(id) => toggle({ kind: 'device', id })} />
        <div className="over tl">
          <WhichView />
          {faults.map((f) => <button key={JSON.stringify(f)} className="btn danger" onClick={() => toggle(f)} title="Put it back">{nameOf(f)}, undo</button>)}
          {faults.length > 1 && <button className="btn" onClick={() => set({ faults: [] })}>Put everything back</button>}
        </div>
      </div>
      <aside className="side right pad" aria-live="polite">
        {!result ? <div className="stack"><section><h2>Nothing is broken yet</h2><p>When something fails, this side shows which applications stop, what brings them back, how long that takes, and how much work is lost.</p></section></div>
          : <div className="stack"><section><h2>{verdict}</h2><p>{result.headline}</p></section>
            {result.workloads.map((w) => { const name = env.workloads.find((x) => x.id === w.workloadId)?.name, [tone, word] = WORD[w.status]; return <section key={w.workloadId} className="impact">
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}><h3>{name}</h3><span className={`tag ${tone}`}>{word}</span></div>
              <p>{w.cause}{w.dependsOn && !w.dependsOn.split('; ').every((x) => w.cause.includes(x.replace(/\.$/, ''))) && ` ${w.dependsOn.replace(/\.$/, '')}.`}</p>
              {w.mayStop && <p><b>{w.mayStop}</b></p>}
              {w.usersCutOff && <p><b>{w.usersCutOff === 'all' ? 'It runs, but nobody can reach it.' : 'People outside this building cannot reach it.'}</b></p>}
              {w.lostRedundancy.length > 0 && <ul className="points bad">{w.lostRedundancy.map((x) => <li key={x}>{x}</li>)}</ul>}
              {w.recovery && <>
                <dl className="big"><div><dt>Back in</dt><dd className={w.meetsRto === false ? 'miss' : undefined}>{w.recovery.rtoMin ? <>{span(w.recovery.rtoMin)}{(w.recovery.fits === false || !w.recovery.complete || w.recovery.atLeast) && <small>or longer</small>}</> : 'Unknown'}</dd></div><div><dt>Work lost</dt><dd className={w.meetsRpo === false ? 'miss' : undefined}>{w.recovery.rpoMin ? span(w.recovery.rpoMin) : 'Unknown'}</dd></div></dl>
                {(w.meetsRto === false || w.meetsRpo === false) && <p className="small" style={{ color: 'var(--critical)' }}>{w.meetsRto === false ? (w.meetsRpo === false ? 'Slower, and more work lost, than the business said it can accept.' : 'Slower than the business said it can accept.') : 'More work lost than the business said it can accept.'}</p>}
                {w.recovery.quicker && <p className="small"><b>If {w.recovery.quicker.when.replace(/\.$/, '')}</b>, it is back in {span(w.recovery.quicker.rtoMin)}, with {w.recovery.quicker.rpoMin.max ? `up to ${duration(w.recovery.quicker.rpoMin.max)} of work lost` : 'no work lost'}, through {w.recovery.quicker.via}.</p>}
                {w.recovery.unproven && <p><span className="tag high">{w.recovery.tested ? 'Only partly proven by a test' : 'No test on record'}</span></p>}
                {w.recovery.gaps.length > 0 && <ul className="points bad">{w.recovery.gaps.map((x) => <li key={x}>{x}</li>)}</ul>}
                {w.recovery.needs.length > 0 && <><h4>What we need to know to answer this</h4><ul className="points">{w.recovery.needs.map((x) => <li key={x}>{x}</li>)}</ul></>}
                <details open={result.workloads.length < 3}><summary>Recovery: {w.recovery.via}</summary><ol className="steps small">{w.recovery.steps.map((s, i) => <li key={i}><h4>{s.title}</h4><p className="soft"><span className="num">{span(s.minutes)}</span>, {BASIS[s.basis]}{s.detail && `. ${s.detail}`}</p></li>)}</ol>
                  {w.recovery.also.length > 0 && <p className="small">Recovered alongside: {w.recovery.also.map((x) => `${partition(x.partitionId)}, ${x.via}${x.rtoMin ? `, ${span(x.rtoMin)}` : ''}`).join('; ')}.</p>}
                  {w.recovery.assumptions.length > 0 && <><h4>What we assumed</h4><ul className="points small">{w.recovery.assumptions.map((x) => <li key={x}>{x}</li>)}</ul></>}</details></>}
              {w.status === 'down' && !w.recovery && <p><b>Nothing we were told about brings it back.</b></p>}
              {w.repair && <p className="small">{w.repair}</p>}
              {w.ruledOut.length > 0 && <details><summary>Why {w.ruledOut.length === 1 ? 'one other protection does' : `${w.ruledOut.length} other protections do`} not help</summary><ul className="points small">{w.ruledOut.map((x) => <li key={x.protectionId}><b>{x.name}.</b> {x.why}</li>)}</ul></details>}
            </section> })}
            {plan.used.length > 0 && !proposed && <button className="btn main" onClick={() => set({ proposed: true })}>Run this again with the proposed changes</button>}
          </div>}
      </aside>
      {result && result.timeline.length > 0 && <div className="strip"><ol className="clockline">{result.timeline.map((t, i) => <li key={i} className={t.tone} style={{ flexGrow: 1 + (Math.log10(1 + t.atMin) / Math.log10(1 + maxAt)) }}><span className="num">{t.atMin === 0 ? 'Now' : `+ ${duration(t.atMin)}`}</span><b>{t.title}</b><small>{t.detail}</small></li>)}</ol></div>}
    </div>
  )
}
