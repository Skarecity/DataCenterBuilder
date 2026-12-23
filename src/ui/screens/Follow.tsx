import { useCallback, useEffect, useMemo } from 'react'
import { catalog } from '@/catalog/browser'
import { flow, flowsFor, type Flow, type FlowKind, type Hop } from '@/engine/flows'
import type { Leg } from '@/scene/Packet'
import { CABLES } from '@/scene/palette'
import { Stage } from '@/scene/Stage'
import type { Environment } from '@/model/environment'
import { human, micros, microsSpan, span } from '../bits'
import { Ref } from '../ProductPage'
import { racked, sceneOf, useView } from '../derive'
import { WhichView } from '../WhichView'
import { useStore } from '../store'
import { spoken } from '../units'

const NAMES: Record<FlowKind, [string, string]> = {
  'user-transaction': ['A person presses Enter', 'From the desk to the database and back'],
  'read-hit': ['Read, already in cache', 'The array has the data in memory'], 'read-miss': ['Read, not in cache', 'The array has to fetch it'],
  write: ['Write', 'Until the application is told it is safe'], 'replicated-write': ['Write, mirrored live', 'Both copies hold it before the application goes on'],
  'async-replication': ['Copy kept a little behind', 'The application does not wait for it'], snapshot: ['Snapshot', 'A copy in an instant, and why it is instant'], backup: ['Backup', 'Getting a copy out of the array'], restore: ['Restore', 'Getting it back'],
}
const EXPLAINS: Partial<Record<FlowKind, string>> = { 'read-hit': 'vios-storage-path', 'read-miss': 'flashcore-module-anatomy', write: 'write-path-cache-mirroring', 'replicated-write': 'sync-vs-async', 'async-replication': 'sync-vs-async', snapshot: 'flashcopy', backup: 'incremental-forever', restore: 'rpo-rto', 'user-transaction': 'three-tier-application' }

/** A hop crosses a cable when the scene has one for its link; otherwise it happens inside a machine. */
function legFor(env: Environment, scene: ReturnType<typeof sceneOf>, h: Hop): Leg {
  if (h.linkId) {
    const c = scene.cables.find((x) => x.linkId === h.linkId)
    if (c) return { kind: 'cable', cableId: c.id, fromDeviceId: h.deviceId }
  }
  return { kind: 'device', deviceId: env.devices.some((d) => d.id === h.deviceId) ? h.deviceId : env.devices[0]?.id ?? '' }
}

function Strip({ f, hop, humanTime, onHop }: { f: Flow; hop: number; humanTime: boolean; onHop: (i: number) => void }) {
  // Widths follow the logarithm of time: nanoseconds and milliseconds share one ruler.
  const weight = (h: Hop) => (h.us ? Math.max(1, Math.log10(((h.us.min + h.us.max) / 2) * 1000 + 1)) : 1)
  return <ol className="hops">{f.hops.map((h, i) => (
    <li key={i} style={{ flexGrow: weight(h) }} className={[!h.waiting && 'behind', h.bottleneck && 'tight'].filter(Boolean).join(' ') || undefined}>
      <button aria-current={i === hop} onClick={() => onHop(i)}><b>{h.title}</b><span className="num">{h.rateMBs ? `${Math.round(h.rateMBs).toLocaleString('en-US')} MB/s` : h.us ? microsSpan(h.us, humanTime ? human : micros) : h.waiting ? 'not timed' : 'no wait'}</span></button>
    </li>))}</ol>
}

export function Follow() {
  const view = useView(), env = racked(view), scene = sceneOf(view)
  const { journey: j, setJourney, go, presenting, units } = useStore()
  const workload = env.workloads.find((w) => w.id === j.workloadId) ?? env.workloads[0]
  const kinds = useMemo(() => (workload ? flowsFor(env, workload.id) : []), [env, workload])
  const kind = j.kind && kinds.includes(j.kind) ? j.kind : kinds.includes('read-miss') ? 'read-miss' : kinds[0]
  const f = useMemo(() => (workload && kind ? spoken(flow(env, catalog, workload.id, kind), units === 'us') : null), [env, workload, kind, units])
  const hop = Math.max(0, Math.min(j.hop, (f?.hops.length ?? 1) - 1)), h = f?.hops[hop]
  const leg = useMemo(() => (h ? legFor(env, scene, h) : undefined), [h, env, scene])
  const cables = useMemo(() => new Set(f?.hops.flatMap((x) => { const l = legFor(env, scene, x); return l.kind === 'cable' ? [l.cableId] : [] })), [f, env, scene])
  const color = leg?.kind === 'cable' ? CABLES[scene.cables.find((c) => c.id === leg.cableId)!.kind].color : '#00a5b0'
  const focus = useMemo(() => ({ kind: 'devices' as const, ids: [...new Set(f?.hops.flatMap((x) => [x.deviceId, ...(x.toDeviceId ? [x.toDeviceId] : [])]))] }), [f])
  const total = f?.hops.length ?? 0
  const next = useCallback(() => { const s = useStore.getState().journey; if (s.hop < total - 1) setJourney({ hop: s.hop + 1 }); else setJourney({ playing: false }) }, [total, setJourney])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input,select,textarea')) return
      if (e.key === 'ArrowRight') setJourney({ hop: Math.min(hop + 1, total - 1), playing: false })
      if (e.key === 'ArrowLeft') setJourney({ hop: Math.max(hop - 1, 0), playing: false })
      if (e.key === ' ' && !(e.target as HTMLElement).closest('button')) { e.preventDefault(); setJourney({ playing: !useStore.getState().journey.playing }) }
    }
    addEventListener('keydown', onKey); return () => removeEventListener('keydown', onKey)
  }, [hop, total, setJourney])

  if (!workload || !f) return <div className="empty"><h2>{env.workloads.length ? 'We cannot trace this application yet' : 'No applications to follow yet'}</h2><p>{env.workloads.length ? 'It is not linked to a partition with storage we know about. Add that in Build and its path will appear here.' : 'Following data needs an application, such as JD Edwards or SAP, and the partition it runs on. Add one in Build.'}</p><button className="btn main" onClick={() => go('build')}>Go to Build</button></div>
  return (
    <div className={presenting ? 'work no-left' : 'work'}>
      {!presenting && <aside className="side left pad"><div className="stack">
        <label className="field">Application<select value={workload.id} onChange={(e) => setJourney({ workloadId: e.target.value, kind: null, hop: 0 })}>{env.workloads.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
        <div style={{ display: 'grid', gap: 7 }}>{kinds.map((k) => <button key={k} className="rowbtn" aria-current={k === kind} onClick={() => setJourney({ kind: k, hop: 0, playing: true })}><b>{NAMES[k][0]}</b><span className="soft small">{NAMES[k][1]}</span></button>)}</div>
      </div></aside>}
      <div className="stage">
        <Stage scene={scene} focus={focus} side="rear" selected={null} opened={null} part={null} kinds={[]} litCables={cables} journey={{ leg, playing: j.playing, color, carrying: /write|backup|restore|snapshot|replication/.test(f.kind) || hop > total / 2, follow: j.follow, onDone: next }} />
        <div className="over tl"><WhichView /></div>
        <div className="over bl">
          <button className="btn main" onClick={() => setJourney(hop === total - 1 && !j.playing ? { hop: 0, playing: true } : { playing: !j.playing })}>{j.playing ? 'Pause' : hop === total - 1 ? 'Play again' : 'Play'}</button>
          <div className="seg"><button onClick={() => setJourney({ hop: Math.max(0, hop - 1), playing: false })} disabled={hop <= 0}>Back</button><button onClick={() => setJourney({ hop: Math.min(total - 1, hop + 1), playing: false })} disabled={hop >= total - 1}>Next</button></div>
          <button className="btn" aria-pressed={j.follow} onClick={() => setJourney({ follow: !j.follow })}>{j.follow ? 'Stand still' : 'Ride along'}</button>
          <button className="btn" aria-pressed={j.human} onClick={() => setJourney({ human: !j.human })}>{j.human ? 'Show real time' : 'Show in human time'}</button>
        </div>
      </div>
      <aside className="side right pad">{!h ? <div className="stack"><section><h2>{f.title}</h2><p>{f.summary}</p></section>{f.caveats.length > 0 && <section><h3>Why it cannot be traced</h3><ul className="points">{f.caveats.map((c) => <li key={c}>{c}</li>)}</ul></section>}</div> : <div className="stack">
        <section><p className="soft num">Step {hop + 1} of {total}</p><h2>{h.title}</h2>
          {h.us && <p className="clock num">{microsSpan(h.us, j.human ? human : micros)}</p>}
          {h.us && j.human && <p className="soft small">If reading once from memory took one second. The real figure is {microsSpan(h.us)}.</p>}
          <p>{h.what}</p><p className="soft">{h.why}</p>
          {h.rateMBs && <p className="num"><b>Carries up to {Math.round(h.rateMBs).toLocaleString('en-US')} MB/s</b>{h.bottleneck && '. This is the stage that sets the pace.'}</p>}
          {h.branch && <p className="soft small">{h.branch === 'near' ? 'The copy on this side. The other one is written at the same moment, and only the slower of the two counts.' : 'The copy on the other side, written at the same moment. Only the slower of the two counts.'}</p>}
          {!h.waiting && <p><span className="tag aqua">The application is not waiting for this</span></p>}
          {(h.us || h.rateMBs) && <p className="conf">{h.stated ? 'Measured in your environment' : { catalog: 'Published figure', physics: h.rateMBs ? 'Line rate of the link' : 'Speed of light in fiber', typical: 'Typical range, varies by configuration' }[h.basis]}</p>}
        </section>
        <hr className="rule" />
        <section><h3>{f.title}</h3><p>{f.summary}</p>{f.durationMin !== undefined ? <p><b className="num">{f.durationMin ? `The whole copy takes ${span(f.durationMin)}` : f.atLeastMin ? `The parts we know the speed of take ${span(f.atLeastMin)}` : 'How long the whole copy takes cannot be worked out yet'}</b>{f.bottleneck && <><br />Held back by: {f.bottleneck}</>}</p> : <p className="num"><b>The application waits {microsSpan(f.totalUs, j.human ? human : micros)}</b></p>}{EXPLAINS[f.kind] && <p><Ref id={EXPLAINS[f.kind]!} /></p>}</section>
        {f.caveats.length > 0 && <section><h3>What we had to assume</h3><ul className="points">{f.caveats.map((c) => <li key={c}>{c}</li>)}</ul></section>}
      </div>}</aside>
      <div className="strip"><Strip f={f} hop={hop} humanTime={j.human} onHop={(i) => setJourney({ hop: i, playing: false })} /></div>
    </div>
  )
}
