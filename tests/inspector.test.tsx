import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { catalog } from '@/catalog/browser'
import { drill } from '@/engine/drills'
import { importText } from '@/import'
import { SAMPLES } from '@/samples'
import { Inspector } from '@/ui/Inspector'

/** What the panel says about a system has to be what the drills count on. */
describe.each(SAMPLES.map((s) => [s.id, importText(s.text, catalog).env] as const))('%s, in the details panel', (_, env) => {
  const show = (id: string) => renderToStaticMarkup(<Inspector env={env} selection={{ kind: 'partition', id }} />)
  it('lists every copy that a drill uses for the system', () => {
    for (const p of env.partitions) {
      const html = show(p.id), used = drill(env, catalog, [{ kind: 'admin-error', partitionId: p.id }, { kind: 'device', id: p.deviceId }]).workloads.filter((w) => env.workloads.find((x) => x.id === w.workloadId)!.members.length === 1 && w.recovery?.protectionId && w.stopped.includes(p.id))
      for (const w of used) expect(html, p.name).toContain(env.protections.find((x) => x.id === w.recovery!.protectionId)!.name.replace(/&/g, '&amp;'))
    }
  })
  it('counts a copy of everything at the site for each system there', () => {
    for (const x of env.protections.filter((y) => !y.scope.partitionIds.length && !y.scope.deviceIds.length)) {
      const site = env.devices.find((d) => d.id === x.fromDeviceId)?.siteId, here = env.partitions.filter((p) => p.kind !== 'vios' && env.devices.find((d) => d.id === p.deviceId)!.siteId === (site ?? env.sites.find((s) => s.role === 'production')!.id))
      for (const p of here) expect(show(p.id), `${x.name} for ${p.name}`).toContain(x.name.replace(/&/g, '&amp;'))
    }
  })
  it('opens for every machine and site', () => {
    for (const d of env.devices) expect(renderToStaticMarkup(<Inspector env={env} selection={{ kind: 'device', id: d.id }} />)).toContain('stack')
    for (const s of env.sites) expect(renderToStaticMarkup(<Inspector env={env} selection={{ kind: 'site', id: s.id }} />)).toContain(s.name.replace(/&/g, '&amp;'))
  })
})
