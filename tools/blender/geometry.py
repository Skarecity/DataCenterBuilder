"""Geometry, materials and export for the hardware models. Nothing in this file knows what a server is.

Everything is written in the device frame that the web app uses (see src/engine/scene.ts): metres, +X to the viewer's
right, +Y up, the front faces +Z. Every primitive takes `at`, the centre of its bottom front edge, and grows upwards and
backwards (towards -Z), exactly like a machine sliding into a rack. Conversion to Blender's Z-up frame happens once,
in `Model.export`.
"""
from __future__ import annotations

import contextlib
import io
import json
import math
import os
import struct
import tempfile

import bpy
import numpy as np
from PIL import Image, ImageDraw

AXES = {'x': 0, 'y': 1, 'z': 2}
# face name -> (axis, sign)
SIDES = {'right': (0, 1), 'left': (0, -1), 'top': (1, 1), 'under': (1, -1), 'front': (2, 1), 'back': (2, -1)}


# ---------------------------------------------------------------- materials

def _srgb(hex_color: str) -> tuple[float, float, float]:
    c = [int(hex_color[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c)


def _m(color, metal=0.0, rough=0.5, *, glow=0.0, alpha=1.0, tex=None, tile=None, two_sided=False):
    return dict(color=color, metal=metal, rough=rough, glow=glow, alpha=alpha, tex=tex, tile=tile, two_sided=two_sided)


# Shared by name across every model. Metals stay below full metallic so they read even without an environment map.
MATERIALS = {
    # sheet metal and paint
    'steel_black': _m('#25282c', 0.25, 0.48),       # powder-coated black steel
    'steel_charcoal': _m('#3b4046', 0.25, 0.46),    # cabinet skins, a step above black
    'steel_graphite': _m('#4a5057', 0.25, 0.45),    # lighter powder coat, generic equipment
    'steel_slate': _m('#66727d', 0.2, 0.5),         # blue-grey paint, network equipment
    'steel_galv': _m('#a7adb2', 0.55, 0.42),        # galvanised chassis steel
    'steel_zinc': _m('#8a9197', 0.5, 0.45),         # duller plating, generic equipment
    'steel_bright': _m('#ccd0d3', 0.6, 0.32),       # plated brackets and handles
    'aluminium': _m('#c3c8cc', 0.7, 0.34),
    'copper': _m('#c79474', 0.85, 0.30),
    'gold': _m('#d9ad45', 0.9, 0.3),
    'nickel': _m('#b9b6aa', 0.75, 0.28),            # port cages
    'paint_white': _m('#d6d8d7', 0.0, 0.5),         # building plant
    'paint_grey': _m('#8b9196', 0.0, 0.55),
    'paint_sand': _m('#b9b39f', 0.0, 0.6),
    'paint_green': _m('#5b7466', 0.0, 0.55),        # engine and alternator castings
    # plastics
    'plastic_black': _m('#17181a', 0.0, 0.42),
    'plastic_dark': _m('#303439', 0.0, 0.5),
    'plastic_grey': _m('#6b7178', 0.0, 0.5),
    'plastic_light': _m('#c9cbc8', 0.0, 0.5),
    'void': _m('#050506', 0.0, 0.9),                # the dark inside of an opening
    'rubber': _m('#1d1e20', 0.0, 0.8),
    # service touch points: blue = service it with care, terracotta = safe to pull while running
    'touch_blue': _m('#5d7fd6', 0.0, 0.45),
    'touch_terracotta': _m('#c8603a', 0.0, 0.45),
    'touch_green': _m('#3f9c7c', 0.0, 0.45),
    'touch_wine': _m('#8c3350', 0.0, 0.45),
    # electronics
    'pcb': _m('#1d3a2b', 0.05, 0.5, tex='pcb', tile=(0.06, 0.06)),
    'pcb_dark': _m('#14241d', 0.05, 0.5),
    'chip': _m('#1b1c1f', 0.1, 0.35),
    'dimm': _m('#1f3d2e', 0.05, 0.5, tex='dimm', tile=(0.0335, 0.031)),
    'label': _m('#e6e5dd', 0.0, 0.6, tex='label', tile=(0.05, 0.02)),
    'cartridge': _m('#26282b', 0.0, 0.5),
    'cartridge_wall': _m('#26282b', 0.0, 0.5, tex='cartridges', tile=(0.108, 0.088)),
    # perforated sheet, drawn instead of cut
    'hex_black': _m('#25282c', 0.2, 0.5, tex='hex_black', tile=(0.0075, 0.013)),
    'hex_graphite': _m('#4a5057', 0.2, 0.5, tex='hex_graphite', tile=(0.0075, 0.013)),
    'perf_steel': _m('#a7adb2', 0.5, 0.42, tex='perf_steel', tile=(0.006, 0.0104)),
    'perf_slate': _m('#66727d', 0.2, 0.5, tex='perf_slate', tile=(0.006, 0.0104)),
    'perf_door': _m('#25282c', 0.2, 0.5, tex='perf_door', tile=(0.012, 0.0208), two_sided=True),  # see-through
    'louvre_white': _m('#d6d8d7', 0.0, 0.5, tex='louvre_white', tile=(0.05, 0.03)),
    'coil': _m('#b7bcc0', 0.5, 0.4, tex='coil', tile=(0.012, 0.05)),
    # see-through and lit
    'glass': _m('#9fb4bd', 0.0, 0.08, alpha=0.12),
    'lamp': _m('#fff4dd', 0.0, 0.4, glow=3.0),       # white work light
    'screen': _m('#10233a', 0.0, 0.2, tex='screen', tile=(1, 1), glow=0.9),
    'lcd': _m('#a9c25a', 0.0, 0.4, glow=0.35),
    'led_green': _m('#35e07a', 0.0, 0.4, glow=2.0),
    'led_amber': _m('#ffb020', 0.0, 0.4, glow=2.0),
    'led_blue': _m('#4aa3ff', 0.0, 0.4, glow=2.0),
    # cables and pipes
    'cable_black': _m('#1c1d1f', 0.0, 0.6),
    'cable_yellow': _m('#d8b43c', 0.0, 0.5),
    'cable_aqua': _m('#2fa7a0', 0.0, 0.5),
    'cable_blue': _m('#3a66b8', 0.0, 0.5),
    'pipe_red': _m('#a8483f', 0.0, 0.5),
    'fan_blade': _m('#2a2d31', 0.0, 0.4, two_sided=True),
    'keyboard': _m('#1b1c1e', 0.0, 0.5, tex='keys', tile=(0.019, 0.019)),
}


def _paint(name: str) -> Image.Image:
    """Small tiling textures, drawn four times larger and scaled down so that edges are smooth."""
    def canvas(w, h, bg, mode='RGB'):
        im = Image.new(mode, (w * 4, h * 4), bg)
        return im, ImageDraw.Draw(im), lambda im: im.resize((w, h), Image.LANCZOS)

    def holes(w, h, sheet, hole, r, sides, rim=None, mode='RGB'):
        im, d, done = canvas(w, h, sheet, mode)
        W, H = w * 4, h * 4
        for cx, cy in [(W / 2, H / 4), (0, H * 3 / 4), (W, H * 3 / 4)]:
            pts = [(cx + r * W * math.sin(math.tau * k / sides), cy + r * W * math.cos(math.tau * k / sides)) for k in range(sides)]
            if rim:
                d.polygon([(x, y + W * 0.035) for x, y in pts], fill=rim)
            d.polygon(pts, fill=hole)
        return done(im)

    if name == 'hex_black':
        return holes(48, 84, '#33373c', '#060607', 0.47, 6, '#565c63')
    if name == 'hex_graphite':
        return holes(48, 84, '#5d646c', '#0b0c0d', 0.47, 6, '#878f98')
    if name == 'perf_steel':
        return holes(32, 56, '#a9afb4', '#17191b', 0.33, 16, '#d5d9dc')
    if name == 'perf_slate':
        return holes(32, 56, '#66727d', '#101214', 0.33, 16, '#8e9aa5')
    if name == 'perf_door':
        return holes(64, 112, (62, 68, 75, 255), (62, 68, 75, 0), 0.43, 6, mode='RGBA')
    if name == 'louvre_white':
        im, d, done = canvas(16, 32, '#d9dbda')
        d.rectangle([0, 12, 64, 60], fill='#2c2f31')
        d.rectangle([0, 60, 64, 72], fill='#f4f5f4')
        d.rectangle([0, 72, 64, 100], fill='#c3c6c5')
        return done(im)
    if name == 'coil':
        im, d, done = canvas(16, 64, '#8d9499')
        for x in range(0, 64, 16):
            d.rectangle([x, 0, x + 6, 256], fill='#dfe3e5')
        for y in (32, 160):
            d.rectangle([0, y, 64, y + 40], fill='#b9774f')
        return done(im)
    if name == 'keys':
        im, d, done = canvas(24, 24, '#0c0d0e')
        d.rounded_rectangle([8, 8, 88, 88], 12, fill='#34373b')
        d.line([28, 40, 52, 40], fill='#9aa0a6', width=6)
        return done(im)
    if name == 'label':
        im, d, done = canvas(80, 32, '#eceae2')
        x, rng = 16, np.random.default_rng(3)
        while x < 190:
            w = int(rng.integers(3, 10))
            d.rectangle([x, 20, x + w, 84], fill='#22231f')
            x += w + int(rng.integers(3, 9))
        for y, w in ((20, 80), (40, 60), (60, 72), (100, 270)):
            d.rectangle([210 if y < 90 else 16, y, (210 if y < 90 else 16) + w, y + 8], fill='#77766e')
        return done(im)
    if name == 'dimm':  # one side of a memory module, quarter length: chips over gold contacts
        im, d, done = canvas(64, 60, '#1f4632')
        for k in range(3):
            d.rounded_rectangle([14 + k * 84, 60, 74 + k * 84, 164], 4, fill='#121316', outline='#2f3338', width=3)
            d.rectangle([20 + k * 84, 30, 34 + k * 84, 42], fill='#a58d5c')
        for x in range(4, 256, 12):
            d.rectangle([x, 208, x + 7, 240], fill='#dcb14c')
        return done(im)
    if name == 'pcb':
        im, d, done = canvas(128, 128, '#1e3c2c')
        rng = np.random.default_rng(11)
        for _ in range(46):  # traces, wrapped so the tile repeats
            x, y, n = int(rng.integers(0, 32)) * 16, int(rng.integers(0, 32)) * 16, int(rng.integers(3, 12)) * 16
            if rng.random() < 0.5:
                spans = [([x, y], [x + n, y]), ([x - 512, y], [x + n - 512, y])]
            else:
                spans = [([x, y], [x, y + n]), ([x, y - 512], [x, y + n - 512])]
            for a, b in spans:
                d.line([*a, *b], fill='#2d5940', width=5)
        for _ in range(38):  # small parts
            x, y = rng.integers(8, 480, 2)
            w, h = rng.integers(8, 28, 2)
            d.rectangle([x, y, x + w, y + h], fill=['#15171a', '#8f8a78', '#a88c55', '#15171a'][int(rng.integers(0, 4))])
        return done(im)
    if name == 'cartridges':  # one cartridge edge on, five times: a label over a dark shell
        im, d, done = canvas(54, 110, '#0b0c0d')
        for row, tint in enumerate(['#b7a6d9', '#d9b36a', '#8fbfe0', '#9fd0a5', '#d99a9a']):
            y = row * 88
            d.rounded_rectangle([6, y + 6, 210, y + 82], 8, fill='#2d3034')
            d.rectangle([22, y + 26, 160, y + 62], fill='#ecebe4')
            d.rectangle([22, y + 26, 58, y + 62], fill=tint)
            for k in range(66, 156, 8):
                d.rectangle([k, y + 32, k + 3 + (k * row) % 3, y + 50], fill='#26272a')
        return done(im)
    if name == 'screen':
        im, d, done = canvas(96, 64, '#0d1d30')
        d.rectangle([0, 0, 384, 26], fill='#1c3c5e')
        for k in range(5):
            d.rectangle([20, 52 + k * 38, 60 + (k * 53) % 120, 64 + k * 38], fill='#5f9fd0')
        for k in range(8):
            h = 30 + (k * 47) % 110
            d.rectangle([210 + k * 19, 226 - h, 222 + k * 19, 226], fill='#48c4a4' if k % 3 else '#e5b84a')
        return done(im)
    raise KeyError(name)


_png_cache: dict[str, str] = {}


def _texture_file(name: str) -> str:
    if name not in _png_cache:
        im = _paint(name)
        if im.mode == 'RGB':
            im = im.quantize(24)
        path = os.path.join(tempfile.gettempdir(), f'dcb-{os.getpid()}-{name}.png')
        im.save(path, optimize=True)
        _png_cache[name] = path
    return _png_cache[name]


def _material(name: str) -> bpy.types.Material:
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    spec = MATERIALS[name]
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.use_backface_culling = not spec['two_sided'] and spec['alpha'] == 1
    tree = mat.node_tree
    bsdf = next(n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED')
    rgb = _srgb(spec['color'])
    bsdf.inputs['Base Color'].default_value = (*rgb, 1)
    bsdf.inputs['Metallic'].default_value = spec['metal']
    bsdf.inputs['Roughness'].default_value = spec['rough']
    bsdf.inputs['Alpha'].default_value = spec['alpha']
    if spec['tex']:
        node = tree.nodes.new('ShaderNodeTexImage')
        node.image = bpy.data.images.load(_texture_file(spec['tex']))
        node.image.name = spec['tex']
        node.image.pack()
        tree.links.new(node.outputs['Color'], bsdf.inputs['Base Color'])
        if node.image.depth == 32:
            tree.links.new(node.outputs['Alpha'], bsdf.inputs['Alpha'])
        if spec['glow']:
            tree.links.new(node.outputs['Color'], bsdf.inputs['Emission Color'])
    elif spec['glow']:
        bsdf.inputs['Emission Color'].default_value = (*rgb, 1)
    bsdf.inputs['Emission Strength'].default_value = spec['glow']
    return mat


# ---------------------------------------------------------------- mesh accumulator

def _rotation(turn=0.0, pitch=0.0, roll=0.0) -> np.ndarray:
    """Degrees. Roll about Z first, then pitch about X, then turn about Y."""
    a, b, c = (math.radians(v) for v in (turn, pitch, roll))
    ry = np.array([[math.cos(a), 0, math.sin(a)], [0, 1, 0], [-math.sin(a), 0, math.cos(a)]])
    rx = np.array([[1, 0, 0], [0, math.cos(b), -math.sin(b)], [0, math.sin(b), math.cos(b)]])
    rz = np.array([[math.cos(c), -math.sin(c), 0], [math.sin(c), math.cos(c), 0], [0, 0, 1]])
    return np.round(ry @ rx @ rz, 12)


_sharp = False


@contextlib.contextmanager
def sharp_edges(on=True):
    """Build without rounded edges, for machines with so many parts that nobody will miss them."""
    global _sharp
    before, _sharp = _sharp, on
    try:
        yield
    finally:
        _sharp = before


class Geo:
    """A growing mesh. Faces carry their material, normals and texture coordinates; ports ride along when it is placed."""

    def __init__(self):
        self.pts: list = []
        self.nrm: list = []
        self.uv: list = []
        self.faces: list[tuple[str, int, int]] = []  # material, first corner, corner count
        self.ports: list[tuple[str, str, tuple]] = []  # id, kind, position

    # -- plumbing

    def face(self, mat: str, pts, nrm=None, uv=None):
        """One flat polygon. Winding is corrected to agree with the normal, so nothing can end up inside out."""
        p = np.asarray(pts, float)
        g = np.zeros(3)
        for i in range(len(p)):  # Newell's method, which copes with concave outlines
            g += np.cross(p[i], p[(i + 1) % len(p)])
        length = np.linalg.norm(g)
        if length < 1e-14:
            return self
        g /= length
        if nrm is None:
            nrm = [g] * len(p)
        elif np.dot(g, np.mean(nrm, axis=0)) < 0:
            p, nrm = p[::-1], list(nrm)[::-1]
            uv = list(uv)[::-1] if uv is not None else None
        if uv is None:
            axis = int(np.argmax(np.abs(g)))
            uv = p[:, [(2, 1), (0, 2), (0, 1)][axis]]
            if g[axis] < 0:
                uv = uv * (-1, 1)
        self.faces.append((mat, len(self.pts), len(p)))
        self.pts.extend(map(tuple, p))
        self.nrm.extend(map(tuple, nrm))
        self.uv.extend(map(tuple, uv))
        return self

    def port(self, id: str, kind: str, pos):
        self.ports.append((id, kind, tuple(pos)))
        return self

    def add(self, other: 'Geo', at=(0, 0, 0), turn=0.0, pitch=0.0, roll=0.0, prefix=''):
        """Copy another mesh into this one."""
        r, t = _rotation(turn, pitch, roll), np.asarray(at, float)
        base = len(self.pts)
        if other.pts:
            self.pts.extend(map(tuple, np.asarray(other.pts) @ r.T + t))
            self.nrm.extend(map(tuple, np.asarray(other.nrm) @ r.T))
        self.uv.extend(other.uv)
        self.faces.extend((m, s + base, n) for m, s, n in other.faces)
        self.ports.extend((prefix + i, k, tuple(np.asarray(p) @ r.T + t)) for i, k, p in other.ports)
        return self

    def triangles(self) -> int:
        return sum(n - 2 for _, _, n in self.faces)

    # -- primitives

    def box(self, mat, at, size, bevel=0.0, skip='', **sides):
        """A box. `skip` drops faces nobody will see ('back under'); keywords give a side its own material (front='pcb').

        With a bevel the edges are rounded by shading across a narrow strip, which catches light like folded steel does
        and costs indices rather than vertices.
        """
        bevel = 0.0 if _sharp else bevel
        (x, y, z), (w, h, d) = at, size
        lo, hi = np.array([x - w / 2, y, z - d]), np.array([x + w / 2, y + h, z])
        skipped = skip.split()

        def corner(axis, signs):
            p = np.where(np.array(signs) > 0, hi - bevel, lo + bevel)
            p[axis] = hi[axis] if signs[axis] > 0 else lo[axis]
            return p

        for name, (a, s) in SIDES.items():
            if name in skipped:
                continue
            b, c = [k for k in range(3) if k != a]
            pts = []
            for sb, sc in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                sg = [0, 0, 0]
                sg[a], sg[b], sg[c] = s, sb, sc
                pts.append(corner(a, sg))
            n = [0.0, 0.0, 0.0]
            n[a] = float(s)
            self.face(sides.get(name, mat), pts, [n] * 4)
        if bevel <= 0:
            return self
        unit = np.eye(3)
        for a, b, c in ((0, 1, 2), (1, 2, 0), (0, 2, 1)):  # an edge between faces a and b, running along c
            for sa in (-1, 1):
                for sb in (-1, 1):
                    if any(SIDES[k] in ((a, sa), (b, sb)) for k in skipped):
                        continue
                    sg = [0, 0, 0]
                    sg[a], sg[b] = sa, sb
                    lo_c, hi_c = list(sg), list(sg)
                    lo_c[c], hi_c[c] = -1, 1
                    self.face(mat, [corner(a, lo_c), corner(a, hi_c), corner(b, hi_c), corner(b, lo_c)],
                              [unit[a] * sa, unit[a] * sa, unit[b] * sb, unit[b] * sb])
        for sx in (-1, 1):
            for sy in (-1, 1):
                for sz in (-1, 1):
                    sg = (sx, sy, sz)
                    if any(sg[SIDES[k][0]] == SIDES[k][1] for k in skipped):
                        continue
                    self.face(mat, [corner(k, sg) for k in range(3)], [unit[k] * sg[k] for k in range(3)])
        return self

    def panel(self, mat, at, size, facing='front', fit=False):
        """A single rectangle: a decal, a dark opening, a lit window. `at` is the middle of its bottom edge.

        For 'top' and 'under' the size is width by depth, growing backwards. `fit` stretches one texture tile over it.
        """
        (x, y, z), (w, h) = at, size
        a, s = SIDES[facing]
        if a == 2:
            pts = [(x - w / 2, y, z), (x + w / 2, y, z), (x + w / 2, y + h, z), (x - w / 2, y + h, z)]
        elif a == 0:
            pts = [(x, y, z + w / 2), (x, y, z - w / 2), (x, y + h, z - w / 2), (x, y + h, z + w / 2)]
        else:
            pts = [(x - w / 2, y, z), (x + w / 2, y, z), (x + w / 2, y, z - h), (x - w / 2, y, z - h)]
        n = [0.0, 0.0, 0.0]
        n[a] = float(s)
        uv = None
        if fit:
            tile = MATERIALS[mat]['tile']
            uv = [(u * tile[0], v * tile[1]) for u, v in ((0, 0), (1, 0), (1, 1), (0, 1))]
            if s < 0 and a != 1:
                uv = [uv[1], uv[0], uv[3], uv[2]]
        return self.face(mat, pts, [n] * 4, uv)

    def frame(self, mat, at, size, wall, inner=None, back=None, outer=True):
        """A rectangular ring facing front with visible inner walls: bezels, cages, bays, port openings.

        `wall` is one thickness or (side, top/bottom). `back` closes the far end with a material.
        """
        (x, y, z), (w, h, d) = at, size
        tx, ty = wall if isinstance(wall, tuple) else (wall, wall)
        inner = inner or mat
        o = [(x - w / 2, y), (x + w / 2, y), (x + w / 2, y + h), (x - w / 2, y + h)]
        i = [(x - w / 2 + tx, y + ty), (x + w / 2 - tx, y + ty), (x + w / 2 - tx, y + h - ty), (x - w / 2 + tx, y + h - ty)]
        out = [(0, -1, 0), (1, 0, 0), (0, 1, 0), (-1, 0, 0)]
        for k in range(4):
            j = (k + 1) % 4
            if tx > 0 and ty > 0:
                self.face(mat, [(*o[k], z), (*o[j], z), (*i[j], z), (*i[k], z)], [(0, 0, 1)] * 4)
            self.face(inner, [(*i[k], z), (*i[j], z), (*i[j], z - d), (*i[k], z - d)], [tuple(-v for v in out[k])] * 4)
            if outer:
                self.face(mat, [(*o[k], z), (*o[j], z), (*o[j], z - d), (*o[k], z - d)], [out[k]] * 4)
        if back:
            self.face(back, [(*p, z - d) for p in i], [(0, 0, 1)] * 4)
        return self

    def cylinder(self, mat, at, r, length, axis='z', seg=16, r2=None, caps='both', cap_mat=None):
        """Centred on `at`, which is the middle of the end nearest the viewer (front, top or right); it grows inwards."""
        r2 = r if r2 is None else r2
        a = AXES[axis]
        b, c = [k for k in range(3) if k != a]
        near, far = np.asarray(at, float), np.asarray(at, float).copy()
        far[a] -= length
        ring = [(math.cos(math.tau * (k + 0.5) / seg), math.sin(math.tau * (k + 0.5) / seg)) for k in range(seg)]

        def rim(centre, radius):
            pts = []
            for u, v in ring:
                p = centre.copy()
                p[b] += radius * u
                p[c] += radius * v
                pts.append(p)
            return pts

        slope = (r2 - r) / length if length else 0
        nrm = []
        for u, v in ring:
            n = np.zeros(3)
            n[b], n[c], n[a] = u, v, slope
            nrm.append(n / np.linalg.norm(n))
        p0, p1 = rim(near, r), rim(far, r2)
        for k in range(seg):
            j = (k + 1) % seg
            self.face(mat, [p0[k], p0[j], p1[j], p1[k]], [nrm[k], nrm[j], nrm[j], nrm[k]])
        n = np.zeros(3)
        n[a] = 1.0
        if caps in ('both', 'near') and r > 0:
            self.face(cap_mat or mat, p0, [n] * seg)
        if caps in ('both', 'far') and r2 > 0:
            self.face(cap_mat or mat, p1, [-n] * seg)
        return self

    def disc(self, mat, at, r, facing='front', seg=8):
        """A flat disc: a screw head, a lamp, the dark end of a hole. The cheapest round thing there is."""
        a, s = SIDES[facing]
        b, c = [k for k in range(3) if k != a]
        pts = []
        for k in range(seg):
            p = list(at)
            p[b] += r * math.cos(math.tau * (k + 0.5) / seg)
            p[c] += r * math.sin(math.tau * (k + 0.5) / seg)
            pts.append(p)
        n = [0.0, 0.0, 0.0]
        n[a] = float(s)
        return self.face(mat, pts, [n] * seg)

    def ring(self, mat, at, r0, r1, seg=20):
        """A flat annulus facing front, centred on `at`."""
        x, y, z = at
        p = [[(x + r * math.cos(math.tau * k / seg), y + r * math.sin(math.tau * k / seg), z) for k in range(seg)] for r in (r0, r1)]
        for k in range(seg):
            j = (k + 1) % seg
            self.face(mat, [p[0][k], p[0][j], p[1][j], p[1][k]], [(0, 0, 1)] * 4)
        return self

    def round_opening(self, mat, at, size, r, depth, seg=24, inner=None):
        """A rectangular plate facing front with a round hole through it, and the wall of the hole."""
        (x, y, z), (w, h) = at, size
        cy = y + h / 2
        inner = inner or mat
        rim, edge = [], []
        for k in range(seg):
            t = math.tau * k / seg
            u, v = math.cos(t), math.sin(t)
            rim.append((x + r * u, cy + r * v))
            s = min(w / 2 / max(abs(u), 1e-9), h / 2 / max(abs(v), 1e-9))
            edge.append((x + s * u, cy + s * v))
        corners = [(x + sx * w / 2, cy + sy * h / 2) for sx, sy in ((1, 1), (-1, 1), (-1, -1), (1, -1))]
        for k in range(seg):
            j = (k + 1) % seg
            t0, t1 = math.tau * k / seg, math.tau * (k + 1) / seg
            outline = [edge[k]]
            for c in corners:  # include a corner that falls inside this wedge
                t = math.atan2(c[1] - cy, c[0] - x) % math.tau
                if t0 + 1e-6 < t < t1 - 1e-6:
                    outline.append(c)
            outline.append(edge[j])
            self.face(mat, [(*p, z) for p in [rim[j], rim[k], *outline]], [(0, 0, 1)] * (len(outline) + 2))
            n0, n1 = ((x - rim[q][0]) / r for q in (k, j)), ((cy - rim[q][1]) / r for q in (k, j))
            (ax, bx), (ay, by) = n0, n1
            self.face(inner, [(*rim[k], z), (*rim[j], z), (*rim[j], z - depth), (*rim[k], z - depth)],
                      [(ax, ay, 0), (bx, by, 0), (bx, by, 0), (ax, ay, 0)])
        return self

    def extrude(self, mat, outline, at, depth, axis='z', caps='both', side_mat=None):
        """Push a 2D outline (counted from `at`) along an axis, away from the viewer. Axis z: (x, y); y: (x, z); x: (z, y)."""
        x, y, z = at
        lift = {'z': lambda p, q: (x + p[0], y + p[1], z - q),
                'y': lambda p, q: (x + p[0], y - q, z + p[1]),
                'x': lambda p, q: (x - q, y + p[1], z + p[0])}[axis]
        n = [0.0, 0.0, 0.0]
        n[AXES[axis]] = 1.0
        near, far = [lift(p, 0) for p in outline], [lift(p, depth) for p in outline]
        if caps in ('both', 'near'):
            self.face(mat, near, [n] * len(near))
        if caps in ('both', 'far'):
            self.face(mat, far, [[-v for v in n]] * len(far))
        cx, cy = np.mean(np.asarray(outline), axis=0)
        area = sum(outline[k][0] * outline[(k + 1) % len(outline)][1] - outline[(k + 1) % len(outline)][0] * outline[k][1]
                   for k in range(len(outline)))
        for k in range(len(outline)):
            j = (k + 1) % len(outline)
            (px, py), (qx, qy) = outline[k], outline[j]
            ox, oy = (qy - py, px - qx) if area > 0 else (py - qy, qx - px)  # outward for either direction of travel
            o = np.asarray(lift((ox, oy), 0)) - np.asarray(lift((0, 0), 0))
            if np.linalg.norm(o) < 1e-12:
                continue
            o = o / np.linalg.norm(o)
            self.face(side_mat or mat, [near[k], near[j], far[j], far[k]], [o] * 4)
        return self

    def tube(self, mat, path, r, seg=6, bend=3):
        """A cable or pipe through the points of `path`, with rounded corners."""
        p = [np.asarray(q, float) for q in path]
        pts = [p[0]]
        for a, b, c in zip(p, p[1:], p[2:]):  # round each corner with a short curve
            la, lc = np.linalg.norm(b - a), np.linalg.norm(c - b)
            cut = min(la, lc) * 0.45
            s, e = b + (a - b) / la * cut, b + (c - b) / lc * cut
            for k in range(bend + 1):
                t = k / bend
                pts.append((1 - t) ** 2 * s + 2 * t * (1 - t) * b + t * t * e)
        pts.append(p[-1])
        d0 = pts[1] - pts[0]
        up = np.array([0, 1, 0]) if abs(d0[1]) < 0.9 * np.linalg.norm(d0) else np.array([1, 0, 0])
        rings = []
        for k, q in enumerate(pts):
            d = pts[min(k + 1, len(pts) - 1)] - pts[max(k - 1, 0)]
            d = d / np.linalg.norm(d)
            side = np.cross(d, up)
            side /= np.linalg.norm(side)
            up = np.cross(side, d)
            rings.append([(q + r * (math.cos(math.tau * j / seg) * side + math.sin(math.tau * j / seg) * up),
                           math.cos(math.tau * j / seg) * side + math.sin(math.tau * j / seg) * up) for j in range(seg)])
        for a, b in zip(rings, rings[1:]):
            for j in range(seg):
                n = (j + 1) % seg
                self.face(mat, [a[j][0], a[n][0], b[n][0], b[j][0]], [a[j][1], a[n][1], b[n][1], b[j][1]])
        return self

    # -- to Blender

    def mesh(self, name: str) -> bpy.types.Mesh:
        index: dict = {}
        verts, loops, faces = [], [], []
        for p in self.pts:
            key = (round(p[0], 6), round(p[1], 6), round(p[2], 6))
            if key not in index:
                index[key] = len(verts)
                verts.append((key[0], -key[2], key[1]))
            loops.append(index[key])
        for _, s, n in self.faces:
            faces.append(loops[s:s + n])
        keep = [k for k, f in enumerate(faces) if len(set(f)) == len(f)]
        me = bpy.data.meshes.new(name)
        me.from_pydata(verts, [], [faces[k] for k in keep])
        names = list(dict.fromkeys(self.faces[k][0] for k in keep))
        for m in names:
            me.materials.append(_material(m))
        me.polygons.foreach_set('material_index', [names.index(self.faces[k][0]) for k in keep])
        nrm, uvs = [], []
        for k in keep:
            m, s, n = self.faces[k]
            tile = MATERIALS[m]['tile']
            for q in range(s, s + n):
                a, b, c = self.nrm[q]
                nrm.extend((a, -c, b))
                uvs.extend((self.uv[q][0] / tile[0], self.uv[q][1] / tile[1]) if tile else (0.0, 0.0))
        me.attributes.new('custom_normal', 'FLOAT_VECTOR', 'CORNER').data.foreach_set('vector', nrm)
        if any(MATERIALS[m]['tile'] for m in names):
            me.uv_layers.new(name='UVMap').uv.foreach_set('vector', uvs)
        me.update()
        return me


# ---------------------------------------------------------------- a machine

class Model:
    """A machine: separable parts, each with its own node, and the places cables plug in."""

    def __init__(self, key: str, spec: dict):
        self.key, self.units, self.size = key, spec['units'], tuple(spec['size'])
        self.w, self.h, self.d = self.size
        self.parts: list[dict] = []
        self.ports: list[dict] = []
        self.extra: dict = {}

    def part(self, id: str, component: str, label: str, geo: Geo, at=(0, 0, 0), explode=(0, 0, 0), turn=0, inside=False, ports=''):
        """Place a part. Passing the same Geo again shares its mesh, so repeated parts cost almost nothing.

        `explode` is how far the part moves when the machine is opened. `inside` marks parts hidden while it is closed.
        `ports` is the prefix for the ids of any ports that came with the geometry.
        """
        assert all(p['id'] != id for p in self.parts), f'{self.key}: duplicate part {id}'
        self.parts.append(dict(id=id, component=component, label=label, geo=geo, at=tuple(at), turn=turn,
                               explode=[round(float(v), 4) for v in explode], inside=inside))
        r = _rotation(turn)
        for pid, kind, pos in geo.ports:
            self.port(f'{ports}{pid}', kind, np.asarray(pos) @ r.T + np.asarray(at))
        return self

    def port(self, id: str, kind: str, pos):
        assert all(p['id'] != id for p in self.ports), f'{self.key}: duplicate port {id}'
        self.ports.append(dict(id=id, kind=kind, pos=[round(float(v), 4) for v in pos]))

    def world(self, part) -> tuple[np.ndarray, np.ndarray]:
        r = _rotation(part['turn'])
        return np.asarray(part['geo'].pts) @ r.T + np.asarray(part['at']), np.asarray(part['geo'].nrm) @ r.T

    def bounds(self) -> tuple[np.ndarray, np.ndarray]:
        pts = np.concatenate([self.world(p)[0] for p in self.parts])
        return pts.min(0), pts.max(0)

    def triangles(self) -> int:
        return sum(p['geo'].triangles() for p in self.parts)

    def info(self) -> dict:
        """The manifest entry, typed as ModelInfo in src/engine/scene.ts."""
        return dict(key=self.key, size=list(self.size), rackUnits=self.units, **self.extra, ports=self.ports,
                    parts=[dict(id=p['id'], name=p['id'], component=p['component'], label=p['label'], explode=p['explode'])
                           for p in self.parts])

    def problems(self) -> list[str]:
        """Checks a person would otherwise find by looking: wrong size, parts through the shell, faces that flicker."""
        out = []
        lo, hi = self.bounds()
        want_lo, want_hi = np.array([-self.w / 2, 0, -self.d]), np.array([self.w / 2, self.h, 0])
        for k, axis in enumerate('xyz'):
            if abs(lo[k] - want_lo[k]) > 0.001 or abs(hi[k] - want_hi[k]) > 0.001:
                out.append(f'{axis} spans {lo[k]:.4f}..{hi[k]:.4f}, want {want_lo[k]:.4f}..{want_hi[k]:.4f}')
        for p in self.parts:
            pts = self.world(p)[0]
            if (pts.min(0) < want_lo - 0.001).any() or (pts.max(0) > want_hi + 0.001).any():
                out.append(f"part {p['id']} reaches {pts.min(0).round(3)}..{pts.max(0).round(3)}")
            if self.units:
                behind = np.abs(pts[pts[:, 2] < -0.024, 0])  # everything behind the mounting ears passes between the rack posts
                if behind.size and behind.max() > 0.2255:
                    out.append(f"part {p['id']} is {behind.max() * 1000:.0f} mm from the centre line, too wide for a rack")
        cover = next((p for p in self.parts if p['id'] == 'cover'), None)
        if cover:
            limit = self.world(cover)[0][:, 1].max() - 0.0019
            out += [f"part {p['id']} pokes {(top - limit) * 1000:.1f} mm through the cover" for p in self.parts
                    if p['inside'] and (top := self.world(p)[0][:, 1].max()) > limit]
        out += [f"port {p['id']} is not on the front or rear" for p in self.ports
                if min(abs(p['pos'][2]), abs(p['pos'][2] + self.d)) > 0.045]
        out += self._flicker()
        return out

    def _flicker(self) -> list[str]:
        """Faces that share a plane, look the same way and overlap, so the renderer cannot decide which is in front."""
        planes: dict = {}
        for p in self.parts:
            pts, nrm = self.world(p)
            for mat, s, n in p['geo'].faces:
                q, m = pts[s:s + n], nrm[s]
                a = int(np.argmax(np.abs(m)))
                if abs(m[a]) < 0.999 or np.ptp(q[:, a]) > 1e-6:
                    continue
                b, c = [k for k in range(3) if k != a]
                area = 0.5 * abs(np.dot(q[:, b], np.roll(q[:, c], 1)) - np.dot(q[:, c], np.roll(q[:, b], 1)))
                w, h = np.ptp(q[:, b]), np.ptp(q[:, c])
                if area < 0.9 * w * h:  # not a rectangle
                    continue
                planes.setdefault((a, m[a] > 0, round(float(q[0, a]), 4)), []).append(
                    (q[:, b].min(), q[:, b].max(), q[:, c].min(), q[:, c].max(), p['id'], mat))
        found: dict = {}
        for (a, s, v), rects in planes.items():
            rects.sort()
            for i, r in enumerate(rects):
                for t in rects[i + 1:]:
                    if t[0] >= r[1] - 2e-4:
                        break
                    dx, dy = min(r[1], t[1]) - t[0], min(r[3], t[3]) - max(r[2], t[2])
                    if dx > 2e-4 and dy > 2e-4 and dx * dy > 4e-6 and (r[5] != t[5] or r[4] != t[4]):
                        k = (r[4], r[5], t[4], t[5], 'xyz'[a], '+' if s else '-', v)
                        found[k] = found.get(k, 0) + dx * dy
        return [f'flicker {k[0]}/{k[1]} with {k[2]}/{k[3]} at {k[4]}{k[5]}={k[6]} ({area * 1e4:.1f} cm2)'
                for k, area in sorted(found.items(), key=lambda kv: -kv[1])]

    def to_blender(self):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        shared: dict = {}
        for p in self.parts:
            geo = p['geo']
            if id(geo) not in shared:
                shared[id(geo)] = geo.mesh(p['id'])
            ob = bpy.data.objects.new(p['id'], shared[id(geo)])
            x, y, z = p['at']
            ob.location = (x, -z, y)
            ob.rotation_euler = (0, 0, math.radians(p['turn']))
            ob['part'], ob['component'], ob['label'] = p['id'], p['component'], p['label']
            ob['explode'] = p['explode']
            if p['inside']:
                ob['inside'] = True
            bpy.context.scene.collection.objects.link(ob)

    def export(self, folder: str) -> str:
        self.to_blender()
        path = os.path.join(folder, f'{self.key}.glb')
        with open(os.devnull, 'w') as quiet:  # the exporter prints progress for every mesh
            with contextlib.redirect_stdout(quiet):
                bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_apply=True, export_extras=True,
                                          export_animations=False, export_skins=False, export_morph=False)
        shrink(path)
        return path


# ---------------------------------------------------------------- smaller files

def shrink(path: str):
    """Rewrite a GLB without waste: no texture coordinates on materials that have no texture, and identical data stored once."""
    raw = open(path, 'rb').read()
    n = struct.unpack('<I', raw[12:16])[0]
    doc, blob = json.loads(raw[20:20 + n]), raw[28 + n:]
    views, accs = doc['bufferViews'], doc['accessors']
    out, new_views, new_accs, seen = io.BytesIO(), [], [], {}

    def store(data: bytes, **view) -> int:
        out.write(b'\0' * (-out.tell() % 4))
        new_views.append(dict(buffer=0, byteOffset=out.tell(), byteLength=len(data), **view))
        out.write(data)
        return len(new_views) - 1

    def data_of(acc) -> bytes:
        v = views[acc['bufferView']]
        size = {5126: 4, 5125: 4, 5123: 2, 5121: 1}[acc['componentType']] * {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[acc['type']]
        start = v.get('byteOffset', 0) + acc.get('byteOffset', 0)
        return blob[start:start + size * acc['count']]

    def copy(k: int, role: str) -> int:
        acc, data = dict(accs[k]), data_of(accs[k])
        key = (acc['componentType'], acc['type'], data)
        if key not in seen:
            view = dict(target=34963) if role == 'INDEX' else dict(target=34962)
            acc['bufferView'] = store(data, **view)
            acc.pop('byteOffset', None)
            new_accs.append(acc)
            seen[key] = len(new_accs) - 1
        return seen[key]

    for mesh in doc.get('meshes', []):
        for prim in mesh['primitives']:
            mat = doc['materials'][prim['material']]
            textured = 'baseColorTexture' in mat.get('pbrMetallicRoughness', {}) or 'emissiveTexture' in mat
            prim['attributes'] = {k: copy(v, k) for k, v in prim['attributes'].items() if textured or not k.startswith('TEXCOORD')}
            prim['indices'] = copy(prim['indices'], 'INDEX')
    for image in doc.get('images', []):
        v = views[image['bufferView']]
        image['bufferView'] = store(blob[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']])
    data = out.getvalue()
    data += b'\0' * (-len(data) % 4)
    doc.update(bufferViews=new_views, accessors=new_accs, buffers=[dict(byteLength=len(data))])
    text = json.dumps(doc, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, 28 + len(text) + len(data)))
        f.write(struct.pack('<I4s', len(text), b'JSON') + text)
        f.write(struct.pack('<I4s', len(data), b'BIN\0') + data)
