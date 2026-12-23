# Data Center Builder Implementation Plan

> **For agentic workers:** each task below is owned by one agent. Read the spec, this header, your task, and the contracts it
> names. Work test-first. Touch only the files your task lists. Do not run git commands; the orchestrator reviews and commits.

**Goal:** Paste a client's environment, see it as a real data center, follow the data, break it, and compare it with where it could go.

**Architecture:** A sourced JSON catalog and a typed `Environment` feed pure engine functions (layout, flows, drills, findings,
options). The layout engine emits one `Scene` in metres, read by both the three.js view and a Blender render script. No server.

**Tech Stack:** TypeScript 7, React 19, three.js with react-three-fiber, Zustand, Zod 4, Vite, Vitest; Python with `bpy` 5.3.

**Spec:** `docs/superpowers/specs/2026-12-22-data-center-builder-design.md`

## Global Constraints

- Contracts, already written: `src/catalog/schema.ts`, `src/catalog/registry.ts`, `src/model/environment.ts`, `src/engine/scene.ts`.
  Extend one only if your task cannot work without it, and say so in your report.
- Client data never leaves the browser unless the reader presses "Let Claude read it", which exists only on the claude.ai page and
  says what it sends. No other network calls, no telemetry, no remote fonts at run time.
- Engine and importer are pure: no DOM, no clock, no randomness. Callers pass `today: string` (ISO date) where time matters.
- Facts come from the catalog. Code never hard-codes a product fact; it reads `catalog.limit(id, fallback)` or product fields,
  and copes with a product that is missing or half filled in.
- Every sentence a client could read is plain, specific and free of hype. Limits are stated as openly as strengths.
- No manufacturer logos or copied artwork. No prices.
- Tests use `tests/fixtures.ts` (`northgate()`); add environments there only if several tests need them.
- `npx tsc --noEmit` and `npx vitest run` stay clean.

## Review Focus

1. A paste that is mostly noise (email signature, headings, blank lines): nothing invented, unread lines listed.
2. An unrecognised product: still appears, labelled as the client labelled it, as a generic box, with no made-up specs.
3. An environment with one site, no links, or no workloads: every screen renders and says what is missing.
4. Two devices with the same name, or names with odd characters: ids stay unique, links go to the right one.
5. A very large paste (2,000 VMs): parses in under two seconds; the scene still draws.

---

### Task 1: Research catalog
**Files:** `catalog/*.json`. **Produces:** catalog per `docs/research-guide.md`; checker reports no errors. Two workflow runs:
scopes that do not depend on IBM sites, then IBM scopes. Each file is written by one agent and challenged by another.
- [ ] `tests/catalog.test.ts`: every file parses, ids unique, sources resolve, every registry product exists or is explained in `openQuestions`.

### Task 2: Layout, cabling, facilities
**Files:** `src/engine/layout.ts`, `src/engine/cabling.ts`, `src/engine/facilities.ts`, `src/engine/models.ts`, `tools/export-scene.ts`; tests beside names in `tests/`.
**Consumes:** `Environment`, `Catalog`, `ModelManifest`.
**Produces:**
- `modelFor(device: Device, catalog: Catalog): { key: string; size: Vec3; rackUnits: number }`, falls back to a generic model by category.
- `completeRacks(env, catalog): Environment` assigns rack and rack unit to every rackable device lacking one.
- `buildScene(env, catalog, manifest: ModelManifest): Scene`
- `facilities(env, catalog): { siteId; rackUnitsUsed; rackUnitsTotal; watts; btuPerHour; kg; unknownPower: string[] ; racks: {rackId; units; watts; kg; warnings: string[]}[] }[]`
- [ ] Tests: no two devices overlap in a rack; heavy equipment sits below light; client-given `u` is honoured; a full rack spills to a new rack marked assumed; every cable starts and ends within 5 cm of a port anchor on its device; cables never pass through a rack other than via its side channel; fabric A and B take different sides; unknown wattage is listed, not counted as zero silently; one-site and zero-link environments work; 200 devices lay out in under 200 ms.

### Task 3: Data flows
**Files:** `src/engine/graph.ts`, `src/engine/flows.ts`.
**Produces:**
- `graph(env, failed?: Set<string>)` with `path(aDeviceId, bDeviceId, purposes, fabric?): Link[] | null`
- `type FlowKind = 'read-hit' | 'read-miss' | 'write' | 'replicated-write' | 'async-replication' | 'snapshot' | 'backup' | 'restore' | 'user-transaction'`
- `flowsFor(env, workloadId): FlowKind[]` only those the environment can actually do
- `flow(env, catalog, workloadId, kind): Flow` where `Flow = { kind; title; summary; hops: Hop[]; totalUs: {min; max}; caveats: string[] }`
- `Hop = { deviceId; toDeviceId?; linkId?; partitionId?; component?: ComponentKind; title; what; why; us?: {min; max}; basis: 'catalog'|'physics'|'typical' }`
- [ ] Tests: a read on `northgate` visits PRODI, VIOS1, a switch, V5030 and returns, in order; no VIOS hop when storage is native; a synchronous write includes the round trip to the second site and waits for it, an asynchronous one does not wait; distance latency equals distance times two times the catalog limit; no replicated flow is offered without a protection; totals equal the sum of the hops on the waiting path.

### Task 4: Drills
**Files:** `src/engine/drills.ts`, `src/engine/resilience.ts`.
**Produces:**
- `type Fault = {kind:'device'|'site'|'fabric'|'power-feed'|'partition'|'link'; id: string} | {kind:'ransomware'; dwellDays: number} | {kind:'admin-error'; partitionId: string}`
- `drill(env, catalog, faults: Fault[]): DrillResult` = `{ workloads: { workloadId; status:'unaffected'|'degraded'|'interrupted'|'down'; lostRedundancy: string[]; cause: string; recovery?: {via: string; protectionId?; steps: {title; minutes:{min;max}; basis}[]; rpoMin: {min;max}|null; rtoMin:{min;max}|null}; meetsRpo?: boolean; meetsRto?: boolean }[]; timeline: {atMin; title; detail; tone}[]; headline: string }`
- `singlePointsOfFailure(env, catalog): { id; kind; workloads: string[]; why: string }[]`
- [ ] Tests: losing SAN-A leaves northgate workloads degraded, losing both is down; losing PROD-S924 takes JD Edwards down and recovery is tape restore with data loss up to 24 h; losing Columbus likewise with restore onto OLD-S814 flagged as too small; ransomware ignores online copies that are not immutable; adding an immutable snapshot changes that; never-tested recovery is reported as unproven; estimates always carry a range and a basis.

### Task 5: Findings and options
**Files:** `src/engine/findings/*.ts`, `src/engine/options/*.ts`, `src/engine/compare.ts`.
**Produces:**
- `findings(env, catalog, today): Finding[]`, `Finding = { id; ruleId; title; severity:'critical'|'high'|'medium'|'low'|'strength'; area; evidence:{kind; id; note}[]; consequence; confidence:'certain'|'likely'|'ask'; question?; closes: string[] /* option ids */; src: {owner; ids: string[]}[] }`
- `options(env, catalog, today): Option[]`, `Option = { id; title; pitch; closes: string[]; gains: string[]; tradeoffs: string[]; prerequisites: {text; met: boolean|'unknown'}[]; effort:'days'|'weeks'|'months'; disruption; alternatives: string[]; adds: CapabilityId[]; apply(env): Environment }`
- `capabilities(env, catalog): Map<CapabilityId, {have: boolean; by: string[]}>`
- `compare(before, after, catalog, today)`: capability, finding, drill and facility deltas
- [ ] Rules cover: support dates for hardware, OS and software; OS level unsupported on target hardware; second site absent or not replicating; single fabric, switch, VIOS, HMC, firewall, power feed; no immutable, offline or offsite copy; retention shorter than typical dwell time; untested recovery; RPO and RTO targets missed; storage nearly full; synchronous distance exceeded; speed mismatch; one server holding every mission workload; no automation, monitoring or MFA evidence (asked as questions, never asserted); strengths worth saying aloud.
- [ ] Tests: each rule has a case that fires and one that stays silent; absence of evidence yields `ask`, not `certain`; every option applied to its triggering environment closes the finding it claims to, leaves `checkReferences` empty, and passes `Environment.parse`.

### Task 6: Importer
**Files:** `src/import/*.ts`, `src/samples/*.ts`.
**Produces:**
- `importText(text: string, catalog: Catalog): ImportResult` = `{ env: Environment; format: {id; title; lines:[number, number]}[]; understood: {line; text; as: string; objectIds: string[]}[]; assumed: {objectId; text}[]; unread: {line; text}[]; questions: string[] }`
- `aiPrompt(text): string` and `importJson(text): ImportResult`
- `SAMPLES: { id; title; blurb; text: string }[]`: pasted text, not hand-built objects, so samples exercise the importer
- [ ] Tests: every `formats` sample in `catalog/import-formats.json` parses with its key objects found; mixed pastes merge (HMC plus storage plus notes) without duplicates; Review Focus 1, 2, 4 and 5; negations ("no DR", "we don't replicate") never create the thing negated.

### Task 7: Hardware models
**Files:** `tools/blender/*.py`, `public/models/*.glb`, `public/models/manifest.json`, `public/textures/*`.
**Consumes:** physical dimensions from the catalog, frame convention in `src/engine/scene.ts`.
**Produces:** about 45 models covering every hardware category plus generics; `manifest.json` typed as `ModelManifest`; front and rear images for rack elevations.
- [ ] `tests/models.test.ts`: every key `modelFor` can return exists; sizes within 2 mm of the catalog; every part node in the manifest exists in the GLB; ports lie on the front or rear face; total download under 25 MB.

### Task 8: Data center renders
**Files:** `tools/blender/render_scene.py`, `public/renders/*`.
**Consumes:** `Scene` JSON from `npm run scene:export` or the app's export button.
**Produces:** `render_scene.py --scene scene.json --shot overview|aisle|rack:<id>|device:<id>|flow --out file`.

### Task 9: Web app
**Files:** `src/ui/*`, `src/scene/*`, `index.html`. **Consumes:** everything above.
**Produces:** Build, Explore, Flow, Drill, Improve, Library, Brief. Driven end to end in a real browser at laptop and projector sizes.

### Task 10: Review and release
- [ ] Independent review of the branch against the spec; fixes; README; draft pull request; private live link.
