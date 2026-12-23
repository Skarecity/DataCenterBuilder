# Data Center Builder

Paste in what a client runs today and it becomes a data center you can walk through. Open a machine, follow a
write from the application to flash and back, take away a building and see what survives, then compare today
with what could be. It is made for IBMers and business partners to use in the room with a client.

![A Power S1024 slid out of its rack with its lid, fans, memory, adapters and drives lifted apart](docs/images/open-machine.jpg)

Everything runs in the browser. There is no server, no sign-in and no telemetry, so a client's environment does not
leave the laptop. The one exception is a button: where the page is opened on claude.ai, **Let Claude read it** sends the
pasted notes to Claude on the reader's own account, and only when it is pressed. It shows no prices.

## Run it

```bash
npm install
```

```bash
npm run dev
```

`npm run build` writes a folder, `dist`, that works from any web server.

## The screens

| Screen | What it is for |
|---|---|
| **Build** | Paste notes, a spreadsheet, or command output. It shows what it understood, what it assumed, and what it could not read. Correct it by hand. |
| **Explore** | The hall in 3D. Click a rack, then a machine, then open it down to its processors, memory, drives and adapters. |
| **Follow the data** | One read, write, snapshot, backup or user request, hop by hop through the client's own equipment, with the time each hop takes and why it exists. |
| **Break it** | Fail a site, a fabric, a power feed or any machine, or start a ransomware attack. See what stops, what brings it back, how long that takes and how much work is lost. |
| **Improve** | What is exposed, with evidence from their environment, and options that change it, including the trade-offs of each. Switch between today and proposed. |
| **Brief** | The leave-behind. Print it, or save it as one page to email. |
| **Library** | Every product and idea with its specifications, strengths, limits and sources. |

## What Build can read

HMC `lssyscfg` and `lshwres`, Storage Virtualize `lssystem`, `lsvdisk` and related commands, RVTools exports,
`prtconf`, IBM i screens, switch output, CSV, and plain notes such as "2 x S924 in Columbus, DR in Dayton".
**Copy a prompt for an AI assistant** on that screen turns anything else into the tool's own format.

## Where the facts come from

`catalog/*.json` holds the research, one file per subject. Every fact lists its sources and one of three labels,
which the screens show beside it:

- **read at source**: read in the vendor's own document.
- **reported**: from a secondary source or a search summary.
- **estimate**: reasoned from similar products. Confirm it before a client relies on it.

`docs/research-guide.md` is the standard for adding to it. `npm run catalog:check` checks the files.

Findings, recovery times and latencies are worked out from the environment by the rules in `src/engine`.
They are there to start the right conversation, not to size an order: use IBM's own configurators and sizing tools
for that.

## How it is put together

```
paste ──► src/import ──► environment ──► src/engine ──► scene ──► src/scene (browser, three.js)
                          (src/model)        ▲              └────► tools/blender (stills and film)
                                          catalog/
```

- `src/model/environment.ts` defines the environment. Saved files use the same shape.
- `src/engine` is plain functions with no user interface: layout, cabling, power and weight, data flows, failure drills,
  findings and options.
- `src/engine/scene.ts` is the one description of the room. The browser and Blender both draw it, so they agree.
- `public/models` holds the machines, built by script in Blender from published dimensions. They are original
  models without manufacturer logos.

## Blender renders

| Two buildings and the line between them | Standing in the aisle |
|---|---|
| ![Production and recovery rooms joined by a fiber](docs/images/overview.jpg) | ![A mainframe on the left and open racks on the right](docs/images/aisle.jpg) |

![A pulse of light leaves a server, crosses the overhead tray to a storage switch and lands on a flash array](docs/images/write-to-flash.gif)

Choose **Save for Blender** on the Brief screen, or export one from a saved environment:

```bash
npm run scene:export -- client.json scene.json
```

```bash
python tools/blender/render_scene.py --scene scene.json --shot aisle --out aisle.png
```

Shots are `overview`, `aisle`, `site:ID`, `rack:ID`, `device:ID` (add `--open` to take it apart) and `flow`, which makes a film of
data crossing the links you name. Add `--draft` for a quick look. `tools/blender/README.md` covers setup and rebuilding the models.

## Tests

```bash
npm test
```

Place names and distances come from [GeoNames](https://www.geonames.org), under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

Not affiliated with or endorsed by IBM or any other manufacturer. Product names are used only to identify products.
