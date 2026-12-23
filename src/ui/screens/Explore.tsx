import { useMemo } from 'react'
import type { Environment } from '@/model/environment'
import { CABLES, LENSES } from '@/scene/palette'
import { Stage, type Focus } from '@/scene/Stage'
import { catalog } from '@/catalog/browser'
import { drawnByUs } from '../bits'
import { Inspector } from '../Inspector'
import { racked, sceneOf, useView } from '../derive'
import { WhichView } from '../WhichView'
import { useStore, type Selection } from '../store'

function Outline() {
  const env = racked(useView()), { selection, select } = useStore()
  const row = (kind: 'site' | 'rack' | 'device', id: string, name: string, note?: string) => <button aria-current={selection?.kind === kind && selection.id === id} onClick={() => select({ kind, id })}><span>{name}</span>{note && <small>{note}</small>}</button>
  return <ul className="tree">{env.sites.map((s) => {
    const racks = env.racks.filter((r) => r.siteId === s.id), loose = env.devices.filter((d) => d.siteId === s.id && !d.rackId)
    return <li key={s.id} className="site">{row('site', s.id, s.name)}<ul>
      {racks.map((r) => <li key={r.id} className="rack">{row('rack', r.id, r.name)}<ul>{env.devices.filter((d) => d.rackId === r.id).sort((a, b) => (b.u ?? 0) - (a.u ?? 0)).map((d) => <li key={d.id} className="dev">{row('device', d.id, d.name, catalog.product(d.productId) ? undefined : drawnByUs(d) ? 'assumed' : 'model not known')}</li>)}</ul></li>)}
      {loose.map((d) => <li key={d.id} className="rack">{row('device', d.id, d.name)}</li>)}
      {!racks.length && !loose.length && <li className="soft small" style={{ padding: '4px 17px' }}>Nothing here yet</li>}
    </ul></li>
  })}</ul>
}

/** What was selected may not exist in the environment now on screen. */
const here = (env: Environment, s: Selection | null) => (s && { site: env.sites, rack: env.racks, device: env.devices, partition: env.partitions, workload: env.workloads, link: env.links }[s.kind].some((x) => x.id === s.id) ? s : null)

export function Explore() {
  const view = useView(), env = racked(view), scene = sceneOf(view)
  const { selection: asked, opened: wasOpen, part, side, lens, select, open, set, presenting } = useStore()
  const selection = here(env, asked), opened = env.devices.some((d) => d.id === wasOpen) ? wasOpen : null
  const focus: Focus = useMemo(() => {
    if (!selection) return { kind: 'all' }
    if (selection.kind === 'partition') { const p = env.partitions.find((x) => x.id === selection.id); return p ? { kind: 'device', id: p.deviceId } : { kind: 'all' } }
    if (selection.kind === 'workload') { const w = env.workloads.find((x) => x.id === selection.id); const ps = env.partitions.filter((p) => w?.members.some((m) => m.partitionId === p.id)); return { kind: 'devices', ids: [...new Set(ps.flatMap((p) => [p.deviceId, ...p.storage.map((s) => s.deviceId)]))] } }
    if (selection.kind === 'link') { const l = env.links.find((x) => x.id === selection.id); return l ? { kind: 'devices', ids: [l.a, l.b] } : { kind: 'all' } }
    return selection as Focus
  }, [selection, env])
  const device = focus.kind === 'device' ? env.devices.find((d) => d.id === focus.id) : undefined
  const rack = env.racks.find((r) => r.id === (focus.kind === 'rack' ? focus.id : device?.rackId))
  const site = env.sites.find((s) => s.id === (focus.kind === 'site' ? focus.id : device?.siteId ?? rack?.siteId))
  const lit = useMemo(() => (selection?.kind === 'link' ? new Set(scene.cables.filter((c) => c.linkId === selection.id).map((c) => c.id)) : selection?.kind === 'device' ? new Set(scene.cables.filter((c) => c.fromDeviceId === selection.id || c.toDeviceId === selection.id).map((c) => c.id)) : undefined), [selection, scene])
  const kinds = LENSES.find((l) => l.id === lens)!.kinds
  const present = [...new Set(scene.cables.map((c) => c.kind))].filter((k) => kinds.includes(k))
  return (
    <div className={presenting ? 'work no-left' : 'work'}>
      {!presenting && <aside className="side left pad" aria-label="Contents"><Outline /></aside>}
      <div className="stage">
        <Stage scene={scene} focus={focus} side={side} selected={selection?.id ?? null} opened={opened} part={part?.id ?? null} kinds={kinds} litCables={lit}
          onSite={(id) => select({ kind: 'site', id })} onRack={(id) => select({ kind: 'rack', id })} onDevice={(id) => select({ kind: 'device', id })}
          onCable={(c) => c.linkId && select({ kind: 'link', id: c.linkId })} onPart={(id, component, label) => set({ part: id ? { id, component: component!, label: label! } : null })} onAway={() => set({ part: null })} />
        <div className="over tl">
          <WhichView />
          <nav className="crumbs" aria-label="Where you are">
            <button aria-current={!site || undefined} onClick={() => select(null)}>All sites</button>
            {site && <><span>/</span><button aria-current={(!rack && !device) || undefined} onClick={() => select({ kind: 'site', id: site.id })}>{site.name}</button></>}
            {rack && <><span>/</span><button aria-current={!device || undefined} onClick={() => select({ kind: 'rack', id: rack.id })}>{rack.name}</button></>}
            {device && <><span>/</span><button aria-current>{device.name}</button></>}
          </nav>
          {opened && <button className="btn" onClick={() => open(null)}>Close the machine</button>}
          <div className="seg" role="group" aria-label="Which side to look at" style={{ marginLeft: 'auto' }}><button aria-pressed={side === 'front'} onClick={() => set({ side: 'front' })}>Front</button><button aria-pressed={side === 'rear'} onClick={() => set({ side: 'rear' })}>Rear</button></div>
        </div>
        {!opened && <div className="over bl">
          <div className="seg" role="group" aria-label="Which cables to show">{LENSES.map((l) => <button key={l.id} aria-pressed={lens === l.id} onClick={() => set({ lens: l.id })}>{l.name}</button>)}</div>
          {present.length > 0 && <div className="legend">{present.map((k) => <span key={k}><i style={{ background: CABLES[k].color }} />{CABLES[k].name}</span>)}</div>}
        </div>}
      </div>
      <aside className="side right pad" aria-label="Details" key={selection?.id}><Inspector env={env} selection={selection} /></aside>
    </div>
  )
}
