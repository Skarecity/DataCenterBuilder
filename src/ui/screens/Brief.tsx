import { catalog } from '@/catalog/browser'
import { CAPABILITIES, type CapabilityId } from '@/catalog/registry'
import { versionOf } from '@/engine/findings/lifecycle'
import { capabilitiesOf, clashText, facilitiesOf, findingsOf, today, useComparison, useProposal } from '../derive'
import { RackElevation } from '../RackElevation'
import { fieldName, when } from '../bits'
import { grouped } from '../grouped'
import { protectionName } from '../Inspector'
import { canPrint, saveEnvironment, savePage, saveScene } from '../files'
import { useStore } from '../store'
import { DrillTable, SEVERITY } from './Improve'

/** Which machines or products give the capability, so nobody reads it as true for everything. */
const some = (names: string[]) => (names.length <= 3 ? names.join(', ') : `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`)

export function Brief() {
  const env = useStore((s) => s.env)!, plan = useProposal(), chosen = plan.used.length > 0, cmp = useComparison()
  // Decided to live with, unless the proposal settles it all the same.
  const kept = useStore((s) => s.kept), gone = new Set(cmp.findings.closed.map((f) => f.id)), all = findingsOf(env), living = all.filter((f) => kept.includes(f.id) && !gone.has(f.id))
  const issues = all.filter((f) => f.severity !== 'strength' && f.confidence !== 'ask' && !kept.includes(f.id)), good = all.filter((f) => f.severity === 'strength'), ask = all.filter((f) => f.confidence === 'ask' && f.question)
  const caps = capabilitiesOf(env), assumed = [...env.sites, ...env.devices, ...env.partitions, ...env.links, ...env.protections, ...env.workloads].flatMap((x) => ('name' in x ? x.assumed.map((a) => ({ on: x.name, ...a })) : [])), told = grouped(assumed)
  const cabling = env.links.filter((l) => l.assumed.length).length
  const rooms = facilitiesOf(env), kw = rooms.reduce((a, f) => a + f.watts, 0) / 1000, partial = rooms.some((f) => f.unknownPower.length > 0)
  const os = [...new Map(env.partitions.filter((p) => p.osId).map((p) => [`${p.osId}${p.osVersion}`, p])).values()]
  // The serious ones in full, at least five when there are that many. The rest is a list, so the page has a clear beginning.
  const top = Math.max(5, issues.filter((f) => f.severity === 'critical' || f.severity === 'high').length), first = issues.slice(0, top), rest = issues.slice(top)
  const text = () => (document.querySelector('.paper') as HTMLElement).innerText
  return <div className="briefing"><div className="tools">{canPrint() && <button className="btn main" onClick={() => print()}>Print or save as PDF</button>}<button className={canPrint() ? 'btn' : 'btn main'} onClick={() => void savePage(env.name, document.querySelector('.paper')!)}>Save as a page</button><button className="btn" onClick={(e) => { const b = e.currentTarget; navigator.clipboard.writeText(text()).then(() => { b.textContent = 'Copied' }, () => { b.textContent = 'Copying is blocked here' }) }}>Copy as text</button><button className="btn" onClick={() => saveEnvironment(plan.env, chosen ? 'proposed' : '')}>Save the {chosen ? 'proposed ' : ''}environment</button><button className="btn" onClick={() => saveScene(plan.env, chosen ? 'proposed' : '')}>Save for Blender</button></div>
    <article className="paper">
      <header><h1>{env.name}</h1><p className="lead">Infrastructure review, {when(today)}</p></header>
      <section><h2>What you have</h2><p>{env.sites.map((s) => s.name).join(' and ')}: {env.devices.length} machines{kw > 0 && ` drawing ${partial ? 'at least' : 'about'} ${kw.toFixed(1)} kW`}, running {env.workloads.map((w) => w.name).join(', ') || 'applications we have not listed yet'}.</p>
        <RackElevation env={env} unit={11} />
        {os.length > 0 && <table className="table"><thead><tr><th>Operating system</th><th>Used by</th><th>Support ends</th></tr></thead><tbody>{os.map((p) => { const known = versionOf(catalog.product(p.osId), p.osVersion); return <tr key={`${p.osId}${p.osVersion}`}><td>{catalog.nameOf(p.osId)} {p.osVersion}</td><td>{env.partitions.filter((x) => x.osId === p.osId && x.osVersion === p.osVersion).slice(0, 6).map((x) => x.name).join(', ')}</td><td>{known ? `${when(known.v.endOfSupport) || 'Not announced'}${known.exact || !known.v.endOfSupport ? '' : ' at the latest, depending on the level'}` : p.osVersion ? 'Not in our library' : 'Depends on the level, not stated'}</td></tr> })}</tbody></table>}
        <h3>How it is protected today</h3>{env.protections.length ? <ul className="points">{env.protections.map((p) => <li key={p.id}>{p.name}: {protectionName(p.kind).toLowerCase()}{p.lastTested === 'never' && ', never tested'}</li>)}</ul> : <p>No protection was described to us.</p>}
        {env.notes && <><h3>Plans, and what else you told us</h3><p>{env.notes}</p></>}</section>
      {good.length > 0 && <section><h2>What is in good shape</h2><ul className="points good">{good.map((f) => <li key={f.id}><b>{f.title}.</b> {f.consequence}</li>)}</ul></section>}
      <section><h2>What we would raise first</h2>{issues.length ? first.map((f) => <div key={f.id} className="issue"><span className={`tag ${f.severity}`}>{SEVERITY[f.severity]}</span><div><h3>{f.title}</h3><p>{f.consequence}</p></div></div>) : <p>Nothing stands out from what we were told.</p>}
        {rest.length > 0 && <><h3>Also worth a conversation</h3><ul className="points">{rest.map((f) => <li key={f.id}>{f.title}</li>)}</ul></>}</section>
      <section><h2>What a bad day looks like{chosen && ', today and with the changes'}</h2><DrillTable /><p className="soft small">Estimates from the equipment and protection described to us. A recovery test is the only way to know.</p></section>
      {plan.used.length > 0 && <section><h2>What we suggest</h2>{plan.used.map((o) => <div key={o.id} className="issue wide"><div><h3>{o.title}</h3><p>{o.pitch}</p><div className="two"><div><h4>What changes</h4><ul className="points good">{o.gains.map((g) => <li key={g}>{g}</li>)}</ul></div><div><h4>What it costs you</h4><ul className="points bad">{o.tradeoffs.map((g) => <li key={g}>{g}</li>)}</ul></div></div><p className="small"><b>While it goes in:</b> {o.disruption}</p>{plan.clashes.filter((x) => x.optionId === o.id).map((x) => <p key={x.deviceId} className="small"><b>Together with the rest:</b> {clashText(x, plan.used)}</p>)}</div></div>)}
        {cmp.devices.added.length > 0 && <><h3>The racks afterwards</h3><RackElevation env={plan.env} unit={11} highlight={new Set(cmp.devices.added)} /></>}</section>}
      {living.length > 0 && <section><h2>What stays as it is, by choice</h2><p>These were looked at together, and the decision was to live with them for now.</p><ul className="points">{living.map((f) => <li key={f.id}><b>{f.title}.</b> {f.consequence}</li>)}</ul></section>}
      <section><h2>What this environment can do</h2><table className="table"><thead><tr><th>Ability</th><th>When</th><th>Comes from</th></tr></thead><tbody>{(Object.keys(CAPABILITIES) as CapabilityId[]).map((id) => { const c = caps.get(id), next = cmp.capabilities.find((x) => x.id === id), after = next?.after; return (c?.have || after) && <tr key={id}><td>{CAPABILITIES[id]}</td><td><span className={`tag ${c?.have ? 'good' : 'aqua'}`}>{c?.have ? 'Today' : 'With the changes'}</span></td><td className="soft small">{some((c?.have ? c.by : next?.by) ?? [])}</td></tr> })}</tbody></table></section>
      {ask.length > 0 && <section><h2>What we still need to know</h2><ul className="points">{ask.map((f) => <li key={f.id}>{f.question}</li>)}</ul></section>}
      {(assumed.length > 0 || cabling > 0) && <section><h2>What we assumed</h2><ul className="points small">{told.slice(0, 40).map((a, i) => <li key={i}>{a.on}, {fieldName(a.field)}: {a.value}. {a.why}</li>)}{cabling > 0 && <li>{cabling === 1 ? 'One connection is' : `${cabling} connections are`} drawn the usual way, because the cabling was not described in full.</li>}</ul>{told.length > 40 && <p className="soft small">And {told.length - 40} more, listed in the saved file.</p>}</section>}
      <footer className="soft small">Prepared with Data Center Builder, which is not affiliated with or endorsed by IBM or any other manufacturer. Product facts come from public sources and can change. Confirm support dates, compatibility and sizing with the manufacturer before ordering.</footer>
    </article></div>
}
