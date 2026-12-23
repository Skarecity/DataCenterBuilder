"""Machines that are a cabinet of their own: mainframes, high-end arrays, virtual tape, engineered systems.

Each cabinet has a frame, doors and side panels as separate parts, and its drawers slide out of the front one by one.
Cables leave through a brushed opening at the foot of the rear, so that is where the ports are.
"""
from __future__ import annotations

import math

from geometry import Geo, Model
from kit import (RACK_W, U, board, builds, cage, dimm_bank, fan, inlet, lay_out, mesh_bezel, port_block, processor, psu, sheet, spread, style)

RAIL_Z = -0.075          # front plane of the drawers behind the front of the cabinet
FLOOR_Y = 0.090          # bottom of the first rack unit


def unit_y(u: int) -> float:
    return FLOOR_Y + (u - 1) * U


# ---------------------------------------------------------------- the cabinet itself

def frame(w, h, d, mat='steel_black', skin='steel_charcoal', post=0.030) -> Geo:
    """Posts, base, roof and the four rails that carry the equipment."""
    g = Geo()
    foot, inset = 0.045, 0.042
    for sx in (-1, 1):
        for z in (-inset, -(d - inset - post)):
            g.box(mat, (sx * (w / 2 - 0.003 - post / 2), foot, z), (post, h - foot - 0.010, post), skip='top under')
        for z in (-(d * 0.16), -(d * 0.80)):
            g.cylinder('rubber', (sx * (w / 2 - 0.080) + 0.014, 0.0302, z), 0.0300, 0.028, 'x', 14)
            g.box('steel_bright', (sx * (w / 2 - 0.080), 0.0300, z + 0.016), (0.040, 0.0150, 0.032), skip='top')
        for z in (-0.052, -(d - 0.052)):  # levelling feet
            g.cylinder('steel_bright', (sx * (w / 2 - 0.032), 0.0455, z), 0.0080, 0.040, 'y', 8, caps='far')
            g.cylinder('rubber', (sx * (w / 2 - 0.032), 0.0080, z), 0.0200, 0.0080, 'y', 12)
    g.box(mat, (0, foot, -inset), (w - 0.006, 0.030, 0.030), bevel=0.002)
    g.box(mat, (0, foot, -(d - inset - 0.030)), (w - 0.006, 0.030, 0.030), bevel=0.002)
    for sx in (-1, 1):
        g.box(mat, (sx * (w / 2 - 0.018), foot, -inset - 0.030), (0.030, 0.030, d - 2 * inset - 0.060), skip='front back')
    g.box(skin, (0, h - 0.0140, -0.036), (w - 0.004, 0.0140, d - 0.072), bevel=0.0030)
    for x in (-0.16, 0.16):  # brushed cable openings in the roof
        if w > 0.5:
            g.panel('rubber', (x * w / 0.6, h + 0.0004 - 0.0002, -(d - 0.30)), (0.16, 0.09), 'top')
            g.panel('void', (x * w / 0.6, h + 0.0003, -(d - 0.343)), (0.15, 0.004), 'top')
    return g


def rails(units, front=-0.0955, rear=-0.7945, y0=FLOOR_Y, holes=True) -> Geo:
    """Four 19 inch rails with square holes, three to a rack unit, and a tick at every unit (longer every fifth)."""
    g, h = Geo(), units * U
    for sx in (-1, 1):
        for z, face in ((front, 'front'), (rear, 'back')):
            s = 1 if face == 'front' else -1
            g.box('steel_galv', (sx * 0.2400, y0 - 0.004, z if s > 0 else z + 0.002), (0.0290, h + 0.008, 0.002))
            g.box('steel_galv', (sx * 0.2535, y0 - 0.004, z - 0.002 if s > 0 else z + 0.042), (0.0020, h + 0.008, 0.040), skip='front back')
            if holes:
                for k in range(units):
                    for f in (0.00635, 0.02222, 0.0381):
                        g.panel('void', (sx * 0.2325, y0 + k * U + f - 0.0045, z + s * 0.0002), (0.0090, 0.0090), face)
                    long = (k + 1) % 5 == 0
                    g.panel('plastic_black', (sx * (0.2470 if long else 0.2485), y0 + k * U + U / 2 - 0.0007, z + s * 0.0002), (0.0090 if long else 0.0060, 0.0014 if not long else 0.0030), face)
    return g


def perforated_door(w, h, st_touch, *, fold=0.0, mat='steel_black', t=0.032, hinge='left', y=0.0) -> Geo:
    """A see-through steel door. With `fold` its two halves meet at a raised crease off centre."""
    g = Geo()
    edge, x0 = 0.024, (0.12 * w if fold else 0.0)
    face = -fold if fold else -0.0030  # the steel; the handle, or the crease, reaches z = 0
    for sx in (-1, 1):
        g.box(mat, (sx * (w / 2 - edge / 2), y, face), (edge, h, t + face), bevel=0.0030)
    for yy in (y, y + h - edge):
        g.box(mat, (0, yy, face - 0.0005), (w - 2 * edge, edge, t + face - 0.001), skip='left right')
    lo, hi = y + edge, y + h - edge
    if fold:
        left, right = -w / 2 + edge, w / 2 - edge
        for a, b in ((left, x0), (x0, right)):
            za, zb = (-fold - 0.004, -0.0005) if b == x0 else (-0.0005, -fold - 0.004)
            n = (-(zb - za), 0, b - a)
            ln = math.hypot(n[0], n[2])
            nn = [(n[0] / ln, 0, n[2] / ln)] * 4
            length = math.hypot(b - a, zb - za)
            g.face('perf_door', [(a, lo, za), (b, lo, zb), (b, hi, zb), (a, hi, za)], nn, [(0, 0), (length, 0), (length, hi - lo), (0, hi - lo)])
            for yy, s in ((lo, -1), (hi, 1)):
                g.face(mat, [(a, yy, za), (b, yy, zb), (b, yy, -fold - 0.006), (a, yy, -fold - 0.006)], [(0, s, 0)] * 4)
        g.box(st_touch, (x0, lo, 0), (0.0050, hi - lo, 0.004), skip='back')  # the crease, picked out in colour
    else:
        g.panel('perf_door', (0, lo, -0.006), (w - 2 * edge, hi - lo))
        g.box(mat, (0, y + h * 0.5 - 0.02, -0.0085), (w - 2 * edge, 0.040, 0.004), skip='left right')
    hx = (w / 2 - 0.012) * (1 if hinge == 'left' else -1)
    z = face + 0.0030
    g.box('plastic_black', (hx, y + h * 0.47, z), (0.0170, 0.150, 0.0045), bevel=0.0012, skip='back')
    g.panel(st_touch, (hx, y + h * 0.47 + 0.116, z + 0.0002), (0.0090, 0.020))
    return g


def solid_door(w, h, st_touch, *, mat='steel_charcoal', t=0.032, hinge='left', y=0.0, lines=()) -> Geo:
    g = Geo().box(mat, (0, y, -0.001), (w, h, t - 0.001), bevel=0.0040)
    for f in lines:
        g.panel('void', (0, y + h * f, -0.0008), (w - 0.012, 0.0030))
    hx = (w / 2 - 0.030) * (1 if hinge == 'left' else -1)
    g.box('plastic_black', (hx, y + h * 0.47, 0.0), (0.0200, 0.150, 0.0030), bevel=0.0010, skip='back').panel(st_touch, (hx, y + h * 0.47 + 0.116, 0.0002), (0.0100, 0.020))
    return g


def side_panel(w, h, d, mat, s) -> Geo:
    """Two steel panels, one above the other, with quarter-turn latches."""
    g, t = Geo(), 0.0014
    x = s * (w / 2 - t / 2)
    for y, hh in ((0.060, h * 0.47), (0.063 + h * 0.47, h * 0.53 - 0.0775)):
        g.box(mat, (x, y, -0.040), (t, hh, d - 0.080), skip='left' if s > 0 else 'right')
        g.panel(mat, (x - s * t / 2, y, -d / 2), (d - 0.080, hh), 'left' if s > 0 else 'right')
        for z in (-0.12, -(d - 0.12)):
            g.disc('plastic_black', (s * (w / 2) + s * 0.0002, y + hh - 0.040, z), 0.0110, 'right' if s > 0 else 'left', 10)
    g.box('steel_black', (x - s * t, 0.040 + h * 0.47, -0.040), (t, 0.043, d - 0.080), skip='right' if s > 0 else 'left')  # the lip the upper panel hangs on
    return g


def tailgate(m: Model, cx, w, d, ports, y=0.0480, h=0.034) -> Geo:
    """The strip at the foot of the rear where cables leave. Ports are recorded on its outer face, left to right as seen from behind."""
    g = Geo().box('steel_black', (cx, y, -(d - 0.012)), (w - 0.080, h, 0.012), bevel=0.0015).panel('rubber', (cx, y + 0.006, -(d + 0.0002 - 0.0002) - 0.0002), (w - 0.110, h - 0.012), 'back')
    n = len(ports)
    for k, (pid, kind) in enumerate(ports):
        x = cx + (w / 2 - 0.075) - k * (w - 0.150) / max(1, n - 1)
        m.port(pid, kind, (x, y + h / 2, -d))
    return g


def cabinet(m: Model, st, w, *, cx=0.0, name='', id='', door='fold', units=42, ports=(), mat='steel_black', skin='steel_charcoal', sides=(True, True), holes=False, rear_door='split', aside=None):
    """Frame, doors, sides and tailgate of one cabinet of a machine. Drawers are added by the caller."""
    h, d = m.h, m.d
    tag, of = (id + '-') if id else '', f' of {name}' if name else ''
    body = frame(w, h, d, mat, skin).add(rails(units, holes=holes))
    m.part(tag + 'frame', 'chassis', ('Frame and rails' + of), body.add(tailgate_shift(m, cx, w, d, ports)), (cx, 0, 0))
    dh, dy = h - 0.062, 0.050
    front = perforated_door(w - 0.004, dh, st['touch'], fold=0.018, y=dy) if door == 'fold' else perforated_door(w - 0.004, dh, st['touch'], y=dy) if door == 'flat' else solid_door(w - 0.004, dh, st['touch'], y=dy, lines=(0.18, 0.82))
    m.part(tag + 'door-front', 'chassis', 'Front door' + of, front, (cx, 0, 0), aside or (-w * 1.35, 0, 0.60))
    half = (w - 0.006) / 2
    if rear_door == 'split':
        leaf = perforated_door(half, h - 0.100, st['touch'], y=0.088)
        for k, s in enumerate((1, -1), 1):
            m.part(f'{tag}door-rear-{k}', 'chassis', f'Rear door{of}, {"left" if s > 0 else "right"} leaf seen from behind', leaf, (cx + s * (half / 2 + 0.0010), 0, -d), (s * 0.16, 0, -0.55), 180)
    elif rear_door:
        m.part(tag + 'door-rear', 'chassis', 'Rear door' + of, perforated_door(w - 0.004, h - 0.100, st['touch'], y=0.088), (cx, 0, -d), (0, 0, -0.55), 180)
    for s, on in zip((-1, 1), sides):
        if on:
            m.part(f'{tag}side-{"left" if s < 0 else "right"}', 'chassis', f'{"Left" if s < 0 else "Right"} side panel{of}', side_panel(w, h, d, skin, s), (cx, 0, 0), (s * 0.45, 0, 0))


def tailgate_shift(m, cx, w, d, ports) -> Geo:
    before = len(m.ports)
    g = tailgate(m, 0, w, d, ports)
    for p in m.ports[before:]:
        p['pos'] = (p['pos'][0] + cx, *p['pos'][1:])
    return g


# ---------------------------------------------------------------- simple drawers: a box with a front and a rear worth looking at

def body(st, h, depth, mat=None, z0=-0.0200) -> Geo:
    g = Geo().box(mat or st['body'], (0, 0.0006, z0), (0.4400, h - 0.0014, depth + z0), skip='')
    for s in (-1, 1):
        g.box(st['cap'], (s * 0.2307, 0.0008, -0.0010), (0.0205, h - 0.0018, 0.0170), bevel=0.0012, skip='back')
    return g


def face_drives(g, st, h, cols=24, rows=1, wide=False, y0=0.0, x=0.0, w=0.414):
    """Drive fronts drawn with a few flat pieces each: enough at the distance a cabinet is seen from."""
    pitch, rh = w / cols, (h - 0.008) / rows
    g.panel('void', (x, y0 + 0.003, -0.0110), (w + 0.006, h - 0.006))
    for y in (y0 + 0.0010, y0 + h - 0.0040):
        g.box(st['bezel'], (x, y, -0.0030), (w + 0.010, 0.0030, 0.0160), skip='back')
    for r in range(rows):
        for c in range(cols):
            cx, y = x + (c - (cols - 1) / 2) * pitch, y0 + 0.0042 + r * rh
            flat = pitch > rh
            g.box(st['carrier'], (cx, y + 0.0004, -0.0040), (pitch - 0.0014, rh - 0.0014, 0.0060), skip='back under')
            if flat:
                g.panel(st['mesh'], (cx - pitch * 0.08, y + rh * 0.18, -0.0037), (pitch * 0.68, rh * 0.60)).panel(st['hot'], (cx + pitch * 0.40, y + rh * 0.14, -0.0037), (pitch * 0.10, rh * 0.68))
            else:
                g.panel(st['mesh'], (cx, y + rh * 0.30, -0.0037), (pitch * 0.74, rh * 0.62)).panel(st['hot'], (cx, y + rh * 0.10, -0.0037), (pitch * 0.74, rh * 0.14))
            g.panel('led_green', (cx - pitch * 0.2, y + rh * 0.035, -0.0036), (0.0024, 0.0020))
    return g


def face_mesh(g, st, h, y0=0.0):
    return g.add(mesh_bezel(st, 0.4360, h - 0.0016, 0.0180), (0, y0 + 0.0008, 0))


def face_fans(g, st, h, n, y0=0.0, size=None, x=0.0, pitch=None):
    size = size or min(h - 0.006, 0.42 / n)
    unit = fan(size, size, 0.014, st, seg=16, tab=False, rear=False)
    for p in spread(n, pitch or 0.42 / n, y0 + (h - size) / 2, -0.0040, x):
        g.add(unit, p)
    return g


def face_power_server(g, st, h):
    """A 4U Power-style front: drives above, operator strip, dark grille below."""
    face_drives(g, st, h * 0.50, y0=h * 0.49)
    g.box(st['bezel'], (0, h * 0.43, -0.0030), (0.424, h * 0.06, 0.0150), skip='back').panel('lcd', (-0.150, h * 0.442, -0.0027), (0.044, 0.0070))
    g.panel(st['mesh'], (0, 0.004, -0.0100), (0.424, h * 0.42))
    for k in range(5):
        g.box(st['bezel'], ((k - 2) * 0.1050, 0.003, -0.0040), (0.0040, h * 0.42, 0.0120), skip='back')
    return g


def back_slots(g, st, h, n=10, psus=2, x0=-0.205, w=0.300):
    """Adapter slots with their connectors, and supplies beside them. Drawn facing the viewer, then turned to the rear."""
    pitch = w / n
    g.panel('perf_steel', (0, 0.002, 0.0002), (0.434, h - 0.004))
    for k in range(n):
        x = x0 + (k + 0.5) * pitch
        g.box('steel_bright', (x, h * 0.10, 0.0012), (0.0180, h * 0.80, 0.0012), skip='back')
        for j in range(2 + (k % 3 != 1) * 2):
            y = h * (0.18 + 0.15 * j)
            g.box('nickel', (x, y, 0.0040), (0.0130, 0.0092, 0.0028), skip='back').panel('void', (x, y + 0.0014, 0.0042), (0.0100, 0.0064))
    pw = 0.434 / 2 - (x0 + w) - 0.004
    for k in range(psus):
        ph = (h - 0.006) / psus
        x, y = x0 + w + 0.004 + pw / 2, 0.003 + k * ph
        g.box('steel_galv', (x, y + 0.001, 0.0030), (pw - 0.002, ph - 0.002, 0.0030), skip='back')
        g.add(inlet('c14' if ph < 0.06 else 'c20'), (x - pw * 0.10, y + (ph - 0.028) / 2, 0.0060))
        g.box(st['hot'], (x + pw * 0.38, y + ph * 0.25, 0.0090), (0.0070, ph * 0.5, 0.0060), skip='back')
    return g


def back_canisters(g, st, h, rows=2):
    """Two controllers or service modules, one above the other or side by side, with ports, levers and a supply each side."""
    for k in range(rows):
        y, ch = 0.002 + k * (h - 0.004) / rows, (h - 0.004) / rows - 0.001
        g.box('steel_galv', (0, y, 0.0012), (0.310, ch, 0.0012), skip='back').panel('perf_steel', (-0.085, y + ch * 0.45, 0.0014), (0.110, ch * 0.42))
        for j in range(6):
            x = -0.010 + j * 0.0180
            g.box('nickel', (x, y + ch * 0.18, 0.0040), (0.0142, 0.0098, 0.0028), skip='back').panel('void', (x, y + ch * 0.18 + 0.0015, 0.0042), (0.0110, 0.0068))
        for s in (-1, 1):
            g.box(st['touch'], (s * 0.1480, y + ch * 0.15, 0.0090), (0.0060, ch * 0.7, 0.0080), skip='back')
    for s in (-1, 1):
        g.box('steel_galv', (s * 0.1880, 0.003, 0.0030), (0.0600, h - 0.006, 0.0030), skip='back').add(inlet('c14'), (s * 0.1880, h * 0.52, 0.0060))
        g.box(st['hot'], (s * 0.1880, 0.006, 0.0090), (0.036, 0.0060, 0.0060), skip='back')
    return g


def back_ports(g, st, h, cols=24, optic='touch_blue'):
    g.panel(st['face'] if 'face' in st else 'steel_bright', (0, 0.0010, 0.0003), (0.436, h - 0.003))
    g.box('nickel', (-0.030, 0.0100, 0.0030), (cols * 0.0149 + 0.004, 0.0240, 0.0028), skip='back')
    for r in range(2):
        for c in range(cols):
            x = -0.030 + (c - (cols - 1) / 2) * 0.0149
            g.panel('void', (x, 0.0118 + r * 0.0112, 0.0032), (0.0118, 0.0080)).panel(optic, (x, 0.0128 + r * 0.0112, 0.0034), (0.0088, 0.0034))
    return g


def drawer(st, u, depth, front=None, back=None, mat=None) -> Geo:
    """One drawer, u units tall. `front(g, st, h)` draws its face at z = 0; `back(g, st, h)` its rear."""
    h = u * U
    g = body(st, h, depth, mat)
    if front:
        front(g, st, h)
    if back:
        g.add(back(Geo(), st, h), (0, 0, -depth), turn=180)
    g.ports.clear()  # a cabinet's cables leave at its foot, see tailgate()
    return g


def stack(m: Model, items, *, cx=0.0, tag=''):
    """Drawers: (unit, id, component, label, geometry). Each slides out of the front, lower ones further, like a staircase."""
    step = min(0.11, 1.10 / len(items))
    for k, (u, id, component, label, g) in enumerate(sorted(items, key=lambda i: -i[0])):
        m.part(tag + id, component, label, g, (cx, unit_y(u), RAIL_Z), (0, 0, round(0.42 + step * k, 3)))


def power_strips(m: Model, st, *, cx=0.0, tag='', x=0.255, z=0.0, of='', tall=1.55, count=2, lite=False):
    """Upright power distribution on both sides of the rear, fed from different circuits."""
    g = Geo().box('plastic_black', (0, 0, 0), (0.0460, tall, 0.0480), bevel=0.0020)
    g.panel('lcd', (0, tall * 0.5, 0.0003), (0.024, 0.030))
    for k in range(int((tall - 0.25) / 0.062)):
        y = 0.08 + 0.062 * k
        if abs(y - tall * 0.5) > 0.06:
            g.box('plastic_dark', (0, y, 0.0012), (0.0340, 0.0440, 0.0012), skip='back left right top under' if lite else 'back').panel('void', (0, y + 0.009, 0.0014), (0.0240, 0.026))
    for k, s in enumerate((1, -1)[:count]):
        m.part(f'{tag}power-{k + 1}', 'psu', f'Power distribution unit {k + 1} of {count}{of}, fed from circuit {"AB"[k]}', g, (cx + s * x, 0.16, -(m.d - 0.100) + z), (0, 0, -0.30), 180)


def plain_fan(size, st, h=None) -> Geo:
    """A fan in about forty faces, for machines that show dozens of them."""
    h = h or size
    r, cy, g = min(size, h) * 0.45, h / 2, Geo()
    g.panel('plastic_dark', (0, 0, 0), (size, h)).disc('void', (0, cy, 0.0003), r, seg=14).ring('steel_bright', (0, cy, 0.0008), r * 0.62, r * 0.68, 14)
    g.disc('plastic_grey', (0, cy, 0.0007), r * 0.30, seg=8)
    for w, t in ((r * 1.9, 0.0020), (0.0020, r * 1.9)):
        g.panel('steel_bright', (0, cy - t / 2, 0.0009), (w, t))
    return g.panel(st['hot'], (0, h * 0.945, 0.0006), (size * 0.3, h * 0.045))


# ---------------------------------------------------------------- mainframe

Z = style('ibm') | dict(body='steel_graphite')


def z_radiator(st, full=True) -> Geo:
    """Pumps and a radiator that cool the processor modules with water in a closed loop: no building water needed."""
    h, g = 8 * U, body(st, 8 * U, 0.90, 'steel_graphite')
    g.panel('steel_black', (0, 0.003, -0.0190), (0.436, h - 0.006))
    unit = fan(0.138, 0.165, 0.016, st, seg=20, tab=False, rear=False) if full else plain_fan(0.138, st, 0.165)
    for r in range(2):
        for c in range(3):
            g.add(unit, ((c - 1) * 0.1410, 0.009 + r * 0.169, -0.0020))
    b = Geo().panel('coil', (0, 0.12, 0.0004), (0.420, h - 0.130))
    for k in range(2):  # pumps, each able to carry the whole load
        x = -0.110 + 0.220 * k
        b.cylinder('steel_bright', (x, 0.060, 0.060), 0.038, 0.060, 'z', 14).box('plastic_black', (x, 0.018, 0.030), (0.060, 0.020, 0.030), skip='back')
        b.tube('cable_blue', [(x - 0.022, 0.060, 0.030), (x - 0.060, 0.060, 0.070), (x - 0.060, h - 0.030, 0.070)], 0.0100, 6, 2)
        b.tube('pipe_red', [(x + 0.022, 0.060, 0.030), (x + 0.060, 0.060, 0.070), (x + 0.060, h - 0.030, 0.070)], 0.0100, 6, 2)
    return g.add(b, (0, 0, -0.90), turn=180)


def z_processor_front(g, st, h, lite=False):
    """Five fans across the front of a processor drawer, with two control cards beneath."""
    g.panel('steel_black', (0, 0.003, -0.0190), (0.436, h - 0.006))
    unit = plain_fan(0.0800, st, 0.130) if lite else fan(0.0800, 0.130, 0.016, st, seg=16, tab=True, rear=False)
    for p in spread(5, 0.0830, 0.0850, -0.0030):
        g.add(unit, p)
    for s in (-1, 1):
        g.box('steel_bright', (s * 0.105, 0.0120, -0.0100), (0.190, 0.0300, 0.006), skip='back').panel('perf_steel', (s * 0.105, 0.0160, -0.0098), (0.120, 0.020)).box(st['touch'], (s * 0.185, 0.018, -0.0040), (0.012, 0.018, 0.0060), skip='back')
        g.panel('led_green', (s * 0.030, 0.0250, -0.0098), (0.0040, 0.0030))
    g.panel(st['mesh'], (0, 0.0500, -0.0100), (0.420, 0.0300))
    return g


def z_processor_back(g, st, h, lite=False):
    """Twelve fan-out slots above four supplies."""
    g.panel('perf_steel', (0, 0.002, 0.0002), (0.434, h - 0.004))
    for k in range(12):
        x = -0.1925 + 0.0350 * k
        g.box('steel_bright', (x, h * 0.42, 0.0014), (0.0300, h * 0.54, 0.0014), skip='back').box(st['touch'], (x, h * 0.88, 0.0070), (0.0200, 0.0080, 0.0060), skip='back left right top under' if lite else 'back')
        for j in range(2):
            g.box('nickel', (x, h * (0.50 + 0.16 * j), 0.0042), (0.0190, 0.0110, 0.0028), skip='back left right top under' if lite else 'back').panel('void', (x, h * (0.50 + 0.16 * j) + 0.0020, 0.0044), (0.0150, 0.0070))
    for k in range(4):
        x = -0.1620 + 0.1080 * k
        g.box('steel_galv', (x, 0.004, 0.0030), (0.1050, h * 0.36, 0.0030), skip='back').add(inlet('c20'), (x + 0.018, 0.028, 0.0060)).panel('perf_steel', (x - 0.028, 0.012, 0.0032), (0.036, 0.055))
        g.box(st['hot'], (x + 0.046, 0.022, 0.0090), (0.0060, 0.040, 0.0060), skip='back')
    return g


def z_io_front(g, st, h, lite=False):
    g.panel('steel_black', (0, 0.003, -0.0190), (0.436, h - 0.006))
    unit = plain_fan(0.130, st) if lite else fan(0.130, 0.130, 0.016, st, seg=18, tab=True, rear=False)
    for r in range(2):
        for p in spread(3, 0.1400, 0.020 + 0.150 * r, -0.0030):
            g.add(unit, p)
    g.panel(st['mesh'], (0, h - 0.034, -0.0100), (0.420, 0.0280))
    return g


def z_io_back(g, st, h, lite=False):
    """Sixteen adapters lying flat in two columns, cables to the sides, two supplies on top."""
    g.panel('perf_steel', (0, 0.002, 0.0002), (0.434, h - 0.004))
    kinds = ['touch_blue', 'touch_blue', 'cable_aqua', 'touch_blue', 'cable_aqua', 'touch_blue', 'void', 'touch_blue']
    for s in (-1, 1):
        for r in range(8):
            y = 0.0100 + 0.0350 * r
            g.box('steel_bright', (s * 0.1070, y, 0.0014), (0.2060, 0.0310, 0.0014), skip='back left right' if lite else 'back').panel('perf_steel', (s * 0.1500, y + 0.006, 0.0016), (0.090, 0.018))
            g.box(st['touch'], (s * 0.0120, y + 0.007, 0.0070), (0.0070, 0.017, 0.0060), skip='back left right top under' if lite else 'back')
            for j in range(2):
                x = s * (0.0450 + 0.0320 * j)
                g.box('nickel', (x, y + 0.0090, 0.0042), (0.0200, 0.0120, 0.0028), skip='back left right top under' if lite else 'back').panel(kinds[(r + j * 3 + (s > 0)) % 8], (x, y + 0.0115, 0.0044), (0.0150, 0.0070))
        g.box('steel_galv', (s * 0.1070, h - 0.0640, 0.0030), (0.2060, 0.0580, 0.0030), skip='back').add(inlet('c20'), (s * 0.1400, h - 0.0500, 0.0060)).panel('perf_steel', (s * 0.0650, h - 0.0570, 0.0032), (0.080, 0.044))
        g.box(st['hot'], (s * 0.1850, h - 0.0550, 0.0090), (0.0070, 0.040, 0.0060), skip='back')
    return g


OPEN = 1.75  # how far the first processor drawer comes out: clear of everything above it


def open_processor_drawer(m, st, u, cx, tag, label, lite=False):
    """The first processor drawer in full: four water-cooled dual-chip modules between banks of memory."""
    h, depth, y = 5 * U, 0.820, unit_y(u)
    out, z0 = (0, 0, OPEN), RAIL_Z
    shell = Geo().box('steel_galv', (0, 0.0006, -0.020), (0.4400, 0.0014, depth - 0.020))
    for s in (-1, 1):
        shell.box('steel_galv', (s * 0.2193, 0.0020, -0.020), (0.0014, h - 0.0050, depth - 0.020), skip='under')
        shell.box(st['cap'], (s * 0.2307, 0.0008, -0.0010), (0.0205, h - 0.0018, 0.0170), bevel=0.0012, skip='back')
    back = z_processor_back(Geo().box('steel_galv', (0, 0.0020, 0), (0.4360, h - 0.0050, 0.0010)), st, h, lite)
    shell.add(back, (0, 0, -depth), turn=180)
    shell.ports.clear()
    m.part(tag, 'chassis', label + ': drawer, with fan-out slots and supplies at the rear', shell, (cx, y, z0), out)
    m.part(tag + '-front', 'fan', label + ': five fans and two control cards', z_processor_front(Geo(), st, h, lite), (cx, y, z0), (0, 0, OPEN + 0.25))
    m.part(tag + '-cover', 'chassis', label + ': top cover', Geo().box('steel_galv', (0, h - 0.0024, -0.020), (0.4390, 0.0014, depth - 0.024)), (cx, y, z0), (0, 0.42, OPEN), inside=True)
    m.part(tag + '-board', 'backplane', label + ': system board', board(0.430, 0.560, seed=44, parts=18, keep_clear=[(0, 0, 0.43, 0.43)]), (cx, y + 0.060, z0 - 0.130), out, inside=True)
    bank = dimm_bank(12, 0.0085, st, h=0.0900, length=0.135, kind='ddimm', lite=1)
    lay_out(m, tag + '-memory', 'memory', label + ': memory bank', '', bank, [(cx + x, y + 0.0625, z0 - z) for z in (0.140, 0.430) for x in (-0.1080, 0.1080)], explode=(0, 0.26, OPEN), inside=True, tail=', 12 modules')
    cold = Geo().box('steel_bright', (0, 0, 0), (0.098, 0.006, 0.120), bevel=0.001, skip='under').box('nickel', (0, 0.006, -0.008), (0.080, 0.010, 0.104), skip='under').box('copper', (0, 0.016, -0.004), (0.090, 0.020, 0.112), bevel=0.003, skip='under')
    for s in (-1, 1):
        cold.cylinder('steel_bright', (s * 0.024, 0.056, -0.030), 0.0070, 0.020, 'y', 10, caps='near')
    lay_out(m, tag + '-processor', 'processor', label + ': processor module', '', cold, [(cx + x, y + 0.0625, z0 - 0.288) for x in (-0.1590, -0.0530, 0.0530, 0.1590)], explode=(0, 0.18, OPEN), inside=True, tail=', two chips under a water-cooled plate')
    pipes = Geo()
    for s, mat in ((-1, 'cable_blue'), (1, 'pipe_red')):
        pipes.tube(mat, [(-0.200, 0.140, -0.330 - s * 0.018), (0.200, 0.140, -0.330 - s * 0.018)], 0.0090, 8)
        for x in (-0.1590, -0.0530, 0.0530, 0.1590):
            pipes.tube(mat, [(x + s * 0.024, 0.140, -0.330 - s * 0.018), (x + s * 0.024, 0.126, -0.330 - s * 0.018), (x + s * 0.024, 0.118, -0.318)], 0.0055, 6, 1)
        pipes.tube(mat, [(0.200, 0.140, -0.330 - s * 0.018), (0.206, 0.140, -0.400), (0.206, 0.140, -0.800)], 0.0080, 6, 2)
    m.part(tag + '-water', 'cooling', label + ': cooling water manifold', pipes, (cx, y, z0), (0, 0.32, OPEN), inside=True)


def mainframe_frame(m, st, letter, cx, layout, *, sides, ports, wants_open=False, alone=False, lite=False, aside=None):
    of = '' if alone else f'frame {letter}'
    tag = '' if alone else letter.lower() + '-'
    cabinet(m, st, 0.600, cx=cx, name=of, id=tag[:-1], ports=ports, sides=sides, rear_door='single', aside=aside)
    face = lambda draw: (lambda g, s, h: draw(g, s, h, lite))
    prefix = '' if alone else f'Frame {letter}: '
    items = []
    for u, what, n in layout:
        id = f'{what}-{n}' if n else what
        if what == 'cpc' and n == 1 and wants_open:
            open_processor_drawer(m, st, u, cx, tag + id, f'{prefix}processor drawer 1' if prefix else 'Processor drawer 1', lite)
        elif what == 'cpc':
            items.append((u, id, 'processor', f'{prefix}processor drawer {n}', SHARED(m, 'cpc', lambda: drawer(st, 5, 0.82, face(z_processor_front), face(z_processor_back)))))
        elif what == 'io':
            items.append((u, id, 'adapter', f'{prefix}I/O drawer {n}, 16 adapters', SHARED(m, 'io', lambda: drawer(st, 8, 0.76, face(z_io_front), face(z_io_back)))))
        elif what == 'water':
            items.append((u, id, 'cooling', f'{prefix}radiator and pumps that cool the processors', SHARED(m, 'water', lambda: z_radiator(st, full=not lite))))
        elif what == 'switch':
            items.append((u, id, 'management', f'{prefix}internal Ethernet switch {n} of 2', SHARED(m, 'switch', lambda: drawer(st, 1, 0.45, lambda g, s, h: g.panel('perf_slate', (0, 0.006, -0.0195), (0.36, 0.030)), lambda g, s, h: back_ports(g, s, h, 24, 'void')))))
        elif what == 'se':
            items.append((u, id, 'management', f'{prefix}support element {n} of 2, the built-in console server', SHARED(m, 'se', lambda: drawer(st, 1, 0.70, lambda g, s, h: face_drives(g, s, h, 4, 1), lambda g, s, h: back_slots(g, s, h, 3, 1)))))
    stack(m, items, cx=cx, tag=tag)
    power_strips(m, st, cx=cx, tag=tag, of=f' of {of}' if of else '', z=0.012, lite=lite)


def SHARED(m: Model, name: str, make):
    """Build a drawer once and reuse its mesh for every copy in the same machine."""
    cache = m.__dict__.setdefault('_shared', {})
    if name not in cache:
        cache[name] = make()
    return cache[name]


def z_ports(letter, n, more=()):
    return [(f'{letter}-power1', 'power'), *[(f'{letter}-ficon{k}', 'ficon') for k in range(n)], *more, (f'{letter}-power2', 'power')]


A_FRAME = [(1, 'water', 0), (9, 'cpc', 1), (14, 'cpc', 2), (19, 'cpc', 3), (24, 'io', 1), (38, 'switch', 1), (39, 'switch', 2), (40, 'se', 1), (41, 'se', 2)]


@builds('z-frame-1')
def z_one(m: Model):
    layout = [(1, 'water', 0), (9, 'cpc', 1), (15, 'io', 1), (24, 'io', 2), (38, 'switch', 1), (39, 'switch', 2), (40, 'se', 1), (41, 'se', 2)]
    mainframe_frame(m, Z, 'A', 0, layout, sides=(True, True), ports=z_ports('a', 8, [('a-eth0', 'eth'), ('a-eth1', 'eth'), ('a-mgmt0', 'mgmt')]), wants_open=True, alone=True)


@builds('z-frame-2')
def z_two(m: Model):
    a = [x for x in A_FRAME if x[1:] != ('cpc', 3)]
    b = [(1, 'io', 2), (10, 'io', 3), (19, 'io', 4), (28, 'io', 5)]
    mainframe_frame(m, Z, 'A', -0.300, a, sides=(True, False), ports=z_ports('a', 6, [('a-eth0', 'eth'), ('a-mgmt0', 'mgmt')]), wants_open=True, lite=True, aside=(-0.85, 0, 0.6))
    mainframe_frame(m, Z, 'B', 0.300, b, sides=(False, True), ports=z_ports('b', 8, [('b-eth0', 'eth')]), lite=True, aside=(0.85, 0, 0.6))


@builds('z-frame-4')
def z_four(m: Model):
    b = [(1, 'water', 0), (9, 'cpc', 4), (15, 'io', 6), (24, 'io', 7), (33, 'io', 8)]
    io = lambda first: [(u, 'io', first + k) for k, u in enumerate((1, 10, 19, 28))]
    build = lambda letter, *rest, **more: mainframe_frame(m, Z, letter, *rest, lite=True, **more)
    build('Z', -0.900, io(2), sides=(True, False), ports=z_ports('z', 8, [('z-eth0', 'eth')]), aside=(-0.85, 0, 0.6))
    build('A', -0.300, A_FRAME, sides=(False, False), ports=z_ports('a', 4, [('a-eth0', 'eth'), ('a-mgmt0', 'mgmt')]), wants_open=True, aside=(-2.05, 0, 0.6))
    build('B', 0.300, b, sides=(False, False), ports=z_ports('b', 6, [('b-eth0', 'eth')]), aside=(2.05, 0, 0.6))
    build('C', 0.900, io(9), sides=(False, True), ports=z_ports('c', 8, [('c-eth0', 'eth')]), aside=(0.85, 0, 0.6))


# ---------------------------------------------------------------- high-end arrays

def front_console(g, st, h):
    g.box('steel_graphite', (0, 0.002, -0.0060), (0.430, h - 0.004, 0.0120), bevel=0.001, skip='back').box('plastic_black', (0, h * 0.35, 0.0), (0.130, h * 0.25, 0.0070), bevel=0.0012, skip='back')
    return g


@builds('ds8-rack')
def ds8(m: Model):
    """Two Power servers run the array; I/O enclosures face the hosts; flash enclosures sit above."""
    st = style('ibm')
    ports = [('power1', 'power'), *[(f'fc{k}', 'ficon' if k in (2, 3, 6, 7) else 'fc') for k in range(8)], ('eth0', 'eth'), ('mgmt0', 'mgmt'), ('power2', 'power')]
    cabinet(m, st, 0.600, ports=ports, rear_door='split')
    server = drawer(st, 4, 0.76, face_power_server, lambda g, s, h: back_slots(g, s, h, 10, 4))
    flash = drawer(st, 2, 0.60, lambda g, s, h: face_drives(g, s, h, 24, wide=True), back_canisters)

    def io_front(g, s, h):
        for sx in (-1, 1):
            g.box('steel_galv', (sx * 0.107, 0.004, -0.0060), (0.208, h - 0.008, 0.0130), skip='back').panel('perf_steel', (sx * 0.107, 0.010, -0.0058), (0.196, h * 0.34))
            for k in range(2):
                g.add(fan(0.090, 0.090, 0.004, s, seg=14, tab=False, rear=False, lite=True), (sx * 0.107 + (k - 0.5) * 0.096, h * 0.46, -0.0050))
        return g

    def io_back(g, s, h):
        g.panel('perf_steel', (0, 0.002, 0.0002), (0.434, h - 0.004))
        for sx in (-1, 1):
            for k in range(6):
                x = sx * 0.107 + (k - 2.5) * 0.031
                g.box('steel_bright', (x, h * 0.12, 0.0014), (0.0190, h * 0.62, 0.0014), skip='back')
                for j in range(4):
                    y = h * (0.18 + 0.13 * j)
                    g.box('nickel', (x, y, 0.0042), (0.0132, 0.0098, 0.0028), skip='back').panel('touch_blue' if k < 4 else 'void', (x, y + 0.0020, 0.0044), (0.0098, 0.0058))
            g.box('steel_galv', (sx * 0.107, h * 0.78, 0.0030), (0.200, h * 0.19, 0.0030), skip='back').add(inlet('c20'), (sx * 0.107, h * 0.79, 0.0060))
        return g

    io = drawer(st, 5, 0.70, io_front, io_back)
    hmc = drawer(st, 1, 0.55, lambda g, s, h: face_drives(g, s, h, 4, 1), lambda g, s, h: back_slots(g, s, h, 3, 1))
    switch = drawer(style('net'), 1, 0.40, lambda g, s, h: g.panel('perf_slate', (0, 0.006, -0.0195), (0.38, 0.030)), lambda g, s, h: back_ports(g, s, h, 24, 'void'))
    items = [(1, 'switch-1', 'management', 'Internal Ethernet switch 1 of 2', switch), (2, 'switch-2', 'management', 'Internal Ethernet switch 2 of 2', switch),
             (3, 'server-1', 'controller', 'Controller 1 of 2, a Power server', server), (7, 'server-2', 'controller', 'Controller 2 of 2, a Power server', server),
             (11, 'console-1', 'management', 'Management console 1 of 2', hmc), (12, 'console-2', 'management', 'Management console 2 of 2', hmc),
             (13, 'io-1', 'adapter', 'I/O enclosures 1 and 2: host adapters and flash adapters', io),
             (18, 'flash-1', 'drive', 'Flash enclosure 1 of 6, 24 drives', flash), (20, 'flash-2', 'drive', 'Flash enclosure 2 of 6, 24 drives', flash),
             (22, 'flash-3', 'drive', 'Flash enclosure 3 of 6, 24 drives', flash), (24, 'flash-4', 'drive', 'Flash enclosure 4 of 6, 24 drives', flash),
             (26, 'keyboard', 'management', 'Service keyboard and display drawer', drawer(st, 1, 0.50, front_console)),
             (27, 'io-2', 'adapter', 'I/O enclosures 3 and 4: host adapters and flash adapters', io),
             (32, 'flash-5', 'drive', 'Flash enclosure 5 of 6, 24 drives', flash), (34, 'flash-6', 'drive', 'Flash enclosure 6 of 6, 24 drives', flash)]
    stack(m, items)
    m.part('blank', 'chassis', 'Filler panels: room for more flash', drawer(st, 7, 0.030, lambda g, s, h: [g.panel('void', (0, k * U, -0.0190), (0.436, 0.0012)) for k in range(1, 7)], mat='steel_black'), (0, unit_y(36), RAIL_Z), (0, 0, 0.30))
    power_strips(m, st)


@builds('array-rack')
def array_rack(m: Model):
    """Generic high-end array: two engines of paired controllers, drive enclosures above, batteries below."""
    st = style('generic')
    ports = [('power1', 'power'), *[(f'fc{k}', 'fc') for k in range(8)], ('eth0', 'eth'), ('mgmt0', 'mgmt'), ('power2', 'power')]
    cabinet(m, st, 0.600, ports=ports, door='solid', skin='steel_graphite', rear_door='split')

    def engine_front(g, s, h):
        face_mesh(g, s, h)
        return g

    def engine_back(g, s, h):
        g.panel('perf_steel', (0, 0.002, 0.0002), (0.434, h - 0.004))
        for r in range(2):
            y, ch = 0.003 + r * (h - 0.006) / 2, (h - 0.006) / 2 - 0.002
            g.box('steel_galv', (0, y, 0.0014), (0.430, ch, 0.0014), skip='back')
            for k in range(8):
                x = -0.150 + 0.0330 * k
                g.box('steel_bright', (x, y + 0.006, 0.0028), (0.0240, ch - 0.012, 0.0014), skip='back')
                for j in range(4):
                    g.box('nickel', (x, y + 0.012 + j * 0.0150, 0.0056), (0.0134, 0.0098, 0.0028), skip='back').panel('touch_blue' if k < 5 else 'void', (x, y + 0.014 + j * 0.0150, 0.0058), (0.0098, 0.0058))
            g.box('steel_bright', (0.155, y + 0.006, 0.0040), (0.080, ch - 0.012, 0.0026), skip='back').add(inlet('c20'), (0.155, y + 0.022, 0.0070)).box(s['hot'], (0.190, y + 0.014, 0.0100), (0.0070, ch - 0.028, 0.0060), skip='back')
            g.box(s['touch'], (-0.205, y + 0.012, 0.0100), (0.0080, ch - 0.024, 0.0090), skip='back')
        return g

    engine = drawer(st, 4, 0.80, engine_front, engine_back)
    drives = drawer(st, 3, 0.70, lambda g, s, h: face_drives(g, s, h, 24, 2, wide=True), back_canisters)
    cell = drawer(st, 2, 0.60, lambda g, s, h: [g.box('plastic_dark', (sx * 0.107, 0.006, -0.0040), (0.200, h - 0.012, 0.0150), bevel=0.002, skip='back').box(s['hot'], (sx * 0.107, h * 0.42, 0.0), (0.070, 0.012, 0.0050), bevel=0.001, skip='back').panel('led_green', (sx * 0.107 + 0.080, h * 0.66, -0.0038), (0.006, 0.003)) for sx in (-1, 1)])
    fabric = drawer(st, 1, 0.55, lambda g, s, h: face_fans(g, s, h, 8), lambda g, s, h: back_ports(g, s, h, 18, 'void'))
    service = drawer(st, 1, 0.50, front_console)
    items = [(1, 'battery-1', 'battery', 'Battery module 1 of 2, saves the cache when power fails', cell), (3, 'battery-2', 'battery', 'Battery module 2 of 2, saves the cache when power fails', cell),
             (5, 'engine-1', 'controller', 'Engine 1 of 2, a pair of controllers', engine), (9, 'engine-2', 'controller', 'Engine 2 of 2, a pair of controllers', engine),
             (13, 'fabric-1', 'expansion', 'Internal fabric switch 1 of 2', fabric), (14, 'fabric-2', 'expansion', 'Internal fabric switch 2 of 2', fabric), (15, 'service', 'management', 'Service console drawer', service)]
    items += [(16 + 3 * k, f'drives-{k + 1}', 'drive', f'Drive enclosure {k + 1} of 6, 48 drives', drives) for k in range(6)]
    stack(m, items)
    m.part('blank', 'chassis', 'Filler panels: room for more drives', drawer(st, 9, 0.030, lambda g, s, h: [g.panel('void', (0, k * U, -0.0190), (0.436, 0.0012)) for k in range(1, 9)], mat='steel_graphite'), (0, unit_y(34), RAIL_Z), (0, 0, 0.30))
    power_strips(m, st)


# ---------------------------------------------------------------- virtual tape, engineered system

@builds('virtual-tape-rack')
def virtual_tape(m: Model):
    """A Power server that answers the mainframe as if it were tape drives, writing to its own disk cache."""
    st = style('ibm')
    ports = [('power1', 'power'), *[(f'ficon{k}', 'ficon') for k in range(8)], *[(f'eth{k}', 'eth') for k in range(4)], ('mgmt0', 'mgmt'), ('power2', 'power')]
    cabinet(m, st, 0.620, ports=ports, door='flat', rear_door='split')
    server = drawer(st, 4, 0.76, face_power_server, lambda g, s, h: back_slots(g, s, h, 10, 4))
    controller = drawer(st, 2, 0.60, lambda g, s, h: face_drives(g, s, h, 24), back_canisters)
    cache = drawer(st, 2, 0.55, lambda g, s, h: face_drives(g, s, h, 24), back_canisters)

    def io_front(g, s, h):
        g.panel('perf_steel', (0, 0.004, -0.0190), (0.430, h - 0.008))
        for r in range(2):
            g.box('steel_galv', (-0.160, 0.008 + r * 0.082, -0.0060), (0.100, 0.076, 0.0130), skip='back').box('plastic_black', (-0.160, 0.038 + r * 0.082, 0.0), (0.060, 0.010, 0.0060), skip='back')
        face_fans(g, s, h, 4, size=0.076, x=0.055, pitch=0.079)
        return g

    io = drawer(st, 4, 0.72, io_front, lambda g, s, h: back_slots(g, s, h, 12, 2, -0.205, 0.340))
    switch = drawer(style('net'), 1, 0.45, lambda g, s, h: g.panel('perf_slate', (0, 0.006, -0.0195), (0.38, 0.030)), lambda g, s, h: back_ports(g, s, h, 24, 'void'))
    items = [(1, 'cache-controller', 'controller', 'Cache controller, with the first 24 drives', controller)]
    items += [(3 + 2 * k, f'cache-{k + 1}', 'drive', f'Cache drawer {k + 1} of 5, 24 drives', cache) for k in range(5)]
    items += [(14, 'server', 'processor', 'Virtualization server, a Power server', server), (18, 'io-1', 'adapter', 'I/O drawer 1 of 2: FICON to the mainframe, Ethernet to other sites', io),
              (22, 'io-2', 'adapter', 'I/O drawer 2 of 2: FICON to the mainframe, Ethernet to other sites', io), (27, 'switch-1', 'management', 'Network switch 1 of 2', switch), (28, 'switch-2', 'management', 'Network switch 2 of 2', switch),
              (29, 'console', 'management', 'Service console drawer', drawer(st, 1, 0.50, front_console))]
    stack(m, items)
    m.part('blank', 'chassis', 'Filler panels: room to grow', drawer(st, 12, 0.030, lambda g, s, h: [g.panel('void', (0, k * U, -0.0190), (0.436, 0.0012)) for k in range(1, 12)], mat='steel_black'), (0, unit_y(30), RAIL_Z), (0, 0, 0.30))
    power_strips(m, st, x=0.262)


@builds('converged-rack')
def converged(m: Model):
    """Database servers in the middle, storage servers above and below, a fast private network between them."""
    st = style('generic')
    ports = [('power1', 'power'), *[(f'eth{k}', 'eth') for k in range(8)], ('mgmt0', 'mgmt'), ('power2', 'power')]
    cabinet(m, st, 0.600, ports=ports, door='flat', skin='steel_slate', rear_door='split')
    database = drawer(st, 2, 0.75, lambda g, s, h: (g.panel(s['mesh'], (0.110, 0.006, -0.0120), (0.200, h - 0.012)), face_drives(g, s, h, 12, 1, x=-0.105, w=0.206)), lambda g, s, h: back_slots(g, s, h, 8, 2, -0.205, 0.330))
    storage = drawer(st, 2, 0.75, lambda g, s, h: face_drives(g, s, h, 4, 3), lambda g, s, h: back_slots(g, s, h, 6, 2, -0.205, 0.330))
    net = style('net')
    fabric = drawer(net, 1, 0.50, lambda g, s, h: face_fans(g, s, h, 6, pitch=0.060), lambda g, s, h: back_ports(g, s, h, 18, 'cable_aqua'))
    admin = drawer(net, 1, 0.35, lambda g, s, h: g.panel('perf_slate', (0, 0.006, -0.0195), (0.38, 0.030)), lambda g, s, h: back_ports(g, s, h, 24, 'void'))
    order = [1, 3, 5, 7, 9, 25, 27, 29, 31, 33]
    items = [(u, f'storage-{k}', 'drive', f'Storage server {k} of {len(order)}, 12 drives', storage) for k, u in enumerate(order, 1)]
    items += [(u, f'database-{k}', 'processor', f'Database server {k} of 4', database) for k, u in enumerate((12, 14, 16, 18), 1)]
    items += [(20, 'fabric-1', 'expansion', 'Internal network switch 1 of 2', fabric), (22, 'fabric-2', 'expansion', 'Internal network switch 2 of 2', fabric), (21, 'admin', 'management', 'Management switch', admin)]
    stack(m, items)
    m.part('blank', 'chassis', 'Filler panels: room to grow', drawer(st, 8, 0.030, lambda g, s, h: [g.panel('void', (0, k * U, -0.0190), (0.436, 0.0012)) for k in range(1, 8)], mat='steel_graphite'), (0, unit_y(35), RAIL_Z), (0, 0, 0.30))
    power_strips(m, st)
