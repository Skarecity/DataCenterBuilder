import { catalog } from '@/catalog/browser'
import type { Environment } from '@/model/environment'
import { modelFor } from '@/engine/models'
import { faceUrl } from '@/scene/useModel'
import { racked } from './derive'

/** Racks drawn flat, front on: how data center people already draw them, and it prints. */
export function RackElevation({ env, unit = 15, side = 'front', onPick, highlight }: { env: Environment; unit?: number; side?: 'front' | 'rear'; onPick?: (id: string) => void; highlight?: Set<string> }) {
  const full = racked(env)
  return <div className="elevations">{full.sites.map((s) => {
    const racks = full.racks.filter((r) => r.siteId === s.id && full.devices.some((d) => d.rackId === r.id)), loose = full.devices.filter((d) => d.siteId === s.id && !d.rackId)
    return <figure key={s.id}><figcaption><b>{s.name}</b></figcaption><div className="rackrow">
      {racks.map((r) => <div key={r.id} className="flat-rack" style={{ height: r.units * unit + 12, width: unit * 11 + 12 }} aria-label={r.name}>
        <span className="flat-name">{r.name}</span>
        {full.devices.filter((d) => d.rackId === r.id && d.u).map((d) => { const { key, rackUnits } = modelFor(d, catalog), u = rackUnits || 1; return <button key={d.id} title={`${d.name}: ${catalog.product(d.productId)?.name ?? d.label ?? 'model not known'}`} disabled={!onPick} onClick={() => onPick?.(d.id)} className={highlight?.has(d.id) ? 'new' : undefined}
          style={{ bottom: 6 + (d.u! - 1) * unit, height: u * unit - 1, backgroundImage: `url(${faceUrl(key, side)})` }}><span>{d.name}</span></button> })}
      </div>)}
      {loose.length > 0 && <ul className="loose">{loose.map((d) => <li key={d.id}><button className={highlight?.has(d.id) ? 'btn compact new' : 'btn compact'} disabled={!onPick} onClick={() => onPick?.(d.id)}>{d.name}<span className="soft small">{catalog.product(d.productId)?.name ?? d.label}</span></button></li>)}</ul>}
      {!racks.length && !loose.length && <p className="soft small">No equipment here yet</p>}
    </div></figure>
  })}</div>
}
