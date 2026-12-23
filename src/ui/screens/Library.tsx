import { useMemo, useState } from 'react'
import { catalog } from '@/catalog/browser'
import type { Category, Concept } from '@/catalog/schema'
import type { Scene } from '@/engine/scene'
import { MODELS, modelKey } from '@/engine/model-keys'
import { Stage } from '@/scene/Stage'
import { ConceptBody, ProductBody, Status } from '../ProductPage'
import { getManifest } from '../derive'
import { useStore } from '../store'

const SHELVES: { name: string; cats: Category[] }[] = [
  { name: 'Servers and mainframes', cats: ['server', 'mainframe', 'management-console', 'expansion', 'adapter'] },
  { name: 'Storage', cats: ['storage-array', 'storage-virtualizer', 'drive', 'storage-software', 'file-object-storage'] },
  { name: 'Backup and tape', cats: ['tape-library', 'virtual-tape', 'backup-appliance', 'backup', 'cyber-resilience'] },
  { name: 'Networks', cats: ['san-switch', 'san-director', 'san-extension', 'lan-switch', 'router', 'firewall', 'load-balancer', 'wan-optical'] },
  { name: 'Operating systems and virtualization', cats: ['os', 'hypervisor', 'virtualization-management', 'container-platform'] },
  { name: 'Availability and recovery', cats: ['ha-dr'] },
  { name: 'Applications and databases', cats: ['application', 'database', 'middleware', 'integration'] },
  { name: 'Automation, monitoring and security', cats: ['automation', 'observability', 'security'] },
  { name: 'Cloud', cats: ['cloud-provider', 'cloud-compute', 'cloud-storage', 'cloud-network', 'cloud-service'] },
  { name: 'The building', cats: ['rack', 'power', 'cooling'] },
]
const HARDWARE = new Set<Category>(SHELVES.slice(0, 1).flatMap((s) => s.cats).concat(['storage-array', 'storage-virtualizer', 'tape-library', 'virtual-tape', 'backup-appliance', 'san-switch', 'san-director', 'san-extension', 'lan-switch', 'router', 'firewall', 'load-balancer', 'wan-optical', 'power', 'cooling', 'rack']))
const DOMAIN: Record<Concept['domain'], string> = { compute: 'Servers', virtualization: 'Virtualization', storage: 'Storage', san: 'Storage networks', 'lan-wan': 'Networks', 'ha-dr': 'Availability and recovery', backup: 'Backup', cyber: 'Cyber resilience', cloud: 'Cloud', automation: 'Automation and monitoring', facility: 'The building', workload: 'Applications', os: 'Operating systems' }

/** One machine on a plain floor, opened up. */
function Exhibit({ id }: { id: string }) {
  const p = catalog.product(id)!
  const key = modelKey(id, p.category, p.physical?.rackUnits)
  const [open, setOpen] = useState(false), [part, setPart] = useState<string | null>(null), [side, setSide] = useState<'front' | 'rear'>('front')
  const scene = useMemo((): Scene => {
    const size = getManifest()[key]?.size ?? MODELS[key].size
    return { version: 1, name: p.name, sites: [], racks: [], cables: [], furniture: [], devices: [{ deviceId: 'x', siteId: '', model: key, name: p.name, productId: id, units: MODELS[key].units, position: [0, 0, size[2] / 2], rotationY: 0, size: [...size] }] }
  }, [key, p, id])
  return <div className="exhibit">
    <Stage scene={scene} focus={{ kind: 'device', id: 'x' }} side={side} selected={null} opened={open ? 'x' : null} part={part} kinds={[]} onDevice={() => setOpen(true)} onPart={(x) => setPart(x)} />
    <div className="over bl"><button className="btn main" onClick={() => { setOpen(!open); setPart(null) }}>{open ? 'Close the machine' : 'Open the machine'}</button><div className="seg"><button aria-pressed={side === 'front'} onClick={() => setSide('front')}>Front</button><button aria-pressed={side === 'rear'} onClick={() => setSide('rear')}>Rear</button></div></div>
  </div>
}

export function Library() {
  const { library, set } = useStore()
  const [q, setQ] = useState(''), [tab, setTab] = useState<'products' | 'concepts'>(library && catalog.concepts.has(library) ? 'concepts' : 'products')
  const match = (...t: (string | undefined)[]) => { const words = q.toLowerCase().split(/\s+/).filter(Boolean), hay = t.join(' ').toLowerCase(); return words.every((w) => hay.includes(w)) }
  const products = [...catalog.products.values()].filter((p) => match(p.name, p.vendor, p.family, p.oneLiner, ...p.aliases, ...p.machineTypes)).sort((a, b) => Number(b.vendor === 'IBM') - Number(a.vendor === 'IBM') || a.name.localeCompare(b.name, 'en', { numeric: true }))
  const concepts = [...catalog.concepts.values()].filter((c) => match(c.title, c.oneLiner, c.domain))
  const id = library ?? 'ibm-power-s1124', p = catalog.product(id), c = catalog.concepts.get(id)
  const pick = (x: string) => { set({ library: x }); const r = document.querySelector('.reading'); if (matchMedia('(max-width: 860px)').matches) r?.scrollIntoView({ block: 'start' }); else r?.scrollTo(0, 0) }
  const row = (x: string, name: string) => <li key={x}><button aria-current={id === x} onClick={() => pick(x)}>{name}</button></li>
  return <div className="library">
    <aside className="side left pad">
      <label className="visually-hidden" htmlFor="lib-q">Search the library</label>
      <input id="lib-q" className="input" type="search" placeholder="Search, for example S924 or HyperSwap" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="seg" style={{ margin: '12px 0 14px' }}><button aria-pressed={tab === 'products'} onClick={() => setTab('products')}>Products {products.length}</button><button aria-pressed={tab === 'concepts'} onClick={() => setTab('concepts')}>How it works {concepts.length}</button></div>
      <div className="tree flat">
        {tab === 'products' ? SHELVES.map((s) => { const list = products.filter((x) => s.cats.includes(x.category)); return list.length > 0 && <details key={s.name} open={!!q || list.some((x) => x.id === id)}><summary>{s.name} <small>{list.length}</small></summary><ul>{list.map((x) => row(x.id, x.name))}</ul></details> })
          : (Object.keys(DOMAIN) as Concept['domain'][]).map((d) => { const list = concepts.filter((x) => x.domain === d); return list.length > 0 && <details key={d} open={!!q || list.some((x) => x.id === id)}><summary>{DOMAIN[d]} <small>{list.length}</small></summary><ul>{list.map((x) => row(x.id, x.title))}</ul></details> })}
        {(tab === 'products' ? products : concepts).length === 0 && <p className="soft">Nothing matches “{q}”. Try a model number or a shorter word.</p>}
      </div>
    </aside>
    <article className="reading wide" key={id}>
      {p && <><header><h1>{p.name}</h1><p className="soft">{[!p.family.startsWith(p.vendor) && p.vendor, p.family !== p.name && p.family].filter(Boolean).join(', ') || p.vendor}{p.machineTypes.length > 0 && `, ${p.machineTypes.join(', ')}`} <Status p={p} /></p></header>{HARDWARE.has(p.category) && <Exhibit id={id} />}<ProductBody p={p} /></>}
      {c && <><header><h1>{c.title}</h1></header><ConceptBody c={c} /></>}
      {!p && !c && <div className="empty"><h2>Choose something from the shelf</h2></div>}
    </article>
  </div>
}
