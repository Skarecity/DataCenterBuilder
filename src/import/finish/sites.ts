import type { Draft } from '../draft'
import type { DDevice, DSite } from '../types'

/** Settles where everything stands. Every guess is recorded, and nothing gains a second home it was not given. */

export function settleSites(d: Draft) {
  const real = () => d.sites.filter((s) => s.kind !== 'cloud'), has = (s: DSite) => d.devices.filter((x) => x.site === s).length
  const homeless = () => d.devices.filter((x) => !x.site)

  for (const s of d.sites) if (s.kind === 'cloud' && s.role === 'production' && !s.roleSaid) s.role = 'cloud'
  let home = real().find((s) => s.role === 'production' && s.roleSaid)
  if (!home) {
    const open = real().filter((s) => !s.roleSaid).sort((a, b) => has(b) - has(a))
    if (open.length) {
      home = open[0]!
      home.role = 'production'; home.roleSaid = true
      if (real().length > 1) d.assume(home, 'role', 'production site', 'no site is called the production site, and this one holds the most equipment')
    } else if (!d.sites.some((s) => s.roleSaid && s.role === 'production')) {
      home = d.site({ name: undefined, role: 'production' })
      home.name = 'Main site'; home.named = false
      d.assume(home, 'name', 'Main site', real().length > 1 ? 'the text names a recovery site but not the main one' : 'the text does not say where the equipment is')
    }
  }
  const main = home ?? d.sites.find((s) => s.role === 'production')!
  if (!main.name) { main.name = 'Main site'; d.assume(main, 'name', 'Main site', 'the text does not name it') }
  const receives = (s: DSite) => d.protections.some((p) => !/^backup/.test(p.kind) && (p.toSite === s || (p.to?.site === s && p.from?.site !== s)))
  for (const s of real()) if (!s.roleSaid && s !== main) { // a second site with no stated purpose
    const spare = receives(s)
    s.role = spare ? 'dr' : 'branch'
    if (spare) s.roleSaid = true
    d.assume(s, 'role', spare ? 'recovery site' : 'branch site', spare ? `copies of what runs at ${main.name} go there` : 'the text does not say what this site is for')
    d.ask(2, `What is ${s.name} used for: could it run production if ${main.name} were lost?`)
  }
  for (const s of d.sites) if (!s.name) s.name = s.role === 'dr' ? 'DR site' : 'Second site'

  if (homeless().length) {
    const others = real().length > 1, prefix = new Map<string, DSite>()
    for (const x of d.devices) if (x.site && x.named) { const p = prefixOf(x.name); if (p) prefix.set(p, prefix.has(p) && prefix.get(p) !== x.site ? main : x.site) }
    const dr = real().find((s) => s.role === 'dr')
    for (const x of homeless()) {
      const p = prefixOf(x.name), byPrefix = p ? prefix.get(p) ?? real().find((s) => [...s.aka].some((w) => w.length > 2 && (w.startsWith(p.toLowerCase()) || p.toLowerCase().startsWith(w)))) : undefined
      const saysDr = /(?:^|[-_ ])DR(?:$|[-_ \d])/.test(x.name) || /\bdr\b|disaster|recovery/i.test(x.role ?? '')
      x.site = byPrefix ?? (saysDr && dr ? dr : main)
      if (others) d.assume(x, 'site', x.site.name, byPrefix || (saysDr && dr) ? 'the name points there' : 'the text does not say where')
      if (saysDr && !byPrefix && !dr) d.ask(1, `${x.name} sounds like a recovery machine. Is it in a different building from the rest?`)
    }
  }
  if (d.pendingKm) { const far = real().filter((s) => s !== main); if (far.length === 1) far[0]!.distanceKm ??= d.pendingKm.km }
  for (const c of d.circuits) if (c.distanceKm !== undefined) { const far = c.sites.find((s) => s !== main && s.kind !== 'cloud') ?? (real().length === 2 ? real().find((s) => s !== main) : undefined); if (far) far.distanceKm ??= c.distanceKm }
  for (const r of d.room) { const s = r.site ?? main; if (r.key === 'powerFeeds') s.powerFeeds ??= r.has ? 2 : 1; else s[r.key] ??= r.has }
  return main
}
const prefixOf = (name: string) => /^([A-Za-z]{3,})[-_]/.exec(name)?.[1]?.toUpperCase()

/** Two machines with the same bare model name get numbers, so a reader can tell them apart. */
export function nameApart(d: Draft) {
  const groups = new Map<string, DDevice[]>()
  for (const x of d.devices) if (!x.named) groups.set(x.name, [...(groups.get(x.name) ?? []), x])
  for (const [name, xs] of groups) {
    const total = xs.length + (d.devices.some((x) => x.named && x.name === name) ? 1 : 0)
    if (total < 2) continue
    const letters = xs.every((x) => d.is(x, 'san-switch', 'san-director')) && xs.length === 2
    xs.forEach((x, i) => {
      x.name = `${name} ${letters ? 'AB'[i] : i + 1}`
      for (const p of d.partitions) if (p.device === x && !p.named && p.name.startsWith(name)) { const old = p.name; p.name = x.name + p.name.slice(name.length); for (const a of p.assumed) if (a.value === old) a.value = p.name }
      for (const p of d.partitions) if (p.device === x) for (const a of p.assumed) if (a.why.endsWith(` ${name}`)) a.why = a.why.slice(0, -name.length) + x.name
    })
  }
}
