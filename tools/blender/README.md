# Hardware models

Python that builds every 3D machine in the app. The output is `public/models/<key>.glb`, one file per machine, plus
`public/models/manifest.json` (sizes, parts, ports) and `public/textures/<key>-front.webp` and `-rear.webp`.

Shapes come from published dimensions and service documents. They carry no manufacturer logos, artwork or brand text.
IBM machines, other vendors' machines and network equipment are told apart by proportion, finish and the colour of the
parts a technician touches.

## Install

Blender runs as an ordinary Python package, so the Blender application is not needed. It wants one exact Python version;
`pip` says which if yours does not match.

```sh
python3 -m venv .blender
.blender/bin/pip install bpy numpy pillow
```

The exporter may print errors about Draco or meshopt libraries. They are harmless: these files use no compression.

## Build

```sh
.blender/bin/python tools/blender/build_models.py                 # everything, under two minutes
.blender/bin/python tools/blender/build_models.py x86-2u          # one or a few
.blender/bin/python tools/blender/build_models.py --check x86-2u  # list problems, write nothing

.blender/bin/python tools/blender/render_models.py elevations x86-2u          # front and rear pictures (slow)
.blender/bin/python tools/blender/render_models.py sheet /tmp/look x86-2u     # front, rear and opened views to look at

npx vitest run tests/models.test.ts     # sizes, parts, ports, triangle count, download size
npx tsx tools/blender/dims.ts           # models more than 5 percent away from the size in the catalog
```

Lines starting with `!` in the build output need fixing: a wrong size, a part through the cover, a port that is not on the
front or rear, or two faces in the same plane, which flicker on screen.

## Files

| File | Holds |
| --- | --- |
| `geometry.py` | Materials, the `Geo` mesh builder, the `Model` class, checks and export |
| `kit.py` | Shared parts: chassis, bezels, drives, fans, supplies, processors, memory, adapters, ports |
| `servers.py`, `storage.py`, `network.py`, `tape.py` | Machines that go in racks, and tape libraries |
| `cabinets.py` | Mainframes and other machines that are a cabinet of their own |
| `building.py` | Racks, power, cooling, and plain boxes for devices nobody could identify |
| `model-specs.json` | Key, size and purpose of every model, written out from `src/engine/model-keys.ts` |

## Conventions

- Metres. The origin is the middle of the bottom front edge. X is to the right when facing the front, Y is up, the front
  faces +Z and the body runs towards -Z.
- The model fills the size in `model-specs.json` exactly. Handles and connectors are inside that size.
- Mounting ears sit 18 to 20 mm behind the front, so machines line up on the rack's rails.
- Switches that mount with their ports to the rear aisle have their ports at the rear.
- In `rack-42u`, `railY` is the height of the first rack unit and `railZ` is how far equipment fronts sit behind the
  rack's front.
- Each separable part is one node with these custom properties:
  - `part`: its id, `component`: one of `ComponentKind` in `src/catalog/schema.ts`, `label`: plain English
  - `explode`: how far to move it when the machine opens. Add it to the node's own position.
  - `inside`: true when it cannot be seen until the machine is opened
- Aim for 15 to 60 parts and stay under 25,000 triangles. Parts with the same shape share one mesh.

## Add a machine

1. Add the key, size and purpose to `MODELS` in `src/engine/model-keys.ts`, and the same entry to `model-specs.json`.
2. Write a function in the file for its family. The kit does most of the work:

```python
@builds('my-server-2u')
def my_server(m: Model):
    st, h, d = style('generic'), m.h, m.d
    m.part('chassis', 'chassis', 'Chassis', ears(st, h).add(tray(st, h, d)))
    m.part('cover', 'chassis', 'Top cover', lid(st, h, d), explode=(0, 0.42, 0))
    m.part('front', 'chassis', 'Front bezel', end_caps(st, h).add(mesh_bezel(st, 0.436, h)), explode=(0, 0, 0.40))
    lay_out(m, 'fan', 'fan', 'Fan', 'Fans', fan(0.060, 0.070, 0.050, st), spread(6, 0.068, 0.006, -0.200),
            explode=(0, 0.17, 0.05), inside=True)
    lay_out(m, 'psu', 'psu', 'Power supply', 'Power supplies', psu(0.073, 0.040, 0.230, st),
            [(0.180, 0.004, -d), (-0.180, 0.004, -d)], explode=(0, 0, -0.30), turn=180, ports=lambda n: f'psu{n}-')
```

   `turn=180` faces a part to the rear. `ports=` records the ports drawn on it; each kit part that has connectors adds
   them itself. `lay_out` numbers repeated parts for people: "Fan 3 of 6".
3. Build it, fix anything marked `!`, then look at the sheet. Compare it with photographs of the real rear panel: that is
   the side people who rack equipment know best.
4. Render its elevations and run the test.
