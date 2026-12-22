# Data Center Builder: design

Date: 2026-12-22. Status: approved to execute (the brief was "plan it out first in depth and then execute").

## Why this exists

IBM sellers and business partners talk with clients about infrastructure that nobody in the room can see.
The environment lives in a spreadsheet, an HMC, somebody's memory and a Visio file from 2019. The seller
describes Safeguarded Copy or HyperSwap in words, the client nods, and the gap that matters ("your only
backup is in the same rack as production") never becomes visible.

This tool makes the environment visible. Paste in what the client has, and it becomes a data center you can
walk through, open up, follow a transaction through, break on purpose, and improve.

**Success looks like:** in a one-hour client meeting a seller pastes an inventory, the client recognises their
own data center within a minute, corrects two things live, watches what happens when the production site
fails, and leaves with a brief that says what they have, what it exposes them to, and what the options are.

## Goals

1. **Model real infrastructure faithfully.** Real products, real dimensions, real rack units, real ports,
   real internals. Each one opens down to processors, memory, drives, adapters, fans and power supplies.
2. **Explain each thing honestly.** What it is, what it is good at, where it is weak, what each hardware or
   software add changes, what each OS level unlocks or loses. Every fact carries a source and a confidence.
3. **Build from a paste.** Notes, CSV, HMC output, Storage Virtualize CLI output, RVTools export. Show what was
   understood, what was assumed and what was ignored.
4. **Make the abstract visible.** Follow a read, a write, a replicated write, a backup and a restore through
   the client's own equipment, hop by hop, with the time each hop takes and why.
5. **Break it safely.** Fail a power feed, a fabric, a server, a storage array, a site, or drop ransomware in.
   See which workloads stop, what recovers them, how long it takes, how much data is gone.
6. **Show where they could go.** Findings with evidence from their own environment, options that close them,
   the trade-offs of each option, and a side-by-side of today and proposed.
7. **Cover IBM first, then the rest.** Power, Z and LinuxONE, FlashSystem, DS8000, tape, SAN; then the x86, storage,
   network and cloud equipment that sits beside it in real data centers.

## Non-goals

- Pricing, quoting or an order configurator. Prices are not public and change; a wrong price in front of a
  client is worse than none. IBM's own configurators and sizing tools remain the authority for an order.
- Live connection to client systems. Nothing logs in to anything.
- A performance benchmark. Latencies are shown as sourced ranges that explain a mechanism, not promises.

## What would make this a failure even if it works

- **A wrong fact stated confidently in front of a client.** Hence sources, confidence labels, a verification pass,
  and visible "assumed" markers on anything the paste did not say.
- **It reads as a pitch.** Limits and trade-offs are first-class. Options include "keep what you have" and
  non-IBM paths where they are realistic. Trust is the product.
- **Client data leaks.** Everything runs in the browser. There is no server and no telemetry. Files are saved
  by the user, to the user's disk. One exception, and only on the claude.ai page: the button "Let Claude read it" sends the
  notes to Claude in the reader's own account, after saying so. Without the button nothing is sent, and a copy of the app
  hosted anywhere else does not have it.

## Approaches considered

| | A. Static web app, shared scene file, Blender for assets and renders | B. Unity or Unreal application | C. Blender-only pipeline |
|---|---|---|---|
| In a client meeting | A link or a folder; opens on any laptop | Install or a heavy web build | Images and films only; no "what if" |
| Editing live | Yes | Yes | No |
| Visual quality | Good live, excellent in renders | Excellent | Excellent |
| Client data | Stays in the browser | Stays on the machine | Stays on the machine |
| Partners extending it | JSON catalog and TypeScript | Engine skills needed | Python and Blender skills |

**Chosen: A.** The tool must be interactive in a meeting and open without an install. Blender is used where it is best:
building the hardware models, and producing presentation-grade renders of a specific client's data center from the same
scene file the web app uses. One layout engine feeds both, so the picture and the live view always agree.

## Shape of the system

```
 pasted text ──► importer ──► Environment (JSON) ──► engine ──► findings, options, drills, data paths
                                   │                    ▲
                                   ▼                    │
                              layout engine        catalog (sourced JSON)
                                   │
                                   ▼
                              Scene (JSON: racks, devices, ports, cable routes, in metres)
                              ├──► three.js live view  ◄── GLB models ◄── Blender asset scripts
                              └──► Blender render script ──► stills and flow film
```

### 1. Catalog: `catalog/*.json`

One file per research scope, all validated against one Zod schema (`src/catalog/schema.ts`). A product has identity
(aliases and machine types, which the importer matches on), lifecycle, physical size and power, specs, components, ports,
strengths, limits, add-ons with what each unlocks, version history, compatibility, and questions worth asking the client.
A concept is an explainer: one line, an analogy, the mechanism as ordered steps, real parameters, pitfalls.
Each fact cites source ids and is `verified` (read in a primary source), `reported` (secondary source or search summary)
or `estimated`. The UI shows which.

### 2. Environment: `src/model/environment.ts`

Sites, racks, devices, partitions, workloads, links, protections and installed software. Every object can carry
`origin` (the pasted line it came from) and `assumed` (fields the tool filled in, with the reason).

### 3. Engine: `src/engine/*`, pure functions, no UI

- **layout** packs racks (heavy low, switches high, power and weight limits), places racks in hot and cold aisles,
  and routes cables from real port positions through rack side channels and overhead trays.
- **connect** checks a link: the speeds both ports share, the optics and fiber it needs, how far that reaches, buffer credits over
  distance. Dual fabrics and path counts are findings; new links are proposed by the options that need them.
- **findings** runs independent rules over the environment. Each finding names its evidence objects, the business
  consequence in plain words, its confidence, and the options that close it.
- **options** are transforms `Environment → Environment` with prerequisites, gains, trade-offs, and alternatives.
- **drills** fail components, then recompute reachability for every workload and derive recovery path, RPO and RTO.
- **flows** derive the hop list for read, write, replicated write, snapshot, backup and restore from actual links.
- **facilities** totals rack units, kW, heat, weight against limits.

### 4. Importer: `src/import/*`

Format detection, then a parser per format, then a merge into one Environment, then sensible completion (fabrics, HMC,
racks) marked as assumed. The result is a review screen: understood, assumed, not understood. A last-resort path gives the
user a prompt and schema to run through whatever AI tool their company approves, and accepts the JSON back. The app itself
sends nothing by itself. On the claude.ai page a button can do the same step with the reader's own Claude account, when they press it.

### 5. Hardware models: `tools/blender/*`

Parametric Python that builds each hardware family from shared parts at true dimensions, with named nodes and custom
properties (`part`, `explode`, `port`) that survive glTF export. The web app uses the names to open a machine, label parts,
and find where cables attach. No manufacturer logos or copied artwork: shapes and proportions are represented, not branded.

### 6. Web app: `src/ui`, `src/scene`

Screens follow the meeting: **Build** (paste, review, edit), **Explore** (walk, open, read), **Flow** (follow data),
**Drill** (break it), **Improve** (findings, options, before and after), **Library** (everything the tool knows),
**Brief** (what the client takes away; prints to PDF). Presenter controls stay out of the client's view.

## Constraints and calls made

- React, TypeScript, Vite, three.js through react-three-fiber, Zustand, Zod, Vitest. Relative asset paths, so the build
  runs from any static host or folder server.
- Metric in the engine, both unit systems in the UI.
- Sample environments ship with the tool so it can be shown before any client data exists. All sample companies are invented.
- Not affiliated with or endorsed by IBM; product names are used to identify products. The app says so.

## Quality bar

- Every engine rule, option, drill and parser has tests, including cases where it must stay silent.
- Catalog validation runs in the test suite: schema, unique ids, resolvable references, sourced facts.
- High-risk facts (support dates, distance and latency limits, OS and hardware compatibility) get an independent
  adversarial check against primary sources.
- Every screen is driven in a real browser before it is called done.
