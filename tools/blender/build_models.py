"""Build the 3D hardware models.

  python tools/blender/build_models.py                  every model in model-specs.json
  python tools/blender/build_models.py x86-2u hmc-1u    only these
  python tools/blender/build_models.py --check          build in memory and list problems, write nothing

Writes public/models/<key>.glb and public/models/manifest.json (typed as ModelManifest in src/engine/scene.ts).
"""
from __future__ import annotations

import importlib
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
ROOT = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(ROOT, 'public', 'models')

from geometry import Model  # noqa: E402
from kit import BUILDERS  # noqa: E402

FAMILIES = ('servers', 'storage', 'network', 'tape', 'cabinets', 'building')  # each registers its machines when imported


def specs() -> dict:
    with open(os.path.join(HERE, 'model-specs.json')) as f:
        return json.load(f)


def load_families():
    for name in FAMILIES:
        if os.path.exists(os.path.join(HERE, f'{name}.py')):
            importlib.import_module(name)


def build(key: str, spec: dict) -> Model:
    fn, options = BUILDERS[key]
    m = Model(key, spec)
    fn(m, **options)
    return m


def main(argv):
    check = '--check' in argv
    wanted = [a for a in argv if not a.startswith('--')]
    table = specs()
    load_families()
    unknown = [k for k in wanted if k not in table]
    missing = [k for k in table if k not in BUILDERS]
    if unknown:
        sys.exit(f'Not in model-specs.json: {", ".join(unknown)}')
    keys = wanted or [k for k in table if k in BUILDERS]
    path = os.path.join(OUT, 'manifest.json')
    manifest = {}
    if wanted and os.path.exists(path):
        with open(path) as f:
            manifest = json.load(f)
    os.makedirs(OUT, exist_ok=True)
    total = trouble = 0
    for key in keys:
        t = time.time()
        m = build(key, table[key])
        problems = m.problems()
        trouble += len(problems)
        size = 0
        if not check:
            size = os.path.getsize(m.export(OUT))
            manifest[key] = m.info()
        total += size
        print(f'{key:22} {len(m.parts):3} parts {m.triangles():6} triangles {len(m.ports):4} ports {size / 1024:6.0f} kB {time.time() - t:5.1f} s')
        for p in problems[:None if check else 6]:
            print('    !', p)
    if not check:
        ordered = {k: manifest[k] for k in table if k in manifest}
        with open(path, 'w') as f:  # one line per model keeps diffs readable
            f.write('{\n' + ',\n'.join(f'{json.dumps(k)}: {json.dumps(v, separators=(",", ":"))}' for k, v in ordered.items()) + '\n}\n')
        print(f'{len(keys)} models, {total / 1e6:.1f} MB')
    if missing:
        print('No builder yet for:', ', '.join(missing))
    return trouble


if __name__ == '__main__':
    main(sys.argv[1:])
