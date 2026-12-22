"""Renders a client's data center from the scene file the app saves ("Save for Blender").

    python render_scene.py --scene scene.json --shot overview --out overview.png
    python render_scene.py --scene scene.json --shot site:dr --out dr.png
    python render_scene.py --scene scene.json --shot rack:r1 --side rear --out rack.png
    python render_scene.py --scene scene.json --shot device:p9 --open --out open.png
    python render_scene.py --scene scene.json --shot flow --links l12,l3 --out flow.mp4

The scene file is metric with Y up, as in the browser. Blender has Z up, so (x, y, z) becomes (x, -z, y).
Models come from public/models, the same files the browser loads.
"""
import argparse
import json
import math
import subprocess
import sys
import tempfile
from pathlib import Path

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[2]
MODELS = ROOT / 'public' / 'models'

# Cable colours follow real jackets; keep in step with src/scene/palette.ts.
CABLES = {
    'fc-a': '#00a5b0', 'fc-b': '#a3479c', 'ficon': '#7fa800', 'lan': '#2c6fd6', 'backup': '#e9762b', 'replication': '#eeb200',
    'wan': '#c99700', 'cloud': '#4ba3dd', 'mgmt': '#7d8b91', 'sas': '#5b6b72', 'power-a': '#c93a30', 'power-b': '#30383b',
}


def to_blender(p):
    return Vector((p[0], -p[2], p[1]))


def linear(hex_colour):
    channels = [int(hex_colour[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in channels) + (1.0,)


def material(name, colour, rough=0.6, metal=0.0, emit=0.0):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    m = bpy.data.materials.new(name)
    if m.node_tree is None:  # needed before Blender 6
        m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = linear(colour)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if emit:
        b.inputs['Emission Color'].default_value = linear(colour)
        b.inputs['Emission Strength'].default_value = emit
    return m


def box(name, size, centre, mat, bevel=0.0):
    """size and centre in scene coordinates (width, height, depth)."""
    w, h, d = size
    mesh = bpy.data.meshes.new(name)
    v = [(x * w / 2, y * d / 2, z * h / 2) for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)]
    mesh.from_pydata(v, [], [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)])
    mesh.materials.append(mat)
    o = bpy.data.objects.new(name, mesh)
    o.location = to_blender(centre)
    bpy.context.scene.collection.objects.link(o)
    if bevel:
        b = o.modifiers.new('bevel', 'BEVEL')
        b.width = bevel
        b.segments = 2
    return o


def floor_material():
    m = bpy.data.materials.new('raised floor')
    if m.node_tree is None:
        m.use_nodes = True
    n, link = m.node_tree.nodes, m.node_tree.links
    brick, coord = n.new('ShaderNodeTexBrick'), n.new('ShaderNodeTexCoord')
    brick.offset = 0
    for key, value in {'Color1': linear('#d3d9da'), 'Color2': linear('#c9d0d2'), 'Mortar': linear('#7f8b8f'), 'Scale': 1.0, 'Mortar Size': 0.004, 'Brick Width': 0.6, 'Row Height': 0.6}.items():
        brick.inputs[key].default_value = value
    link.new(coord.outputs['Object'], brick.inputs['Vector'])
    link.new(brick.outputs['Color'], n['Principled BSDF'].inputs['Base Color'])
    n['Principled BSDF'].inputs['Roughness'].default_value = 0.34
    return m


class Library:
    """Each GLB is imported once and then instanced, so a hall of two hundred servers stays light."""

    def __init__(self):
        self.collections = {}

    def collection(self, key):
        if key in self.collections:
            return self.collections[key]
        path = MODELS / f'{key}.glb'
        if not path.exists():
            self.collections[key] = None
            return None
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=str(path))
        made = [o for o in bpy.data.objects if o not in before]
        c = bpy.data.collections.new(key)
        for o in made:
            for old in list(o.users_collection):
                old.objects.unlink(o)
            c.objects.link(o)
        self.collections[key] = c
        return c

    def place(self, key, position, rotation, size, name):
        c = self.collection(key)
        if c is None:
            centre = (position[0] - math.sin(rotation) * size[2] / 2, position[1] + size[1] / 2, position[2] - math.cos(rotation) * size[2] / 2)
            o = box(name, size, centre, material('unknown', '#39434a', 0.5, 0.4))
            o.rotation_euler = (0, 0, rotation)
            return o
        o = bpy.data.objects.new(name, None)
        o.instance_type, o.instance_collection = 'COLLECTION', c
        o.location, o.rotation_euler = to_blender(position), (0, 0, rotation)
        bpy.context.scene.collection.objects.link(o)
        return o


def rounded(points, radius=0.07, steps=5):
    p = [to_blender(q) for q in points]
    p = [q for i, q in enumerate(p) if i == 0 or (q - p[i - 1]).length > 1e-4]
    if len(p) < 3:
        return p
    out = [p[0]]
    for before, at, after in zip(p, p[1:], p[2:]):
        a, b = before - at, after - at
        r = min(radius, a.length / 2, b.length / 2)
        a, b = at + a.normalized() * r, at + b.normalized() * r
        out += [a * (1 - t) ** 2 + at * 2 * (1 - t) * t + b * t ** 2 for t in (s / steps for s in range(steps + 1))]
    return out + [p[-1]]


def cable(points, kind, radius, bright=True):
    curve = bpy.data.curves.new('cable', 'CURVE')
    curve.dimensions, curve.bevel_depth, curve.bevel_resolution = '3D', radius, 2
    pts = rounded(points)
    s = curve.splines.new('POLY')
    s.points.add(len(pts) - 1)
    for sp, q in zip(s.points, pts):
        sp.co = (*q, 1)
    curve.materials.append(material(f'cable {kind}', CABLES.get(kind, '#888888'), 0.45) if bright else material('cable quiet', '#b9c1c4', 0.6))
    o = bpy.data.objects.new('cable', curve)
    bpy.context.scene.collection.objects.link(o)
    return pts


def label(text, at, size, colour='#151b1d'):
    c = bpy.data.curves.new('label', 'FONT')
    c.body, c.size = text, size
    c.materials.append(material(f'ink {colour}', colour, 0.8))
    o = bpy.data.objects.new('label', c)
    o.location, o.rotation_euler = to_blender(at), (math.radians(55), 0, 0)
    bpy.context.scene.collection.objects.link(o)


def frame_rack(r):
    w, h, d = r['size']
    steel, x0, z0 = material('rack steel', '#1b2124', 0.45, 0.5), r['position'][0], r['position'][2]
    turned = math.cos(r['rotationY'])  # rows face each other, so racks are at 0 or 180 degrees
    side = math.sin(r['rotationY'])

    def at(x, y, z):  # rack-local to scene
        return (x0 + x * turned + z * side, r['position'][1] + y, z0 - x * side + z * turned)
    quarter = abs(side) > 0.5
    dims = (lambda a, b, c: (c, b, a)) if quarter else (lambda a, b, c: (a, b, c))
    for x in (-1, 1):
        for z in (-0.022, -d + 0.022):
            box('post', dims(0.045, h, 0.045), at(x * (w - 0.045) / 2, h / 2, z), steel, 0.003)
        box('side', dims(0.004, h - 0.08, d - 0.09), at(x * (w - 0.004) / 2, h / 2, -d / 2), steel)
    for y, t in ((0.025, 0.05), (h - 0.015, 0.03)):
        box('cap', dims(w, t, d), at(0, y, -d / 2), steel, 0.004)


CUT = 1.15  # walls are drawn cut low, as an architect cuts a model


def build(scene, quiet, radius, whole_walls=False, from_behind=False):
    """from_behind leaves out the back wall and what stands outside it, which would block a close look at the rear."""
    lib = Library()
    white, plinth, tray = material('wall', '#f4f6f6', 0.9), material('plinth', '#9aa6aa', 0.8), material('tray', '#a3adb1', 0.35, 0.8)
    cut = material('cut edge', '#59666b', 0.9)
    floor, cloud = floor_material(), material('cloud pad', '#c5dfee', 0.25)
    for s in scene['sites']:
        (x, y, z), (w, h, d) = s['origin'], s['size']
        box('floor', (w, 0.02, d), (x, y - 0.01, z), cloud if s['kind'] == 'cloud' else floor)
        box('plinth', (w + 0.1, 0.28, d + 0.1), (x, y - 0.17, z), plinth, 0.01)
        label(s['name'], (x - w / 2, y - 0.3, z + d / 2 + 0.62), 0.3)
        if s['kind'] != 'cloud':
            t = h if whole_walls else min(h, CUT)
            if not from_behind:
                box('back wall', (w + 0.2, t, 0.1), (x, y + t / 2, z - d / 2 - 0.05), white)
                box('cut edge', (w + 0.2, 0.008, 0.1), (x, y + t + 0.004, z - d / 2 - 0.05), cut)
            box('side wall', (0.1, t, d), (x - w / 2 - 0.05, y + t / 2, z), white)
            box('cut edge', (0.1, 0.008, d), (x - w / 2 - 0.05, y + t + 0.004, z), cut)
        for i in range(max(1, round(w / 2.6))):
            light = bpy.data.lights.new('strip', 'AREA')
            light.shape, light.size, light.size_y, light.energy = 'RECTANGLE', 0.35, max(1.5, d * 0.7), 26 * d
            o = bpy.data.objects.new('strip', light)
            o.location = to_blender((x - w / 2 + (i + 0.5) * w / max(1, round(w / 2.6)), y + h + 0.6, z))
            bpy.context.scene.collection.objects.link(o)
    for r in scene['racks']:
        frame_rack(r)
    for f in scene['furniture']:
        key = {'crac': 'crac', 'ups': 'ups', 'pdu-floor': 'floor-pdu', 'generator': 'generator'}.get(f['kind'])
        if from_behind and f['kind'] == 'generator':
            continue
        if key:
            lib.place(key, f['position'], f['rotationY'], f['size'], f['id'])
        elif f['kind'] == 'tray':
            w, h, d = f['size']
            x, y, z = f['position']
            long_x = w > d
            for s in (-1, 1):
                box('tray rail', (w, h, 0.012) if long_x else (0.012, h, d), (x, y + h / 2, z + s * d / 2) if long_x else (x + s * w / 2, y + h / 2, z), tray)
            for i in range(int(max(w, d) / 0.25)):
                o = -max(w, d) / 2 + (i + 0.5) * 0.25
                box('tray rung', (0.02, 0.012, d) if long_x else (w, 0.012, 0.02), (x + o, y + 0.006, z) if long_x else (x, y + 0.006, z + o), tray)
        elif f['kind'] == 'carrier-panel':
            w, h, d = f['size']
            box('carrier panel', f['size'], (f['position'][0], f['position'][1] + h / 2, f['position'][2]), material('panel', '#dfe4e5', 0.6), 0.006)
    placed = {d['deviceId']: lib.place(d['model'], d['position'], d['rotationY'], d['size'], d['name']) for d in scene['devices']}
    routes = {}
    for c in scene['cables']:
        routes[c['id']] = (c, cable(c['points'], c['kind'], radius, not quiet or c.get('linkId') in quiet))
    return lib, placed, routes


def open_machine(lib, device, placed):
    """Slides the machine out on its rails and lifts its parts along the directions stored in the model."""
    c = lib.collection(device['model'])
    if c is None:
        return
    old = placed[device['deviceId']]
    slide = device['size'][2] + 0.22 if device.get('rackId') else 0
    f = Vector((math.sin(device['rotationY']), -math.cos(device['rotationY']), 0))
    parent = bpy.data.objects.new('opened', None)
    parent.location, parent.rotation_euler = old.location + f * slide, old.rotation_euler
    bpy.context.scene.collection.objects.link(parent)
    old.hide_render = True
    copies = {}
    for o in c.objects:
        k = o.copy()
        bpy.context.scene.collection.objects.link(k)
        copies[o] = k
        e = o.get('explode')
        if e is not None:
            k.location = o.location + Vector((e[0], -e[2], e[1]))
    for o, k in copies.items():
        k.parent = copies.get(o.parent, parent)


def corners(centre, half):
    return [Vector((centre[0] + i * half[0], centre[1] + j * half[1], centre[2] + k * half[2])) for i in (-1, 1) for j in (-1, 1) for k in (-1, 1)]


def fit(points, way, half_width, aspect, margin=1.06):
    """The closest standing point along `way` from which every point is in the picture (same sum as src/scene/Stage.tsx)."""
    back = way.normalized()
    right = Vector((0, 1, 0)).cross(back).normalized()
    up = back.cross(right)
    th = math.tan(half_width) / margin
    tv = th / aspect
    local = [(p.dot(right), p.dot(up), p.dot(back)) for p in points]
    r, left = max(x + z * th for x, _, z in local), max(-x + z * th for x, _, z in local)
    top, low = max(y + z * tv for _, y, z in local), max(-y + z * tv for _, y, z in local)
    z = max((r + left) / (2 * th), (top + low) / (2 * tv), max(q[2] for q in local) + 0.4)
    eye = right * (r - left) / 2 + up * (top - low) / 2 + back * z
    return eye, eye - back


def film_ends(scene, links):
    """The machines a film visits, and their one site (None when the links run between sites)."""
    ids = {c[k] for c in scene['cables'] if c.get('linkId') in links for k in ('fromDeviceId', 'toDeviceId')}
    ends = [d for d in scene['devices'] if d['deviceId'] in ids]
    sites = {d['siteId'] for d in ends}
    return ends, sites.pop() if len(sites) == 1 else None


def camera(scene, shot, side, opened, aspect, links=()):
    kind, _, ident = shot.partition(':')
    flip, stand = -1 if side == 'rear' else 1, None

    def find(items, key):
        found = next((x for x in items if x[key] == ident), None)
        return found or sys.exit(f'No {kind} called {ident}. Try one of: {", ".join(x[key] for x in items)}')
    if kind == 'device':
        d = find(scene['devices'], 'deviceId')
        f = Vector((math.sin(d['rotationY']), 0, math.cos(d['rotationY'])))
        w, h, depth = d['size']
        c = Vector(d['position']) + Vector((0, h / 2, 0))
        if opened:
            c += f * (depth / 2 + 0.22 if d.get('rackId') else -depth / 2) + Vector((0, h * 0.9, 0))
            r = max(w, depth) * (0.82 if d.get('rackId') else 0.75)
            points, way = corners(c, (r, max(h, 0.25), r)), f * flip + Vector((f.z * 0.75, 0.72, -f.x * 0.75))
        else:
            c += f * (0 if side == 'front' else -depth)
            r = max(w, h) * 0.62
            points, way = corners(c, (r, h * 0.7, r)), f * flip + Vector((f.z * 0.35, 0.22, -f.x * 0.35))
    elif kind == 'rack':
        k = find(scene['racks'], 'rackId')
        f = Vector((math.sin(k['rotationY']), 0, math.cos(k['rotationY'])))
        c = Vector(k['position']) + Vector((0, k['size'][1] / 2, 0)) - (f * k['size'][2] if side == 'rear' else Vector())
        points, way = corners(c, (0.42, k['size'][1] / 2 + 0.06, 0.42)), f * flip + Vector((f.z * 0.28, 0.1, -f.x * 0.28))
    else:
        if kind == 'site':
            find(scene['sites'], 'siteId')
        sites = [s for s in scene['sites'] if kind != 'site' or s['siteId'] == ident]
        points = [p for s in sites for p in corners((s['origin'][0], s['origin'][1] + 1, s['origin'][2]), (s['size'][0] / 2 + 0.1, 1.0, s['size'][2] / 2 + 0.9))]
        way = Vector((0.2, 0.62, flip)) if len(sites) > 1 else Vector((0.5, 0.56, flip))
        if kind == 'aisle':
            home = ident or (scene['racks'] or scene['devices'])[0]['siteId']
            standing = [x for x in scene['racks'] + [d for d in scene['devices'] if not d.get('rackId')] if x['siteId'] == home]
            points = [p for r in standing for p in corners((r['position'][0], r['size'][1] / 2, r['position'][2]), (r['size'][0] / 2, r['size'][1] / 2, 0.1))]
            way = Vector((0.55, 0.16, flip))
            back = [r for r in standing if math.cos(r['rotationY']) > 0]  # fronts towards the viewer
            front = [r for r in standing if math.cos(r['rotationY']) < 0]
            if back and front and max(r['position'][2] for r in back) < min(r['position'][2] for r in front):
                near, far = max(r['position'][2] for r in back), min(r['position'][2] for r in front)
                right, left = max(r['position'][0] + r['size'][0] / 2 for r in standing), min(r['position'][0] for r in standing)
                beyond = [f['position'][0] - f['size'][0] / 2 - 0.3 for f in scene['furniture'] if f['siteId'] == home and f['kind'] in ('crac', 'ups', 'pdu-floor') and f['position'][0] > right]
                stand = Vector((min([right + 1.7, *beyond]), 1.75, near + (far - near) * 0.72)), Vector((left, 0.85, near + (far - near) * 0.35))
        ends, home = film_ends(scene, links) if kind == 'flow' else ([], None)
        if home:  # within one hall: stand behind the machines, where the cables are
            points = [Vector(q) for c in scene['cables'] if c.get('linkId') in links for q in c['points']]
            points += [q for d in ends for q in corners(d['position'], (d['size'][0] / 2 + 0.1, d['size'][1] + 0.1, 0.1))]
            f = Vector((math.sin(ends[0]['rotationY']), 0, math.cos(ends[0]['rotationY'])))
            way = -f + Vector((f.z * 0.25, 0.12, -f.x * 0.25))
    data = bpy.data.cameras.new('camera')
    data.lens, data.clip_start, data.clip_end = 22 if stand else 45, 0.02, 300
    eye, target = stand or fit(points, way, math.atan(18 / 45), aspect)
    eye.y = max(eye.y, 0.3)
    o = bpy.data.objects.new('camera', data)
    o.location = to_blender(eye)
    o.rotation_euler = (to_blender(target) - o.location).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.scene.collection.objects.link(o)
    bpy.context.scene.camera = o


def setup(args):
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    s.cycles.device, s.cycles.samples, s.cycles.use_denoising, s.cycles.max_bounces = 'CPU', args.samples, True, 6
    s.render.resolution_x, s.render.resolution_y = args.width, args.height
    s.view_settings.view_transform = 'AgX'
    s.view_settings.look = 'AgX - Medium High Contrast'
    s.view_settings.exposure = args.exposure
    w = bpy.data.worlds.new('hall')
    if w.node_tree is None:
        w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = linear('#e6ebeb')
    # The camera sees a bright backdrop; the room is lit by a gentler one.
    n, link = w.node_tree.nodes, w.node_tree.links
    path, gain = n.new('ShaderNodeLightPath'), n.new('ShaderNodeMapRange')
    gain.inputs['To Min'].default_value, gain.inputs['To Max'].default_value = 0.85, 2.6
    link.new(path.outputs['Is Camera Ray'], gain.inputs['Value'])
    link.new(gain.outputs['Result'], n['Background'].inputs['Strength'])
    s.world = w


def film(args, routes, links, size):
    """A block of data crossing the chosen links in order, one still per frame, joined with ffmpeg."""
    path = []
    for name in links:
        strands = [(c, p) for c, p in routes.values() if c.get('linkId') == name]
        pts = strands[0][1]
        path += pts if not path or (pts[0] - path[-1]).length <= (pts[-1] - path[-1]).length else pts[::-1]
    packet = box('packet', (size, size, size), (0, 0, 0), material('packet', '#00c4d1', 0.3, 0, 6), 0.01)
    at = [0.0]
    for a, b in zip(path, path[1:]):
        at.append(at[-1] + (b - a).length)
    frames = int(args.seconds * 24)
    with tempfile.TemporaryDirectory() as tmp:
        for f in range(frames):
            d = at[-1] * f / max(1, frames - 1)
            i = next((k for k in range(1, len(at)) if at[k] >= d), len(at) - 1)
            packet.location = path[i - 1].lerp(path[i], (d - at[i - 1]) / ((at[i] - at[i - 1]) or 1))
            packet.rotation_euler.z = f * 0.12
            bpy.context.scene.render.filepath = f'{tmp}/{f:05d}.png'
            bpy.ops.render.render(write_still=True)
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-framerate', '24', '-i', f'{tmp}/%05d.png', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', str(args.out)], check=True)


SHOTS = {'site': ('sites', 'siteId'), 'aisle': ('sites', 'siteId'), 'rack': ('racks', 'rackId'), 'device': ('devices', 'deviceId')}


def check(scene, args):
    """Says what is wrong with a request before Blender spends a minute on it."""
    kind, _, ident = args.shot.partition(':')
    if kind not in (*SHOTS, 'overview', 'flow'):
        sys.exit(f'No shot called {kind}. Use overview, aisle[:SITE], site:ID, rack:ID, device:ID or flow.')
    if kind in SHOTS and (ident or kind != 'aisle'):
        items, key = SHOTS[kind]
        ids = [x[key] for x in scene[items]]
        if ident not in ids:
            sys.exit(f'No {kind} called {ident or "(none given)"}. Try one of: {", ".join(ids)}')
    here = sorted({c['linkId'] for c in scene['cables'] if c.get('linkId')})
    links = [x for x in args.links.split(',') if x]
    if kind == 'flow' and not links:
        sys.exit(f'A flow needs --links, the cables to follow in order. Links here: {", ".join(here)}')
    missing = [x for x in links if x not in here]
    if missing:
        sys.exit(f'No cable for link {", ".join(missing)}. Links here: {", ".join(here)}')


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument('--scene', type=Path, required=True)
    a.add_argument('--shot', default='overview', help='overview, aisle[:SITE], site:ID, rack:ID, device:ID or flow')
    a.add_argument('--side', choices=['front', 'rear'], default='front')
    a.add_argument('--open', action='store_true', help='open the machine (with device:ID)')
    a.add_argument('--links', default='', help='link ids in order, for flow; also highlights them in a still')
    a.add_argument('--out', type=Path, required=True)
    a.add_argument('--width', type=int, default=1920)
    a.add_argument('--height', type=int, default=1080)
    a.add_argument('--draft', action='store_true', help='quarter size and few samples, for a quick look')
    a.add_argument('--samples', type=int, default=96)
    a.add_argument('--seconds', type=float, default=6)
    a.add_argument('--exposure', type=float, default=0.0)
    args = a.parse_args()
    if args.draft:
        args.width, args.height, args.samples = args.width // 2, args.height // 2, min(args.samples, 20)
    scene = json.loads(args.scene.read_text())
    check(scene, args)
    if args.open and args.shot.startswith('device:'):  # a cable in front of the opened machine only hides its parts
        scene['cables'] = [c for c in scene['cables'] if c.get('linkId') in args.links.split(',')]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    setup(args)
    kind, _, ident = args.shot.partition(':')
    links = [x for x in args.links.split(',') if x]
    behind = kind == 'flow' and film_ends(scene, links)[1] is not None
    lib, placed, routes = build(scene, set(links), 0.0045 if behind or kind in ('rack', 'device', 'aisle') else 0.011, kind == 'aisle', behind or args.side == 'rear' and kind in ('rack', 'device'))
    if args.open and kind == 'device':
        open_machine(lib, next(d for d in scene['devices'] if d['deviceId'] == ident), placed)
    camera(scene, args.shot, args.side, args.open, args.width / args.height, links)
    args.out = args.out.resolve()
    if kind == 'flow':
        film(args, routes, links, 0.05 if behind else 0.14)
    else:
        bpy.context.scene.render.filepath = str(args.out)
        bpy.ops.render.render(write_still=True)
    print(f'Wrote {args.out}')


if __name__ == '__main__':
    main()
