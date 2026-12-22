import { catalog } from '@/catalog/browser'
import { CAPABILITIES } from '@/catalog/registry'
import type { Component, Concept, Product, Version } from '@/catalog/schema'
import { Cite, Facts, Points, Section, kilos, metres, when } from './bits'
import { useStore } from './store'

const STATUS: Record<Product['status'], [string, string]> = { current: ['good', 'Current'], announced: ['aqua', 'Announced'], withdrawn: ['medium', 'No longer sold'], 'end-of-support': ['critical', 'Support ended'] }
const VSTATUS: Record<Version['status'], [string, string]> = { current: ['good', 'Current'], supported: ['good', 'Supported'], extended: ['medium', 'Paid extension'], unsupported: ['critical', 'Unsupported'], announced: ['aqua', 'Announced'] }

export function Status({ p }: { p: Product }) {
  const [tone, text] = STATUS[p.status]
  return <span className={`tag ${tone}`}>{text}</span>
}

export function Ref({ id, children }: { id: string; children?: string }) {
  const lookUp = useStore((s) => s.lookUp)
  const known = catalog.products.has(id) || catalog.concepts.has(id)
  const name = children ?? catalog.product(id)?.name ?? catalog.concepts.get(id)?.title ?? id
  return known ? <button className="linkish" onClick={() => lookUp(id)}>{name}</button> : <>{name}</>
}

export function Lifecycle({ p }: { p: Product }) {
  const l = p.lifecycle
  if (!l) return null
  const rows = ([['Announced', l.announced], ['Available', l.ga], ['Withdrawn from sale', l.withdrawn], ['Support ends', l.endOfSupport]] as const).filter(([, v]) => v)
  if (!rows.length && !l.note) return null
  return <Section title="Life so far" aside={<Cite owner={p.id} src={l.src} confidence={l.confidence} />}><dl className="facts">{rows.map(([k, v]) => [<dt key={k}>{k}</dt>, <dd key={`${k}v`} className="num">{when(v)}</dd>])}</dl>{l.note && <p className="soft small">{l.note}</p>}</Section>
}

export function PhysicalFacts({ p }: { p: Product }) {
  const us = useStore((s) => s.units === 'us')
  const x = p.physical
  if (!x) return null
  const rows: [string, string | undefined][] = [
    ['Rack space', x.rackUnits ? `${x.rackUnits}U` : x.floorStanding ? 'Stands on the floor' : undefined],
    ['Width, height, depth', x.widthMm && x.heightMm && x.depthMm ? [x.widthMm, x.heightMm, x.depthMm].map((v) => metres(v / 1000, us)).join(', ') : undefined],
    ['Weight, fully fitted', x.weightKg ? kilos(x.weightKg, us) : undefined],
    ['Power, typical', x.typicalW ? `${x.typicalW.toLocaleString('en-US')} W` : undefined],
    ['Power, maximum', x.maxW ? `${x.maxW.toLocaleString('en-US')} W, ${Math.round(x.maxW * 3.412).toLocaleString('en-US')} BTU per hour of heat` : undefined],
    ['Power supplies', x.powerSupplies], ['Input', x.inputVoltage], ['Airflow', x.airflow],
  ]
  return <Section title="Size and power" aside={<Cite owner={p.id} src={x.src} confidence={x.confidence} />}><dl className="facts">{rows.filter(([, v]) => v).map(([k, v]) => [<dt key={k}>{k}</dt>, <dd key={`${k}v`}>{v}</dd>])}</dl>{x.note && <p className="soft small">{x.note}</p>}</Section>
}

export function ComponentCard({ c, owner, current }: { c: Component; owner: string; current?: boolean }) {
  return <div className={current ? 'part current' : 'part'}><h4>{c.name} <span className="soft">{c.qty}</span></h4><p>{c.what}</p><p className="soft">{c.why}{c.hotSwap && ' It can be replaced while the machine runs.'}</p>{c.specs.length > 0 && <Facts items={c.specs} owner={owner} />}</div>
}

export function Versions({ p }: { p: Product }) {
  if (!p.versions.length) return null
  return <Section title="Releases"><div className="scroll"><table className="table"><thead><tr><th>Level</th><th>Support ends</th><th>What it brings, and what it lacks</th></tr></thead><tbody>
    {p.versions.map((v) => <tr key={v.version}>
      <td><b className="num">{v.version}</b><br /><span className={`tag ${VSTATUS[v.status][0]}`}>{VSTATUS[v.status][1]}</span></td>
      <td className="num" style={{ whiteSpace: 'nowrap' }}>{when(v.endOfSupport) || 'Not announced'}{v.endOfExtendedSupport && <><br /><span className="soft small">Paid: {when(v.endOfExtendedSupport)}</span></>}</td>
      <td><ul className="points good">{v.highlights.map((h) => <li key={h}>{h}</li>)}</ul>{v.losses.length > 0 && <ul className="points bad" style={{ marginTop: 9 }}>{v.losses.map((h) => <li key={h}>{h}</li>)}</ul>}{v.requires.length > 0 && <p className="soft small" style={{ marginTop: 6 }}>Needs: {v.requires.join('; ')}</p>}{v.note && <p className="soft small">{v.note}</p>}<Cite owner={p.id} src={v.src} confidence={v.confidence} /></td>
    </tr>)}
  </tbody></table></div></Section>
}

export function AddOns({ p }: { p: Product }) {
  if (!p.addOns.length) return null
  return <Section title="What you can add, and what it changes">{p.addOns.map((a) => <details key={a.id} className="addon"><summary>{a.name} <span className="tag">{a.type}</span></summary><div className="stack" style={{ gap: 8 }}>
    <p>{a.adds}</p>
    {a.unlocks.length > 0 && <p className="small"><b>Gives you:</b> {a.unlocks.map((u) => CAPABILITIES[u as keyof typeof CAPABILITIES] ?? u).join('. ')}.</p>}
    {a.requires.length > 0 && <p className="small"><b>Needs first:</b> {a.requires.join('; ')}.</p>}
    {a.tradeoffs && <p className="small"><b>The cost:</b> {a.tradeoffs}</p>}
    <p className="small">{a.productId && <><Ref id={a.productId}>Read more</Ref> </>}<Cite owner={p.id} src={a.src} confidence={a.confidence} /></p></div></details>)}</Section>
}

export function ProductBody({ p }: { p: Product }) {
  return <div className="stack">
    <section><p className="lead">{p.oneLiner}</p><p>{p.explain}</p></section>
    <div className="two"><Section title="Where it is strong"><Points items={p.strengths} owner={p.id} tone="good" /></Section><Section title="Where it falls short"><Points items={p.limits} owner={p.id} tone="bad" /></Section></div>
    <Versions p={p} />
    {p.specs.length > 0 && <Section title="Specifications"><Facts items={p.specs} owner={p.id} /></Section>}
    {p.components.length > 0 && <Section title="What is inside"><div className="parts">{p.components.map((c) => <ComponentCard key={c.id} c={c} owner={p.id} />)}</div></Section>}
    {p.ports.length > 0 && <Section title="Ports"><div className="scroll"><table className="table"><thead><tr><th>Port</th><th>Count</th><th>Speed</th><th>Connector</th></tr></thead><tbody>{p.ports.map((x) => <tr key={x.name}><td>{x.name}{x.note && <div className="soft small">{x.note}</div>}</td><td className="num">{x.optional ? 'up to ' : ''}{x.count}</td><td className="num">{x.speedsGb.length ? `${x.speedsGb.join(', ')} Gb` : ''}</td><td>{x.connector}</td></tr>)}</tbody></table></div></Section>}
    <PhysicalFacts p={p} />
    <AddOns p={p} />
    {p.compat.length > 0 && <Section title="Works with"><table className="table"><tbody>{p.compat.map((c, i) => <tr key={i}><td><Ref id={c.with} />{c.minVersion && ` ${c.minVersion} or later`}</td><td><span className={`tag ${c.support === 'supported' ? 'good' : c.support === 'limited' ? 'medium' : 'critical'}`}>{c.support === 'supported' ? 'Yes' : c.support === 'limited' ? 'With limits' : 'No'}</span></td><td>{c.note} <Cite owner={p.id} src={c.src} confidence={c.confidence} /></td></tr>)}</tbody></table></Section>}
    <Lifecycle p={p} />
    {(p.predecessor || p.successor) && <p className="small soft">{p.predecessor && <>Follows <Ref id={p.predecessor} />. </>}{p.successor && <>Replaced by <Ref id={p.successor} />.</>}</p>}
    {p.ask.length > 0 && <Section title="Worth asking the client"><ul className="points">{p.ask.map((q) => <li key={q}>{q}</li>)}</ul></Section>}
  </div>
}

export function ConceptBody({ c }: { c: Concept }) {
  return <div className="stack">
    <section><p className="lead">{c.oneLiner}</p></section>
    <blockquote className="picture">{c.analogy}</blockquote>
    <Section title="Why it matters"><p>{c.why}</p></Section>
    <Section title="How it works"><ol className="steps">{c.steps.map((s) => <li key={s.title}><h4>{s.title}</h4><p>{s.detail}</p><p className="soft small">Where: {s.where}{s.latencyUs && `, about ${s.latencyUs.min} to ${s.latencyUs.max} µs`}</p></li>)}</ol></Section>
    {c.parameters.length > 0 && <Section title="The numbers"><Facts items={c.parameters} owner={c.id} /></Section>}
    {c.pitfalls.length > 0 && <Section title="Where it goes wrong"><Points items={c.pitfalls} owner={c.id} tone="bad" /></Section>}
    {c.misconceptions.length > 0 && <Section title="Often misunderstood"><dl className="myths">{c.misconceptions.map((m) => <div key={m.myth}><dt>“{m.myth}”</dt><dd>{m.truth}</dd></div>)}</dl></Section>}
    {c.products.length > 0 && <Section title="Where you meet it"><p>{c.products.map((id, i) => <span key={id}>{i > 0 && ', '}<Ref id={id} /></span>)}</p></Section>}
    <Cite owner={c.id} src={c.src} />
  </div>
}
