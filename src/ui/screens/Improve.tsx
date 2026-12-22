import { useMemo } from 'react'
import { CAPABILITIES } from '@/catalog/registry'
import type { Finding, Option } from '@/engine/advice'
import type { DrillResult } from '@/engine/drills'
import type { DeviceState } from '@/scene/Machines'
import { LENSES } from '@/scene/palette'
import { Stage } from '@/scene/Stage'
import { Cite, Section, span } from '../bits'
import { Ref } from '../ProductPage'
import { findingsOf, optionsOf, racked, sceneOf, useComparison, useProposal, useView } from '../derive'
import { useStore } from '../store'

export const SEVERITY: Record<Finding['severity'], string> = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low', strength: 'Strength' }
const EFFORT = { days: 'Days of work', weeks: 'Weeks of work', months: 'Months of work' }
const evidenceKind = (k: string) => (k === 'protection' ? null : k as 'device')

/** The worst answer across applications: what an executive hears. */
export function worst(r: DrillResult) {
  const hit = r.workloads.filter((w) => w.status !== 'unaffected' && w.status !== 'degraded')
  if (!hit.length) return { stopped: 0, rto: null, rpo: null, lost: false }
  const max = (f: (w: (typeof hit)[number]) => { min: number; max: number } | null | undefined) => hit.map(f).filter((x) => !!x).sort((a, b) => b!.max - a!.max)[0] ?? null
  return { stopped: hit.length, rto: max((w) => w.recovery?.rtoMin), rpo: max((w) => w.recovery?.rpoMin), lost: hit.some((w) => w.status === 'down' && !w.recovery) }
}
const say = (r: DrillResult, of: 'rto' | 'rpo') => { const w = worst(r); return !w.stopped ? 'No stop' : w.lost && of === 'rto' ? 'No way back' : w[of] ? span(w[of]) : 'Not known' }

export function DrillTable() {
  const c = useComparison(), any = useProposal().used.length > 0
  return <div className="scroll"><table className="table compare"><thead><tr><th>If this happens</th><th>Back in</th>{any && <th>With changes</th>}<th>Work lost</th>{any && <th>With changes</th>}</tr></thead><tbody>{c.drills.map((d) => <tr key={d.label}><td>{d.label}</td><td className="num">{say(d.before, 'rto')}</td>{any && <td className="num now">{say(d.after, 'rto')}</td>}<td className="num">{say(d.before, 'rpo')}</td>{any && <td className="num now">{say(d.after, 'rpo')}</td>}</tr>)}</tbody></table></div>
}

function OptionCard({ o, on, findings }: { o: Option; on: boolean; findings: Finding[] }) {
  const toggle = useStore((s) => s.toggleOption), all = optionsOf(useStore((s) => s.env)!)
  return <article className={on ? 'option on' : 'option'}>
    <h3>{o.title}</h3><p>{o.pitch}</p>
    <div className="tags"><span className="tag">{EFFORT[o.effort]}</span>{on && <span className="tag aqua">In the proposal</span>}</div>
    <div><h4>What changes</h4><ul className="points good">{o.gains.map((g) => <li key={g}>{g}</li>)}</ul></div>
    <div><h4>What it costs you</h4><ul className="points bad">{o.tradeoffs.map((g) => <li key={g}>{g}</li>)}</ul></div>
    <p className="small"><b>While it goes in:</b> {o.disruption}</p>
    {o.prerequisites.length > 0 && <div><h4>Has to be true first</h4><ul className="prereq">{o.prerequisites.map((p) => <li key={p.text}><span className={`tag ${p.met === true ? 'good' : p.met === false ? 'critical' : 'medium'}`}>{p.met === true ? 'Yes' : p.met === false ? 'Not yet' : 'Ask'}</span>{p.text}</li>)}</ul></div>}
    {o.closes.length > 1 && <p className="small"><b>Also settles:</b> {o.closes.map((id) => findings.find((f) => f.id === id)?.title).filter(Boolean).join('; ')}.</p>}
    {o.alternatives.length > 0 && <p className="small"><b>Other ways:</b> {o.alternatives.map((a) => all.find((x) => x.id === a)?.title ?? a).join('; ')}.</p>}
    {o.products.length > 0 && <p className="small"><b>Read up on:</b> {o.products.map((id, i) => <span key={id}>{i > 0 && ', '}<Ref id={id} /></span>)}</p>}
    <button className={on ? 'btn' : 'btn main'} onClick={() => toggle(o.id)}>{on ? 'Take it out' : 'Add to the proposal'}</button>
  </article>
}

export function Improve() {
  const env = useStore((s) => s.env)!, view = useView(), scene = sceneOf(view), { finding, applied, proposed, set, select, go, presenting } = useStore()
  const list = findingsOf(env), choices = optionsOf(env), plan = useProposal(), cmp = useComparison()
  const chosen = plan.used.length > 0
  // A finding can come with the proposal, and then today's list does not have it.
  const current = list.find((f) => f.id === finding) ?? cmp.findings.added.find((f) => f.id === finding)
  const closed = useMemo(() => new Set(cmp.findings.closed.map((f) => f.id)), [cmp])
  const states = useMemo(() => {
    const m = new Map<string, DeviceState>()
    if (proposed) for (const id of cmp.devices.added) m.set(id, 'new')
    else for (const e of current?.evidence ?? []) { if (e.kind === 'device') m.set(e.id, 'affected'); if (e.kind === 'partition') { const p = env.partitions.find((x) => x.id === e.id); if (p) m.set(p.deviceId, 'affected') } }
    return m
  }, [proposed, cmp, current, env])
  const focus = useMemo(() => {
    const ids = proposed ? cmp.devices.added.filter((id) => racked(view).devices.some((d) => d.id === id)) : [...states.keys()]
    return ids.length && ids.length < 12 ? { kind: 'devices' as const, ids } : { kind: 'all' as const }
  }, [proposed, cmp, states, view])
  const groups: Finding['severity'][] = ['critical', 'high', 'medium', 'low', 'strength']
  const answers = current ? choices.filter((o) => o.closes.includes(current.id)) : []
  return <div className={presenting ? 'work no-left' : 'work wide-left'}>
    {!presenting && <aside className="side left pad"><div className="stack">
      {groups.map((g) => { const some = list.filter((f) => f.severity === g); return some.length > 0 && <section key={g}><h3>{g === 'strength' ? 'What they did well' : SEVERITY[g]}</h3><div style={{ display: 'grid', gap: 6 }}>{some.map((f) => <button key={f.id} className={closed.has(f.id) ? 'rowbtn closed' : 'rowbtn'} aria-current={f.id === finding} onClick={() => set({ finding: f.id, proposed: false })}><span>{f.title}</span>{closed.has(f.id) ? <small className="tag good">Settled by the proposal</small> : f.confidence === 'ask' && <small className="tag medium">Ask the client</small>}</button>)}</div></section> })}
      {!list.length && <p>Nothing to raise yet. Add equipment and applications in Build.</p>}
    </div></aside>}
    <div className="stage">
      <Stage scene={scene} focus={focus} side="front" selected={null} opened={null} part={null} kinds={LENSES[0].kinds} states={states} onDevice={(id) => { select({ kind: 'device', id }); go('explore') }} />
      <div className="over tl"><div className="seg"><button aria-pressed={!proposed} onClick={() => set({ proposed: false })}>Today</button><button aria-pressed={proposed} disabled={!chosen} onClick={() => set({ proposed: true })}>Proposed</button></div>
        {chosen && <button className="btn" onClick={() => set({ finding: null, proposed: true })}>{plan.used.length} {plan.used.length === 1 ? 'change' : 'changes'} chosen</button>}</div>
    </div>
    <aside className="side right pad" key={finding ?? 'plan'}><div className="stack">
      {current ? <>
        <section><p><span className={`tag ${current.severity}`}>{SEVERITY[current.severity]}</span></p><h2>{current.title}</h2><p className="lead">{current.consequence}</p>
          {current.confidence === 'ask' && current.question && <p className="picture">{current.question}</p>}
          {current.confidence === 'likely' && <p className="soft small">Likely, going by what we were told. Confirm it with the client.</p>}</section>
        {current.evidence.length > 0 && <Section title="What this is based on"><ul className="points">{current.evidence.map((e) => { const k = evidenceKind(e.kind); return <li key={e.kind + e.id}>{k ? <button className="linkish" onClick={() => { select({ kind: k, id: e.id }); go('explore') }}>{e.note}</button> : e.note}</li> })}</ul></Section>}
        <p className="small">{current.explain && <><Ref id={current.explain}>How this works</Ref>. </>}{current.src.map((s) => <Cite key={s.owner} owner={s.owner} src={s.ids} />)}</p>
        {answers.length > 0 && <Section title={answers.length === 1 ? 'A way to settle it' : `${answers.length} ways to settle it`}>{answers.map((o) => <OptionCard key={o.id} o={o} on={applied.includes(o.id)} findings={list} />)}</Section>}
      </> : <>
        <section><h2>{chosen ? 'The proposal so far' : 'Choose a finding'}</h2><p>{chosen ? 'What changes when everything chosen is in place.' : 'Each one shows what it is based on, what it could cost the business, and the ways to settle it, including the drawbacks.'}</p></section>
        {plan.used.map((o) => <div key={o.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}><b>{o.title}</b><button className="btn compact" onClick={() => useStore.getState().toggleOption(o.id)}>Take out</button></div>)}
        <Section title="Bad days, compared"><DrillTable /></Section>
        {chosen && <Section title="New abilities"><ul className="points good">{cmp.capabilities.filter((c) => c.after && !c.before).map((c) => <li key={c.id}>{CAPABILITIES[c.id]}</li>)}</ul></Section>}
        {chosen && cmp.findings.added.length > 0 && <Section title="New things to watch"><ul className="points bad">{cmp.findings.added.map((f) => <li key={f.id}>{f.title}<small>{f.consequence}</small></li>)}</ul></Section>}
        {chosen && <Section title="Room and power"><table className="table"><tbody>{cmp.facilities.map((x) => <tr key={x.siteId}><td>{x.name}</td><td className="num">{x.before ? `${(x.before.watts / 1000).toFixed(1)} kW, ${x.before.rackUnits}U` : 'New'}</td><td className="num">{x.after ? `${(x.after.watts / 1000).toFixed(1)} kW, ${x.after.rackUnits}U${x.after.partial ? ', partial' : ''}` : 'Gone'}</td></tr>)}</tbody></table></Section>}
        {chosen && <button className="btn main" onClick={() => go('brief')}>Write the brief</button>}
      </>}
    </div></aside>
  </div>
}
