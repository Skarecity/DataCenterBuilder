import type { CableKind } from '@/engine/scene'

/** Cable colours follow real jackets: aqua and heather violet multimode, yellow single-mode, blue copper. */
export const CABLES: Record<CableKind, { color: string; name: string }> = {
  'fc-a': { color: '#00a5b0', name: 'Storage network, fabric A' },
  'fc-b': { color: '#a3479c', name: 'Storage network, fabric B' },
  ficon: { color: '#7fa800', name: 'Mainframe channels' },
  lan: { color: '#2c6fd6', name: 'Local network' },
  backup: { color: '#e9762b', name: 'Backup' },
  replication: { color: '#eeb200', name: 'Replication between sites' },
  wan: { color: '#c99700', name: 'Wide area network' },
  cloud: { color: '#4ba3dd', name: 'Cloud connection' },
  mgmt: { color: '#7d8b91', name: 'Management' },
  sas: { color: '#5b6b72', name: 'Drive cabling' },
  'power-a': { color: '#c93a30', name: 'Power, feed A' },
  'power-b': { color: '#30383b', name: 'Power, feed B' },
}

export const LENSES = [
  { id: 'all', name: 'Everything', kinds: Object.keys(CABLES) as CableKind[] },
  { id: 'san', name: 'Storage network', kinds: ['fc-a', 'fc-b', 'ficon', 'sas'] as CableKind[] },
  { id: 'lan', name: 'Local network', kinds: ['lan', 'mgmt'] as CableKind[] },
  { id: 'sites', name: 'Between sites', kinds: ['replication', 'wan', 'cloud'] as CableKind[] },
  { id: 'backup', name: 'Backup', kinds: ['backup'] as CableKind[] },
  { id: 'none', name: 'No cables', kinds: [] as CableKind[] },
] as const
export type LensId = (typeof LENSES)[number]['id']
