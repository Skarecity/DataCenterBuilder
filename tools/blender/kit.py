"""Shared parts for hardware models, at true scale.

Every function returns a `Geo` whose origin is the centre of its bottom front edge, facing +Z and extending towards -Z.
A part that belongs at the rear of a machine is built the same way and then placed with turn=180.

No manufacturer logos or artwork. Families are told apart by proportion, sheet-metal colour and touch-point colour:
  ibm      light galvanised body, black front, blue and terracotta touch points
  generic  galvanised body, graphite front, green touch points
  net      slate-painted body, wine touch points
  san      graphite body with a bright port panel, terracotta touch points
"""
from __future__ import annotations

import math

import numpy as np

from geometry import MATERIALS, Geo, Model

U = 0.04445           # one rack unit
RACK_W = 0.4826       # 19 inch faceplate including ears
BODY_W = 0.440        # what fits between the posts
EAR_Z = -0.018        # face of the mounting ears: bezels stand 18 mm proud of the rack rails
REAR_LIP = 0.012      # handles and latches behind the rear panel

STYLES = {
    'ibm': dict(body='steel_galv', perf='perf_steel', bezel='steel_black', mesh='hex_black', carrier='plastic_dark',
                latch='plastic_grey', touch='touch_blue', hot='touch_terracotta', cap='plastic_black'),
    'generic': dict(body='steel_zinc', perf='perf_steel', bezel='steel_graphite', mesh='hex_graphite', carrier='plastic_grey',
                    latch='plastic_dark', touch='touch_green', hot='touch_green', cap='steel_graphite'),
    'san': dict(body='steel_graphite', perf='hex_graphite', bezel='steel_black', mesh='hex_black', carrier='plastic_dark',
                latch='plastic_grey', touch='touch_terracotta', hot='touch_terracotta', cap='steel_black'),
    'net': dict(body='steel_slate', perf='perf_slate', bezel='steel_slate', mesh='perf_slate', carrier='plastic_dark',
                latch='plastic_grey', touch='touch_wine', hot='touch_wine', cap='steel_slate'),
}


def style(name: str) -> dict:
    return STYLES[name]


# ---------------------------------------------------------------- sheet metal

def sheet(g: Geo, mat: str, at, size, holes=(), thickness=0.001, both=True, back_mat=None) -> Geo:
    """A flat panel facing front with rectangular openings. Holes are (centre x, bottom y, width, height) in the panel's frame."""
    (x, y, z), (w, h) = at, size
    boxes = [(hx - hw / 2, hx + hw / 2, hy, hy + hh) for hx, hy, hw, hh in holes]
    xs = sorted({-w / 2, w / 2, *(max(-w / 2, min(w / 2, v)) for b in boxes for v in b[:2])})
    ys = sorted({0, h, *(max(0, min(h, v)) for b in boxes for v in b[2:])})
    open_strips: dict = {}
    pieces = []
    for y0, y1 in zip(ys, ys[1:]):  # merge solid cells along each row, then merge equal runs upwards
        runs, start = [], None
        for x0, x1 in zip(xs, xs[1:]):
            cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
            solid = not any(a < cx < b and c < cy < d for a, b, c, d in boxes)
            if solid and start is None:
                start = x0
            if not solid and start is not None:
                runs.append((start, x0))
                start = None
        if start is not None:
            runs.append((start, xs[-1]))
        now = {}
        for r in runs:
            now[r] = open_strips.pop(r, y0)
        pieces += [(*r, s, y0) for r, s in open_strips.items()]
        open_strips = now
    pieces += [(*r, s, h) for r, s in open_strips.items()]
    for x0, x1, y0, y1 in pieces:
        if x1 - x0 < 1e-5 or y1 - y0 < 1e-5:
            continue
        g.panel(mat, (x + (x0 + x1) / 2, y + y0, z), (x1 - x0, y1 - y0))
        if both:
            g.panel(back_mat or mat, (x + (x0 + x1) / 2, y + y0, z - thickness), (x1 - x0, y1 - y0), 'back')
    return g


def rear_wall(g: Geo, mat: str, z: float, h: float, holes, w=BODY_W, y=0.0) -> Geo:
    """The back panel of a chassis, seen from behind. Holes are given in the machine's own x, not mirrored."""
    s = sheet(Geo(), mat, (0, 0, 0), (w, h), [(-hx, hy, hw, hh) for hx, hy, hw, hh in holes])
    return g.add(s, (0, y, z), turn=180)


def tray(st, h, d, z0=-0.020, lip=REAR_LIP, w=BODY_W, rail=True, lid=0.0020) -> Geo:
    """Floor and side walls of a rack chassis, open at the top and the rear."""
    g, t, length = Geo(), 0.0012, d - lip + z0
    body = st['body']
    g.box(body, (0, 0, z0), (w, t, length))
    side_h = h - t - lid
    for s in (-1, 1):
        x = s * (w / 2 - t / 2)
        g.box(body, (x, t, z0), (t, side_h, length), skip='under')
        g.box(body, (s * (w / 2 - 0.004), h - lid - t, z0), (0.0056, t, length), skip='under')  # hem the lid rests on
        if rail:  # slide rail riveted to the side
            rh = min(0.030, h * 0.6)
            g.box('steel_bright', (s * (w / 2 + 0.0012), (h - rh) / 2, z0 - 0.02), (0.0024, rh, length - 0.05), skip='left' if s > 0 else 'right')
            for f in (0.12, 0.5, 0.88):  # shoulder screws
                g.disc('steel_black', (s * (w / 2 + 0.0026), h / 2, z0 - length * f), 0.0045, 'right' if s > 0 else 'left')
    return g


def lid(st, h, d, z0=-0.020, z1=None, lip=REAR_LIP, w=BODY_W, vents=(), latch=True, mat=None, thickness=0.0020, seam=0.27) -> Geo:
    """Top cover: rolled edges, a seam between the fixed front bridge and the sliding cover, raised stiffening panels,
    screws, a latch and a service label. Its top is exactly at height h. Vents are (centre x, front z, width, depth)."""
    g = Geo()
    z1 = -(d - lip) if z1 is None else z1
    length, body, rise = z0 - z1, mat or st['body'], 0.0012
    top = h - rise
    g.box(body, (0, h - thickness, z0), (w, thickness - rise, length), bevel=0.0004)
    for s in (-1, 1):
        g.box(body, (s * (w / 2 - 0.0085), h - 0.011, z0 - 0.004), (0.0008, 0.0092, length - 0.008), skip='top')
    zs = z0 - length * seam
    g.panel('void', (0, top + 0.0002, zs), (w - 0.002, 0.0014), 'top')
    back = length * (1 - seam)
    for k in range(3 if back > 0.25 else 2):  # raised panels, folded into the sheet to stop it drumming
        n = 3 if back > 0.25 else 2
        g.box(body, ((k - (n - 1) / 2) * w / n, top, zs - 0.020), (w / n - 0.022, rise, back * 0.60), bevel=0.0011, skip='under')
    if length * seam > 0.07:
        g.box(body, (0, top, z0 - 0.016), (w - 0.05, rise, length * seam - 0.034), bevel=0.0011, skip='under')
    for vx, vz, vw, vd in vents:
        g.panel(st['perf'], (vx, h + 0.0, vz), (vw, vd), 'top')
    for sx in (-1, 0, 1):
        for z in (z0 - 0.007, zs + 0.007, z1 + 0.008):
            g.disc('steel_black', (sx * (w / 2 - 0.016), top + 0.0003, z), 0.0024, 'top', 6)
    if latch:
        lz = z1 + back * 0.24
        g.box('plastic_black', (0, top, lz), (0.070, 0.0005, 0.036), skip='under')
        g.box(st['touch'], (0, top + 0.0005, lz - 0.006), (0.044, 0.0006, 0.022), bevel=0.0005, skip='under')
        g.panel('label', (w * 0.32, top + 0.0003, lz + 0.002), (0.088, 0.036), 'top', fit=True)
    return g


def ears(st, h, y=0.0, mat=None) -> Geo:
    """Flat 19 inch mounting ears with their screw holes."""
    g, w = Geo(), (RACK_W - BODY_W) / 2
    for s in (-1, 1):
        x = s * (RACK_W / 2 - w / 2)
        g.box(mat or st['body'], (x, y + 0.0005, EAR_Z), (w, h - 0.001, 0.002), bevel=0.0003)
        g.box(mat or st['body'], (s * (BODY_W / 2 - 0.0002), y + 0.003, EAR_Z - 0.002), (0.0016, h - 0.006, 0.03), skip='front')
        n = max(2, round(h / U) + 1) if h > 0.05 else 2
        for k in range(n):
            hy = y + h * (0.16 + 0.68 * k / (n - 1))
            g.panel('void', (s * (RACK_W / 2 - 0.0085), hy - 0.003, EAR_Z + 0.0002), (0.010, 0.006))
    return g


def end_caps(st, h, y=0.0, depth=0.018, led=True) -> Geo:
    """Moulded caps that cover the ears: status lights on the left, a release slot on both."""
    g, w, face = Geo(), 0.0212, -0.0012
    for s in (-1, 1):
        x = s * (RACK_W / 2 - w / 2)
        g.box(st['cap'], (x, y + 0.0004, face), (w, h - 0.0008, depth + face - 0.0004), bevel=0.0018)
        g.frame(st['latch'], (x, y + h * 0.09, 0), (w * 0.66, h * 0.36, 0.0010), 0.0010, back='void')
        g.box(st['touch'], (x, y + h * 0.09 + 0.0020, -0.0002), (w * 0.44, min(0.0045, h * 0.08), 0.0008), skip='back')
        if s < 0 and led:
            for k, c in enumerate(('led_green', 'led_blue', 'led_amber')):
                g.panel(c, (x, y + h * (0.86 - 0.11 * k), face + 0.0002), (0.0032, 0.0018))
    return g


def mesh_bezel(st, w, h, depth=0.020, rows=1, badge=True) -> Geo:
    """A front bezel: rolled frame, recessed hexagonal mesh. `badge` adds a plain pull tab, never a logo."""
    g, edge = Geo(), 0.0045
    g.box(st['bezel'], (0, 0, 0), (w, edge, depth), bevel=0.0012)
    g.box(st['bezel'], (0, h - edge, 0), (w, edge, depth), bevel=0.0012)
    for s in (-1, 1):
        g.box(st['bezel'], (s * (w / 2 - edge / 2), edge, -0.0004), (edge, h - 2 * edge, depth - 0.0008), skip='top under')
    row_h = (h - 2 * edge) / rows
    for k in range(rows):
        g.panel(st['mesh'], (0, edge + k * row_h, -0.0045), (w - 2 * edge, row_h))
        if k:
            g.box(st['bezel'], (0, edge + k * row_h - 0.0015, -0.0005), (w - 2 * edge, 0.003, 0.006), bevel=0.0008, skip='back')
    g.panel('void', (0, edge, -depth + 0.001), (w - 2 * edge, h - 2 * edge), 'back')
    if badge:
        g.box(st['cap'], (0, h - 0.0105, -0.0012), (0.058, 0.0085, 0.005), bevel=0.001, skip='back')
        g.box(st['touch'], (0, h - 0.0088, -0.0004), (0.030, 0.0018, 0.002), skip='back')
    return g


# ---------------------------------------------------------------- drives

def carrier(short, tall, depth, st, *, flat=False, wide=False, body='aluminium', led='led_green') -> Geo:
    """A drive in its hot-swap carrier: vent, latch lever with a coloured tip, two lights, and the drive behind it.

    Built upright (short side across). `flat` lays it on its side with the latch to the right. `wide` is a flash module
    with a deeper finned face.
    """
    g, wall = Geo(), min(0.0012, short * 0.09)
    g.frame(st['carrier'], (0, 0, 0), (short, tall, 0.014), wall, back='void')
    latch_h = tall * (0.30 if not wide else 0.24)
    vent_y = latch_h + wall
    g.panel(st['mesh'], (0, vent_y, -0.0030), (short - 2 * wall, tall - vent_y - wall))
    if wide:
        for k in range(1, 4):
            g.box(st['carrier'], (0, vent_y + (tall - vent_y) * k / 4 - 0.0008, -0.0008), (short - 2 * wall, 0.0016, 0.0022), skip='back left right')
    g.box(st['latch'], (0, wall, -0.0006), (short - 2 * wall - 0.0004, latch_h - wall, 0.010), bevel=min(0.0010, short * 0.08), skip='back')
    g.box(st['hot'], (0, latch_h - 0.0042, -0.0001), (short - 2 * wall - 0.0010, 0.0036, 0.002), skip='back')
    g.panel(led, (-short * 0.17, wall + latch_h * 0.16, -0.0004), (short * 0.16, short * 0.13))
    g.panel('led_blue', (short * 0.17, wall + latch_h * 0.16, -0.0004), (short * 0.16, short * 0.13))
    bw, bh = short - 0.0022, tall - 0.0040
    g.box(body, (0, 0.0020, -0.014), (bw, bh, depth - 0.014), skip='front', back='pcb_dark')
    g.panel('label', (bw / 2 + 0.0002, 0.0020 + bh * 0.18, -0.030 - depth * 0.28), (depth * 0.56, bh * 0.64), 'right', fit=True)
    if flat:  # latch to the right, still resting on y = 0
        return Geo().add(g, (tall / 2, short / 2, 0), roll=90)
    return g


def drive_cage(st, w, h, depth, y, x=0.0, z=-0.001, posts=()) -> Geo:
    """The sheet-metal shell drives slide into, open at the front, with a backplane at the rear."""
    g = Geo()
    g.frame('steel_black', (x, y, z), (w, h, depth), 0.0008, inner='steel_galv')
    for p in posts:
        g.box('steel_black', (p, y, z), (0.0016, h, 0.02), skip='under top back')
    return g


def backplane(w, h, y=0.0, connectors=24) -> Geo:
    """The board every drive plugs into: tall, thin, with slots cut for air."""
    g = Geo()
    g.box('pcb', (0, y, 0), (w, h, 0.0024))
    n = connectors
    for k in range(n):
        x = (k - (n - 1) / 2) * (w * 0.96 / n)
        g.box('plastic_black', (x, y + h * 0.2, 0.004), (0.004, h * 0.55, 0.004), skip='back')
    for k in range(3):
        g.box('plastic_light', ((k - 1) * w * 0.3, y + h * 0.72, -0.0024), (0.036, h * 0.16, 0.007), skip='front')
    return g


# ---------------------------------------------------------------- cooling and power

def fan(w, h, d, st, *, seg=20, guard=True, frame='plastic_black', tab=True, blades=7, rear=True, lite=False) -> Geo:
    """An axial fan module, air entering at the front."""
    g, r, cy = Geo(), min(w, h) / 2 - 0.0028, h / 2
    g.round_opening(frame, (0, 0, 0), (w, h), r, d * 0.55, seg, inner='plastic_dark')
    g.box(frame, (0, 0, 0), (w, h, d), skip='front' if rear else 'front back')
    hub = r * 0.36
    g.cylinder('plastic_dark', (0, cy, -d * 0.10), hub, d * 0.4, seg=max(10, seg // 2), caps='near')
    if not lite:
        g.ring('steel_bright', (0, cy, -d * 0.10 + 0.0003), hub * 0.35, hub * 0.72, seg=max(8, seg // 2))
    for k in range(blades):  # each blade is one twisted sheet
        a0, a1 = math.tau * k / blades, math.tau * (k + 0.72) / blades
        def p(rad, a, z): return (rad * math.cos(a), cy + rad * math.sin(a), z)
        g.face('fan_blade', [p(hub, a0, -d * 0.12), p(r * 0.97, a0 + 0.12, -d * 0.12), p(r * 0.97, a1 + 0.12, -d * 0.42), p(hub, a1, -d * 0.42)])
    g.ring('void', (0, cy, -d * 0.54), 0.0001, r, seg)
    if guard:
        for f in ((0.66,) if lite else (0.42, 0.68, 0.94)):
            g.ring('steel_bright', (0, cy, -0.0006), r * f - 0.0006, r * f + 0.0006, seg)
        for k in range(2):
            g.panel('steel_bright', (0, cy - 0.0007, -0.0008), (2 * r, 0.0014)) if k == 0 else g.panel('steel_bright', (0, cy - r, -0.0008), (0.0014, 2 * r))
    if tab:
        g.box(st['hot'], (0, h, -d * 0.35), (w * 0.42, 0.004, d * 0.32), bevel=0.0008, skip='under')
        g.panel('led_green', (w * 0.40, h * 0.04, 0.0002 - 0.0004), (0.0022, 0.0022))
    return g


def inlet(kind='c14') -> Geo:
    """A mains inlet standing 2.4 mm off its plate: C14 (10 A) or the larger C20 (16 A) with its flat pins."""
    g = Geo()
    w, h = (0.027, 0.0200) if kind == 'c14' else (0.0330, 0.0240)
    g.frame('plastic_black', (0, 0, 0), (w, h, 0.0022), 0.0022, back='void')
    for px, py in ((-0.007, 0.0), (0.007, 0.0), (0.0, 0.0045)):
        size = (0.0022, 0.0048, 0.0016) if kind == 'c14' else (0.0062, 0.0022, 0.0016)
        g.box('nickel', (px * (1 if kind == 'c14' else 1.25), h / 2 - 0.0045 + py, -0.0005), size, skip='back')
    return g.port('in', 'power', (0, h / 2, 0))


def psu(w, h, d, st, plug='c14', *, fan_face=True, side=1, upright=False) -> Geo:
    """A hot-swap power supply: vented face with its own fan, inlet, pull handle, coloured latch, one light.

    The face stands 10 mm behind the handle, so the handle is the part at z = 0. `side` puts the inlet right (1) or left.
    """
    if upright:
        return Geo().add(psu(h, w, d, st, plug, fan_face=fan_face, side=side), (w / 2, h / 2, 0), roll=90)
    g, face = Geo(), -0.010
    g.box('steel_galv', (0, 0, face), (w, h, d + face), skip='front', back='plastic_black')
    g.panel('perf_steel', (0, 0, face), (w, h))
    iw = 0.033 if plug == 'c20' else 0.027
    ih = 0.024 if plug == 'c20' else 0.020
    ix = side * (w / 2 - iw / 2 - 0.005)
    plate = min(ih + 0.004, h - 0.002)
    g.box('steel_galv', (ix, (h - plate) / 2, face + 0.0012), (iw + 0.004, plate, 0.0012), skip='back')
    g.add(inlet(plug), (ix, (h - ih) / 2, face + 0.0036))
    fx, r = -side * (iw / 2 + 0.002), min(h * 0.42, (w - iw - 0.016) / 2)
    if fan_face and r > 0.008:
        g.ring('steel_black', (fx, h / 2, face + 0.0006), 0.0001, r, 16)
        g.ring('steel_bright', (fx, h / 2, face + 0.0010), r * 0.92, r * 1.02, 16)
        g.ring('steel_bright', (fx, h / 2, face + 0.0010), r * 0.50, r * 0.57, 16)
        g.ring('plastic_grey', (fx, h / 2, face + 0.0010), 0.0001, r * 0.26, 12)
    hx = side * (w / 2 - iw - 0.0105)  # handle between the fan and the inlet
    for e in (0.10, 0.84):
        g.box('plastic_black', (hx, h * e, -0.001), (0.0050, h * 0.06, 0.009), skip='back')
    g.box('plastic_black', (hx, h * 0.08, 0), (0.0055, h * 0.84, 0.0032), bevel=0.0009)
    g.box(st['hot'], (-side * (w / 2 - 0.0035), h * 0.18, -0.003), (0.0050, h * 0.62, 0.007), bevel=0.0009, skip='back')
    g.panel('led_green', (hx + side * 0.006, h * 0.88, face + 0.0014), (0.0022, 0.0022))
    g.panel('label', (0, h + 0.0002, -d * 0.35), (w * 0.62, d * 0.32), 'top', fit=True)
    return g


def battery(w, h, d, st) -> Geo:
    g = Geo()
    g.box('plastic_black', (0, 0, -0.004), (w, h, d - 0.004), bevel=0.0015)
    g.box(st['hot'], (0, h * 0.3, 0), (w * 0.5, h * 0.34, 0.006), bevel=0.001, skip='back')
    g.panel('label', (0, h + 0.0002, -d * 0.3), (w * 0.8, d * 0.5), 'top', fit=True)
    return g


# ---------------------------------------------------------------- processors, memory, boards

def heatsink(w, h, d, fins, mat='aluminium', base=0.006, along='z') -> Geo:
    """Folded-fin heatsink with air running front to rear."""
    g = Geo()
    g.box(mat, (0, 0, 0), (w, base, d), skip='under')
    for k in range(fins):
        x = (k - (fins - 1) / 2) * (w - 0.001) / (fins - 1)
        g.box(mat, (x, base, -0.001), (0.0007, h - base, d - 0.002), skip='under')
    return g


def processor(w, h, d, *, fins=24, mat='aluminium', pipes=0) -> Geo:
    """A processor under its heatsink: socket frame, module edge, fins, four spring screws, optional heat pipes."""
    g = Geo()
    g.box('steel_bright', (0, 0, 0), (w * 1.06, 0.003, d * 1.06), bevel=0.0006, skip='under')
    g.box('pcb_dark', (0, 0.003, -d * 0.04), (w * 0.86, 0.002, d * 0.92), skip='under top')
    g.box('copper', (0, 0.005, -d * 0.03), (w * 0.8, 0.003, d * 0.94), skip='under top')
    g.add(heatsink(w, h - 0.008, d, fins, mat), (0, 0.008, -d * 0.03))
    for sx in (-1, 1):
        for sz in (0.10, 0.96):
            g.cylinder('steel_bright', (sx * w * 0.46, h * 0.52, -d * sz), 0.0032, h * 0.5, 'y', 8, caps='near')
    for k in range(pipes):
        px = (k - (pipes - 1) / 2) * w * 0.7 / max(1, pipes - 1)
        g.cylinder('copper', (px, h * 0.72, -d * 0.03 + 0.002), 0.003, 0.003, 'z', 8, caps='near')
    return g


def block_processor(w, h, d, mat='copper', top='copper', bolts='void', lite=0) -> Geo:
    """The large heatsink of a high-end server module: stacked fins below, a flat pressure plate with bolts on top."""
    g = Geo()
    g.box('steel_bright', (0, 0, 0.010), (w * 0.98, 0.006, d + 0.020), bevel=0.001, skip='under')
    g.box('pcb_dark', (0, 0.006, 0), (w * 0.9, 0.003, d), skip='under top')
    n = 10 - 3 * lite
    for k in range(n):
        g.box(mat, (0, 0.009 + (h - 0.024) * k / n, 0), (w * 0.92, (h - 0.024) / n * 0.45, d), skip='under' if k else '')
    g.box(top, (0, h - 0.015, 0), (w * 0.94, 0.015, d), bevel=0.0012)
    for k in range(8 if lite < 2 else 0):
        g.cylinder(bolts, ((k % 4 - 1.5) * w * 0.2, h + (0.0002 if bolts == 'void' else 0.002), -d * (0.25 if k < 4 else 0.75)), 0.0026,
                   0.0001 if bolts == 'void' else 0.002, 'y', 8, caps='near')
    for s in (-1, 1):
        g.box('steel_bright', (0, 0.009, 0.009 if s > 0 else -d - 0.001), (w * 0.5, h * 0.35, 0.007), bevel=0.001, skip='under')
    return g


def regulator_bank(n, pitch, st, *, h=0.09, d=0.085, lite=0) -> Geo:
    """Voltage regulator cards on edge, each with a coloured plastic grip along the top."""
    g = Geo()
    for k in range(n):
        x = (k - (n - 1) / 2) * pitch
        g.box('pcb', (x, 0, 0), (0.0016, h - 0.010, d), skip='under')
        if lite:
            g.box(st['touch'], (x, h - 0.012, 0.002), (0.0060, 0.010, d + 0.004), skip='under')
            continue
        g.box('chip', (x + 0.0035, h * 0.18, -d * 0.12), (0.0050, h * 0.45, d * 0.74), skip='left')
        g.box(st['touch'], (x, h - 0.012, 0.002), (0.0070, 0.012, 0.014), bevel=0.001, skip='under')
        g.box(st['touch'], (x, h - 0.012, -d + 0.012), (0.0070, 0.012, 0.014), bevel=0.001, skip='under')
        g.box(st['touch'], (x, h - 0.012, -0.012), (0.0035, 0.006, d - 0.024), skip='under front back')
    return g


def dimm_bank(n, pitch, st, *, length=0.133, h=0.031, kind='dimm', lite=0) -> Geo:
    """Memory modules standing on edge along the airflow. 'ddimm' is the enclosed module Power servers use.

    `lite` drops what cannot be seen in a packed row: 1 loses the slots, 2 also the sides of modules inside the row.
    """
    g = Geo()
    for k in range(n):
        x = (k - (n - 1) / 2) * pitch
        if lite:
            w = min(0.0046, pitch * 0.66)
            hidden = 'under' if lite == 1 or k in (0, n - 1) else 'under left right'
            g.box('steel_black', (x, 0, -0.004), (w, h, length - 0.008), skip=hidden)
            for z in (-0.0045, -length + 0.0115):
                g.panel(st['touch'], (x, h + 0.0002, z), (w, 0.007), 'top')
            if lite == 1:
                g.panel('steel_bright', (x, h + 0.0002, -length * 0.44), (w * 0.8, length * 0.12), 'top')
            continue
        g.box('plastic_black', (x, 0, 0.004), (min(0.0052, pitch * 0.72), 0.0055, length + 0.008), skip='under')
        if kind == 'ddimm':
            g.box('steel_black', (x, 0.0055, -0.004), (min(0.0046, pitch * 0.66), h - 0.0055, length - 0.008), skip='under')
            for z in (-0.0005, -length + 0.0075):
                g.box(st['touch'], (x, h - 0.012, z), (min(0.0042, pitch * 0.6), 0.013, 0.007), skip='under')
            g.panel('steel_bright', (x, h + 0.0002, -length * 0.44), (min(0.0040, pitch * 0.55), length * 0.12), 'top')
        else:
            g.box('pcb_dark', (x, 0.0035, 0), (0.0013, h - 0.0035, length), skip='under left right')
            tile = MATERIALS['dimm']['tile'][1]
            for s in (-1, 1):  # one texture tile from contacts to top edge, repeated along the module
                px, y0 = x + s * 0.00065, 0.0035
                g.face('dimm', [(px, y0, 0), (px, y0, -length), (px, h, -length), (px, h, 0)], [(s, 0, 0)] * 4, [(0, 0), (length, 0), (length, tile), (0, tile)])
            for z in (0.0036, -length + 0.0005):
                g.box('plastic_light', (x, 0.0030, z), (min(0.0044, pitch * 0.6), h * 0.62, 0.0036), skip='under')
    return g


def board(w, d, *, seed=1, parts=26, keep_clear=(), mat='pcb') -> Geo:
    """A main board: patterned top plus loose chips, coils, capacitors and connectors away from `keep_clear`
    rectangles, which are (centre x, front z, width, depth) in the board's frame."""
    g = Geo()
    g.box(mat, (0, 0, 0), (w, 0.0022, d))
    rng = np.random.default_rng(seed)
    placed = [(cx - cw / 2, cx + cw / 2, cz - cd, cz) for cx, cz, cw, cd in keep_clear]
    tries = 0
    while parts and tries < 900:
        tries += 1
        kind = int(rng.integers(0, 6))
        pw, pd, ph, pm = [(0.016, 0.016, 0.003, 'chip'), (0.009, 0.009, 0.006, 'plastic_grey'), (0.007, 0.007, 0.011, 'steel_bright'),
                          (0.030, 0.007, 0.009, 'plastic_light'), (0.024, 0.024, 0.009, 'aluminium'), (0.007, 0.022, 0.008, 'plastic_black')][kind]
        x, z = rng.uniform(-w / 2 + pw, w / 2 - pw), -rng.uniform(pd * 0.5, d - pd * 1.5)
        r = (x - pw / 2 - 0.002, x + pw / 2 + 0.002, z - pd - 0.002, z + 0.002)
        if any(r[0] < q[1] and r[1] > q[0] and r[2] < q[3] and r[3] > q[2] for q in placed):
            continue
        placed.append(r)
        parts -= 1
        if kind == 2:
            g.cylinder(pm, (x, 0.0022 + ph, z - pd / 2), pw / 2, ph, 'y', 8, caps='near')
        else:
            g.box(pm, (x, 0.0022, z), (pw, ph, pd), skip='under')
    return g


# ---------------------------------------------------------------- ports

CAGES = {  # width, height, material, port kind
    'sfp': (0.0140, 0.0102, 'nickel'), 'qsfp': (0.0190, 0.0102, 'nickel'), 'rj45': (0.0156, 0.0134, 'nickel'),
    'cxp': (0.0240, 0.0110, 'nickel'), 'sas': (0.0130, 0.0100, 'nickel'), 'usb': (0.0140, 0.0062, 'nickel'),
    'serial': (0.0170, 0.0090, 'steel_bright'), 'video': (0.0170, 0.0090, 'steel_bright'),
}


def cage(kind, *, optic=None, depth=0.0027) -> Geo:
    """A port, or with `optic` a transceiver in it: a colour for the pull tab ('touch_blue' and so on).

    By default it is shallow enough to stand 3 mm off a plate; pass `depth` where there is a real opening behind it.
    """
    w, h, mat = CAGES[kind]
    g = Geo()
    if optic:
        g.frame(mat, (0, 0, 0), (w, h, 0.0024), 0.0007, back='steel_galv')
        for s in (-1, 1):
            g.panel('void', (s * w * 0.21, h * 0.30, -0.0022), (w * 0.26, h * 0.42))
        g.box(optic, (0, h * 0.12, -0.0010), (w * 0.72, h * 0.11, 0.0014), skip='back')
        return g
    g.frame(mat, (0, 0, 0), (w, h, depth), 0.0008, back='void')
    if kind == 'rj45':
        g.panel('gold', (0, h * 0.62, -min(depth, 0.006) + 0.0003), (w * 0.55, h * 0.16))
        for s, c in ((-1, 'led_green'), (1, 'led_amber')):
            g.panel(c, (s * w * 0.33, h * 0.86, 0.0002), (w * 0.17, h * 0.10))
    if kind == 'usb':
        g.box('touch_blue', (0, h * 0.25, -0.0008), (w * 0.62, h * 0.20, 0.0018), skip='back')
    return g


def port_block(kind, cols, rows, *, port_kind, first=0, prefix='p', pitch=None, group=0, gap=0.0, optic=None, order='column', depth=0.0027) -> Geo:
    """A bank of cages. Ports are numbered down each column (0 above 1) or, with order='row', along each row."""
    w, h, _ = CAGES[kind]
    px, py = pitch or (w + 0.0003, h + 0.0012)
    g, unit = Geo(), cage(kind, optic=optic, depth=depth)
    total = cols * px + (gap * ((cols - 1) // group) if group else 0)
    for c in range(cols):
        x = -total / 2 + px / 2 + c * px + (gap * (c // group) if group else 0)
        for r in range(rows):
            y = (rows - 1 - r) * py
            g.add(unit, (x, y, 0))
            n = first + (c * rows + r if order == 'column' else r * cols + c)
            g.port(f'{prefix}{n}', port_kind, (x, y + h / 2, 0))
    return g


# ---------------------------------------------------------------- adapters

ADAPTERS = {  # cage, count, port kind, optic tab
    'fc4': ('sfp', 4, 'fc', 'touch_blue'), 'fc2': ('sfp', 2, 'fc', 'touch_blue'), 'ficon2': ('sfp', 2, 'ficon', 'cable_yellow'),
    'eth2': ('sfp', 2, 'eth', None), 'eth4': ('rj45', 4, 'eth', None), 'qsfp2': ('qsfp', 2, 'eth', None),
    'sas2': ('sas', 2, 'sas', None), 'cxp2': ('cxp', 2, 'pcie', None), 'blank': (None, 0, '', None),
}


def pcie_card(kind, st, *, h=0.110, depth=0.165, cassette=False, w=0.0186, lite=0) -> Geo:
    """A PCIe adapter standing on edge: bracket and ports at the front, board, heatsink, gold edge connector.

    `cassette` wraps it in the hot-swap carrier high-end servers use. Port ids are p0, p1... from the top.
    """
    cage_kind, n, port_kind, optic = ADAPTERS[kind]
    g = Geo()
    g.box('steel_bright', (0, 0, 0), (w, h, 0.0012), skip='')
    if n:
        cw, ch, _ = CAGES[cage_kind]
        step = min(cw + 0.002, h * 0.80 / n)
        unit = cage(cage_kind, optic=optic) if lite < 2 else Geo().box('nickel', (0, 0, 0), (cw, ch, 0.0028), skip='back').panel('void', (0, ch * 0.16, 0.0002), (cw * 0.8, ch * 0.66))
        for k in range(n):
            cy = h * 0.90 - step * (k + 0.5)
            g.add(unit, (ch / 2 + 0.0005, cy, 0.0030), roll=90)
            g.port(f'p{k}', port_kind, (0, cy, 0.003))
            g.panel('led_green', (-w * 0.40, cy - 0.001, 0.0002), (0.0015, 0.0020))
        low = h * 0.90 - step * n
        if low > 0.018:
            g.panel('perf_steel', (0, 0.004, 0.0002), (w * 0.7, low - 0.008))
        g.box('pcb', (-w * 0.28, 0.008, -0.0012), (0.0016, h - 0.014, depth), skip='front')
        if lite:
            g.box('aluminium', (-w * 0.28 + 0.006, h * 0.34, -depth * 0.38), (0.010, h * 0.42, depth * 0.34), skip='left')
        else:
            g.box('gold', (-w * 0.28, 0.002, -depth * 0.30), (0.0012, 0.006, depth * 0.42), skip='front back top')
            g.add(Geo().add(heatsink(h * 0.42, w * 0.55, depth * 0.34, 9, base=0.002), roll=-90), (-w * 0.28 + 0.0008, h * 0.55, -depth * 0.38))
            g.box('chip', (-w * 0.28 + 0.0018, h * 0.3, -depth * 0.80), (0.002, 0.016, 0.016))
    else:
        g.panel('perf_steel', (0, h * 0.12, 0.0002), (w * 0.62, h * 0.72))
    if cassette:
        g.box(st['touch'], (w * 0.30, h * 0.52, 0.0075), (w * 0.26, h * 0.20, 0.007), bevel=0.0008, skip='back')
        g.box('plastic_grey', (0, h, 0.002), (w, 0.0025, depth * 0.96), skip='under')
        g.box('steel_galv', (w / 2 - 0.0004, 0, -0.0012), (0.0006, h, depth * 0.96), skip='front')
    return g


def service_processor(st, h=0.110, depth=0.18, w=0.0186) -> Geo:
    """The management card: two Ethernet ports for the console, USB, its own small processor and battery."""
    g = Geo()
    g.box('steel_bright', (0, 0, 0), (w, h, 0.0012))
    ethernet, usb = max(0.0168, h * 0.17), max(0.0150, h * 0.16)  # spacing: never closer than the sockets are wide
    top = h - min(0.0145, (h - 2 * ethernet - 2 * usb) / 2)
    for k in range(2):
        cy = top - ethernet * (k + 0.5)
        g.add(cage('rj45'), (0.0068, cy, 0.003), roll=90)
        g.port(f'm{k}', 'mgmt', (0, cy, 0.003))
        g.add(cage('usb'), (0.0032, top - 2 * ethernet - usb * (k + 0.5), 0.003), roll=90)
    g.panel('led_blue', (-w * 0.38, h * 0.12, 0.0002), (0.002, 0.002))
    g.box('pcb', (-w * 0.28, 0.006, -0.0012), (0.0016, h - 0.010, depth), skip='front')
    g.box('aluminium', (-w * 0.28 + 0.005, h * 0.35, -depth * 0.35), (0.008, h * 0.3, h * 0.3))
    g.cylinder('steel_bright', (-w * 0.28 + 0.0050, h * 0.78, -depth * 0.72), 0.009, 0.004, 'x', 12)
    return g


# ---------------------------------------------------------------- panels and consoles

def op_panel(st, w=0.095, h=0.034) -> Geo:
    """Operator panel: two-line display, buttons, USB, status lights."""
    g = Geo()
    g.box('plastic_black', (0, 0, 0), (w, h, 0.03), bevel=0.0012)
    g.frame('plastic_dark', (-w * 0.16, h * 0.30, 0.0004), (w * 0.52, h * 0.52, 0.0003), 0.0016, back='lcd')
    for k in range(3):
        g.cylinder('plastic_grey', (w * 0.24, h * (0.74 - 0.24 * k), 0.0012), 0.0022, 0.0014, seg=8, caps='near')
    g.cylinder('plastic_light', (w * 0.38, h * 0.62, 0.0014), 0.0040, 0.002, seg=12, caps='near')
    for k, c in enumerate(('led_green', 'led_amber', 'led_blue')):
        g.panel(c, (w * (0.31 + 0.055 * k), h * 0.24, 0.0003), (0.0024, 0.0016))
    return g


def shift_z(g: Geo, dz: float) -> Geo:
    return Geo().add(g, (0, 0, dz))


# ---------------------------------------------------------------- tape

def cartridge(tint='touch_wine') -> Geo:
    """A half-inch data cartridge seen edge on: 105.4 wide, 21.5 tall, 102 deep, barcode label on the front."""
    g = Geo()
    g.box('cartridge', (0, 0, 0), (0.1054, 0.0215, 0.102), bevel=0.0016)
    g.panel('label', (-0.004, 0.0050, 0.0003), (0.066, 0.0125), fit=True)
    g.box(tint, (0.040, 0.004, 0.0003), (0.014, 0.0135, 0.002), skip='back')
    g.panel('plastic_grey', (0, 0.0217, -0.028), (0.06, 0.052), 'top')
    return g


def tape_drive(st, w=0.146, h=0.041, d=0.21, *, load_side=True) -> Geo:
    """A half-height tape drive sled: loading slot towards the robot."""
    g = Geo()
    g.box('steel_galv', (0, 0, -0.006), (w, h, d - 0.006), bevel=0.0008)
    g.box('plastic_black', (0, 0, 0), (w, h, 0.0062), bevel=0.0010, skip='back')
    if load_side:
        g.frame('plastic_dark', (0, h * 0.34, 0.0008), (0.112, h * 0.60, 0.010), 0.0016, back='void')
        g.box(st['touch'], (w * 0.36, h * 0.10, 0.0012), (0.014, h * 0.14, 0.003), bevel=0.0005, skip='back')
        g.panel('led_green', (-w * 0.38, h * 0.12, 0.0003), (0.004, 0.002))
    return g


# ---------------------------------------------------------------- arranging parts

def lay_out(m: Model, id: str, component: str, one: str, many: str, geo: Geo, places, *, group=1, explode=(0, 0, 0),
            turn=0, inside=False, first=1, total=None, ports=None, tail=''):
    """Place identical parts at `places`, separately or `group` at a time, and number them for people.

    one='Fan', many='Fans' gives "Fan 3 of 6" or "Fans 1 to 3 of 6". Groups at the same spacing share one mesh.
    """
    places = [tuple(p) for p in places]
    total = total or len(places)
    shared: dict = {}
    for k in range(0, len(places), group):
        chunk = places[k:k + group]
        a, b = first + k, first + k + len(chunk) - 1
        label = (f'{one} {a} of {total}' if a == b else f'{many} {a} to {b} of {total}') if total > 1 else one
        origin = chunk[0]
        key = tuple(tuple(np.round(np.subtract(p, origin), 5)) for p in chunk)
        if key not in shared:
            if len(chunk) == 1:
                shared[key] = geo
            else:
                g = Geo()
                for i, p in enumerate(chunk):  # offsets are in the machine frame; undo the turn applied to the whole part
                    g.add(geo, _unturn(np.subtract(p, origin), turn), prefix=f'{chr(97 + i)}-' if geo.ports else '')
                shared[key] = g
        pid = f'{id}-{a}' if total > 1 else id
        m.part(pid, component, label + tail, shared[key], origin, explode, turn, inside,
               ports=(ports(a) if callable(ports) else f'{pid}-') if geo.ports else '')


def _unturn(v, turn):
    a = math.radians(-turn)
    return (v[0] * math.cos(a) + v[2] * math.sin(a), v[1], -v[0] * math.sin(a) + v[2] * math.cos(a))


def spread(n, pitch, y, z, x=0.0):
    """n places in a row, centred on x."""
    return [(x + (k - (n - 1) / 2) * pitch, y, z) for k in range(n)]


# ---------------------------------------------------------------- registry of machines

BUILDERS: dict = {}


def builds(*keys, **options):
    """Register a function that fills in a Model for one or more keys from model-specs.json."""
    def wrap(fn):
        for key in keys:
            BUILDERS[key] = (fn, options)
        return fn
    return wrap
