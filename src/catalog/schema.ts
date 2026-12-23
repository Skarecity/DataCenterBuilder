import { z } from 'zod'

/**
 * The contract for everything the tool knows. Every file in /catalog parses against `CatalogFile`.
 * Rule of thumb: if a client could challenge it, it is a sourced field, not prose.
 */

export const Confidence = z.enum([
  'verified', // read in a primary source: vendor datasheet, documentation, Redbook, announcement letter
  'reported', // secondary source, or a primary source seen only through a search summary
  'estimated', // reasoned from related products; must say so in `note`
])

export const Source = z.strictObject({
  id: z.string().regex(/^[a-z0-9-]+$/),
  title: z.string().min(3),
  url: z.url(),
  kind: z.enum(['datasheet', 'redbook', 'docs', 'announcement', 'support', 'vendor-page', 'standard', 'third-party']),
  accessed: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
})

const srcs = z.array(z.string())

export const Fact = z.strictObject({
  group: z.string().optional(),
  label: z.string().min(1),
  value: z.union([z.string(), z.number(), z.boolean()]),
  unit: z.string().optional(),
  note: z.string().optional(),
  src: srcs,
  confidence: Confidence,
})

/** A strength or a limit. Write limits as plainly as strengths. */
export const Claim = z.strictObject({
  text: z.string().min(8),
  detail: z.string().optional(),
  src: srcs,
  confidence: Confidence,
})

export const PortKind = z.enum([
  'fc', 'ficon', 'eth', 'iscsi', 'nvme-tcp', 'sas', 'pcie', 'infiniband', 'coupling', 'mgmt', 'usb', 'power', 'fcip', 'dwdm',
])

export const Port = z.strictObject({
  name: z.string(),
  kind: PortKind,
  speedsGb: z.array(z.number()).default([]),
  connector: z.string().optional(),
  count: z.number().int().nonnegative(),
  optional: z.boolean().default(false),
  side: z.enum(['front', 'rear']).default('rear'),
  note: z.string().optional(),
  src: srcs,
  confidence: Confidence,
})

export const ComponentKind = z.enum([
  'processor', 'memory', 'drive', 'adapter', 'controller', 'fan', 'psu', 'battery', 'management', 'backplane',
  'chassis', 'cooling', 'robotics', 'tape-drive', 'tape-media', 'asic', 'optics', 'accelerator', 'expansion', 'other',
])

/** Something you see when you open the machine. */
export const Component = z.strictObject({
  id: z.string(),
  name: z.string(),
  kind: ComponentKind,
  qty: z.string(), // "2 or 4", "up to 32"
  what: z.string().min(10), // what it is and does
  why: z.string().min(10), // why a client should care
  hotSwap: z.boolean().optional(),
  specs: z.array(Fact).default([]),
})

export const AddOn = z.strictObject({
  id: z.string(),
  name: z.string(),
  type: z.enum(['hardware', 'software', 'feature', 'service']),
  adds: z.string().min(10), // what it is
  unlocks: z.array(z.string()).default([]), // capability ids
  requires: z.array(z.string()).default([]), // plain-language prerequisites
  tradeoffs: z.string().optional(),
  productId: z.string().optional(),
  src: srcs,
  confidence: Confidence,
})

export const Version = z.strictObject({
  version: z.string(),
  ga: z.string().optional(), // ISO date, or YYYY-MM when only the month is known
  endOfSupport: z.string().optional(), // standard support
  endOfExtendedSupport: z.string().optional(),
  status: z.enum(['current', 'supported', 'extended', 'unsupported', 'announced']),
  highlights: z.array(z.string()).default([]), // what this level unlocks
  losses: z.array(z.string()).default([]), // what is missing, removed or restricted at this level
  requires: z.array(z.string()).default([]),
  note: z.string().optional(),
  src: srcs,
  confidence: Confidence,
})

export const Compat = z.strictObject({
  with: z.string(), // product id
  minVersion: z.string().optional(),
  support: z.enum(['supported', 'limited', 'unsupported']),
  note: z.string().optional(),
  src: srcs,
  confidence: Confidence,
})

export const Category = z.enum([
  // hardware
  'server', 'mainframe', 'storage-array', 'storage-virtualizer', 'tape-library', 'virtual-tape', 'backup-appliance',
  'san-switch', 'san-director', 'san-extension', 'lan-switch', 'router', 'firewall', 'load-balancer', 'wan-optical',
  'expansion', 'management-console', 'adapter', 'rack', 'power', 'cooling', 'drive',
  // software
  'os', 'hypervisor', 'virtualization-management', 'container-platform', 'ha-dr', 'backup', 'cyber-resilience',
  'storage-software', 'file-object-storage', 'database', 'middleware', 'application', 'automation', 'observability',
  'security', 'integration',
  // cloud
  'cloud-provider', 'cloud-compute', 'cloud-storage', 'cloud-network', 'cloud-service',
])

export const Physical = z.strictObject({
  rackUnits: z.number().nonnegative().optional(), // omit for floor-standing
  floorStanding: z.boolean().default(false),
  widthMm: z.number().positive().optional(),
  heightMm: z.number().positive().optional(),
  depthMm: z.number().positive().optional(),
  weightKg: z.number().positive().optional(), // fully configured
  typicalW: z.number().positive().optional(),
  maxW: z.number().positive().optional(),
  powerSupplies: z.string().optional(), // "4 x 2000 W, 2+2"
  inputVoltage: z.string().optional(),
  airflow: z.string().optional(),
  note: z.string().optional(),
  src: srcs,
  confidence: Confidence,
})

export const Product = z.strictObject({
  id: z.string().regex(/^[a-z0-9-]+$/),
  vendor: z.string(),
  family: z.string(),
  name: z.string(),
  category: Category,
  aliases: z.array(z.string()).default([]), // what people type: "S1022", "9105-22A", "power 10 scale out"
  machineTypes: z.array(z.string()).default([]), // "9105-22A"
  status: z.enum(['current', 'withdrawn', 'end-of-support', 'announced']),
  lifecycle: z.strictObject({
    announced: z.string().optional(),
    ga: z.string().optional(),
    withdrawn: z.string().optional(),
    endOfSupport: z.string().optional(),
    note: z.string().optional(),
    src: srcs,
    confidence: Confidence,
  }).optional(),
  oneLiner: z.string().min(15).max(220), // a sentence a CFO understands
  explain: z.string().min(80), // how it works, plain English, 80-200 words
  physical: Physical.optional(),
  specs: z.array(Fact).default([]),
  components: z.array(Component).default([]),
  ports: z.array(Port).default([]),
  strengths: z.array(Claim).default([]),
  limits: z.array(Claim).default([]),
  addOns: z.array(AddOn).default([]),
  versions: z.array(Version).default([]),
  compat: z.array(Compat).default([]),
  capabilities: z.array(z.string()).default([]), // capability ids it provides out of the box
  predecessor: z.string().optional(),
  successor: z.string().optional(),
  ask: z.array(z.string()).default([]), // questions that open a good conversation
})

export const ConceptStep = z.strictObject({
  title: z.string(),
  detail: z.string().min(20),
  where: z.string(), // the component doing the work: "Virtual I/O Server", "FlashSystem node canister"
  latencyUs: z.strictObject({ min: z.number(), max: z.number(), note: z.string().optional() }).optional(),
})

export const Concept = z.strictObject({
  id: z.string().regex(/^[a-z0-9-]+$/),
  title: z.string(),
  domain: z.enum(['compute', 'virtualization', 'storage', 'san', 'lan-wan', 'ha-dr', 'backup', 'cyber', 'cloud', 'automation', 'facility', 'workload', 'os']),
  oneLiner: z.string().min(15).max(240),
  analogy: z.string().min(30), // an everyday picture that is actually accurate
  why: z.string().min(30), // what goes wrong without it
  steps: z.array(ConceptStep).min(2), // the mechanism in order
  parameters: z.array(Fact).default([]), // real limits and numbers
  pitfalls: z.array(Claim).default([]),
  misconceptions: z.array(z.strictObject({ myth: z.string(), truth: z.string() })).default([]),
  products: z.array(z.string()).default([]),
  src: srcs,
})

/** Hard numbers the engine uses. Ids are referenced from code, so they are fixed in registry.ts. */
export const Limit = z.strictObject({
  id: z.string().regex(/^[a-z0-9-]+$/),
  label: z.string(),
  value: z.number(),
  unit: z.string(),
  appliesTo: z.array(z.string()).default([]),
  note: z.string().optional(),
  src: srcs,
  confidence: Confidence,
})

/** What an importer sees in the wild: a real output format with a realistic invented sample. */
export const FormatSample = z.strictObject({
  id: z.string().regex(/^[a-z0-9-]+$/),
  title: z.string(),
  producedBy: z.string(), // exact command or export path
  detect: z.array(z.string()), // regular expressions that identify it
  fields: z.array(z.strictObject({ name: z.string(), meaning: z.string(), mapsTo: z.string().optional() })),
  sample: z.string().min(40),
  gotchas: z.array(z.string()).default([]),
  src: srcs,
  confidence: Confidence,
})

export const CatalogFile = z.strictObject({
  scope: z.string(),
  researchedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  sources: z.array(Source),
  products: z.array(Product).default([]),
  concepts: z.array(Concept).default([]),
  limits: z.array(Limit).default([]),
  formats: z.array(FormatSample).default([]),
  openQuestions: z.array(z.string()).default([]), // what could not be confirmed, stated plainly
})

export type Confidence = z.infer<typeof Confidence>
export type Source = z.infer<typeof Source>
export type Fact = z.infer<typeof Fact>
export type Claim = z.infer<typeof Claim>
export type PortKind = z.infer<typeof PortKind>
export type Port = z.infer<typeof Port>
export type Component = z.infer<typeof Component>
export type AddOn = z.infer<typeof AddOn>
export type Version = z.infer<typeof Version>
export type Compat = z.infer<typeof Compat>
export type Category = z.infer<typeof Category>
export type Physical = z.infer<typeof Physical>
export type Product = z.infer<typeof Product>
export type Concept = z.infer<typeof Concept>
export type ConceptStep = z.infer<typeof ConceptStep>
export type Limit = z.infer<typeof Limit>
export type FormatSample = z.infer<typeof FormatSample>
export type CatalogFile = z.infer<typeof CatalogFile>
