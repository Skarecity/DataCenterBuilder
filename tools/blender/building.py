"""The room itself: racks, power, cooling, and plain boxes for devices nobody could identify."""
from __future__ import annotations

import math

from cabinets import FLOOR_Y, frame, perforated_door, rails, side_panel
from geometry import Geo, Model
from kit import (BODY_W, RACK_W, REAR_LIP, U, board, builds, cage, carrier, ears, end_caps, fan, inlet, lay_out, lid, mesh_bezel, op_panel,
                 port_block, psu, rear_wall, sheet, spread, style, tray)

ST = style('generic')


# ---------------------------------------------------------------- racks and what fits between machines

@builds('rack-42u')
def rack(m: Model):
    """Empty. Equipment fronts sit 75 mm behind the door; the first rack unit starts 90 mm above the floor."""
    m.extra = {'railY': FLOOR_Y, 'railZ': 0.075}
    w, h, d = m.w, m.h, m.d
    m.part('frame', 'chassis', 'Frame: posts, base and roof', frame(w, h, d, 'steel_black', 'steel_charcoal'))
    m.part('rails', 'chassis', 'Mounting rails, 42 units', rails(42), explode=(0, 0, 0))
    duct = Geo()  # finger channels between the front rail and the side, for cables that must reach the front
    for s in (-1, 1):
        duct.box('plastic_black', (s * 0.2800, FLOOR_Y, -0.150), (0.0030, 42 * U, 0.060), skip='')
        for k in range(42):
            duct.box('plastic_black', (s * 0.2690, FLOOR_Y + (k + 0.5) * U - 0.004, -0.150), (0.0220, 0.0080, 0.0030), skip='left right')
    m.part('channels', 'chassis', 'Cable channels, one finger to a rack unit', duct, explode=(0, 0.0, 0.30))
    door = perforated_door(w - 0.004, h - 0.062, ST['touch'], y=0.050)
    m.part('door-front', 'chassis', 'Front door, perforated so air can pass', door, explode=(-w * 1.25, 0, 0.45))
    half = (w - 0.006) / 2
    leaf = perforated_door(half, h - 0.062, ST['touch'], y=0.050)
    for k, s in enumerate((1, -1), 1):
        m.part(f'door-rear-{k}', 'chassis', f'Rear door, {"left" if s > 0 else "right"} leaf seen from behind', leaf, (s * (half / 2 + 0.0010), 0, -d), (s * 0.18, 0, -0.50), 180)
    for s in (-1, 1):
        m.part(f'side-{"left" if s < 0 else "right"}', 'chassis', f'{"Left" if s < 0 else "Right"} side panel', side_panel(w, h, d, 'steel_charcoal', s), explode=(s * 0.45, 0, 0))


@builds('rack-pdu')
def rack_pdu(m: Model):
    """An upright strip: mostly C13 outlets, a few larger C19, a breaker for each bank, a small meter."""
    w, h, d = m.w, m.h, m.d
    g = Geo().box('steel_black', (0, 0, -0.0060), (w, h, d - 0.006), bevel=0.0020)
    n = 0
    y, bank = 0.060, 0
    outlet13 = Geo().box('plastic_dark', (0, 0, 0), (0.0300, 0.0250, 0.0058), bevel=0.0010, skip='back').panel('void', (0, 0.0040, 0.0002), (0.0240, 0.0170))
    for x in (-0.006, 0, 0.006):
        outlet13.panel('steel_bright', (x, 0.0090 + (0.003 if x == 0 else 0), 0.0004), (0.0018, 0.0050))
    outlet19 = Geo().box('plastic_grey', (0, 0, 0), (0.0340, 0.0300, 0.0058), bevel=0.0010, skip='back').panel('void', (0, 0.0050, 0.0002), (0.0270, 0.0200))
    for x in (-0.007, 0, 0.007):
        outlet19.panel('steel_bright', (x, 0.0120, 0.0004), (0.0060, 0.0018))
    while bank < 6:
        g.panel(('touch_blue', 'touch_wine', 'touch_green')[bank % 3], (0, y - 0.0080, -0.0058), (0.0360, 0.0040))  # which phase feeds this bank
        for k in range(6):
            g.add(outlet13, (0, y, -0.0002)).port(f'out{n}', 'power', (0, y + 0.0125, 0))
            n, y = n + 1, y + 0.0290
        g.add(outlet19, (0, y + 0.002, -0.0002)).port(f'out{n}', 'power', (0, y + 0.017, 0))
        n, y = n + 1, y + 0.0390
        g.box('plastic_light', (0, y, -0.0030), (0.0260, 0.0200, 0.0030), bevel=0.0006, skip='back').box('plastic_black', (0, y + 0.0060, -0.0002), (0.0080, 0.0090, 0.0030), skip='back')
        y, bank = y + 0.0380, bank + 1
        if bank == 3:
            g.box('plastic_black', (0, y, -0.0020), (0.0460, 0.1000, 0.0040), bevel=0.0010, skip='back').panel('lcd', (0, y + 0.0520, -0.0018), (0.0320, 0.0360))
            g.add(cage('rj45'), (0, y + 0.0120, 0.0)).port('mgmt', 'mgmt', (0, y + 0.0187, 0))
            y += 0.1220
    g.box('steel_bright', (0, 0.0100, -0.0040), (0.0300, 0.0240, 0.0020), skip='back').cylinder('cable_black', (0, 0.0220, 0), 0.0090, 0.0050, 'z', 12)
    m.part('strip', 'psu', 'Power strip with metered outlets', g, ports='')


@builds('patch-panel-1u')
def patch_panel(m: Model):
    """Forty-eight duplex fibre positions: a fixed meeting point, so that machines can move without pulling new cable."""
    h, d = m.h, m.d
    st = style('generic') | dict(body='steel_black')
    g = ears(st, h).add(tray(st, h, d, rail=False))
    g.box('steel_black', (0, h - 0.0012, -0.020), (BODY_W, 0.0012, d - REAR_LIP - 0.020))
    face = sheet(Geo(), 'steel_black', (0, 0, -0.0160), (0.4400, h - 0.0006), [((k - 1.5) * 0.1050, 0.0060, 0.0985, 0.0310) for k in range(4)])
    face.box('steel_bright', (0, 0, 0), (0.4380, 0.0030, 0.0160), bevel=0.0006)
    g.add(face)
    rear_wall(g, 'steel_black', -(d - REAR_LIP) + 0.001, h - 0.002, [(s * 0.150, 0.010, 0.060, 0.020) for s in (-1, 1)])
    for s in (-1, 1):  # trunk cables enter through glands
        g.cylinder('cable_aqua', (s * 0.150, 0.0200, -(d - 0.024)), 0.0065, 0.0240, 'z', 10, caps='far').cylinder('plastic_black', (s * 0.150, 0.0200, -(d - 0.016)), 0.0100, 0.0100, 'z', 10)
    m.part('panel', 'chassis', 'Panel', g)
    cassette = Geo().box('plastic_dark', (0, 0, -0.0030), (0.0975, 0.0300, 0.0500), bevel=0.0006)
    for r in range(2):
        for c in range(6):
            x, y = (c - 2.5) * 0.0158, 0.0025 + (1 - r) * 0.0135
            cassette.box('cable_aqua', (x, y, 0), (0.0136, 0.0110, 0.0032), bevel=0.0004, skip='back')
            for s in (-1, 1):
                cassette.panel('void', (x + s * 0.0032, y + 0.0028, 0.0002), (0.0046, 0.0052))
            cassette.port(f'{r * 6 + c + 1}', 'fc', (x, y + 0.0055, 0.0002))
    for k in range(4):
        m.part(f'cassette-{k + 1}', 'optics', f'Fibre cassette {k + 1} of 4, 12 duplex positions', cassette, ((k - 1.5) * 0.1050, 0.0065, -0.0125), (0, 0, 0.14), ports=f'c{k + 1}-')


@builds('kvm-1u')
def kvm(m: Model):
    """Screen folded onto a keyboard, in a drawer that pulls out when someone needs to stand at the rack."""
    st, h, d = style('generic') | dict(body='steel_black', perf='perf_slate'), m.h, m.d
    case = ears(st, h).add(tray(st, h, d))
    rear_wall(case, 'steel_black', -(d - REAR_LIP) + 0.001, h - 0.002, [])
    back = Geo().add(inlet('c14'), (-0.180, 0.0070, 0.0036), prefix='ac-')
    for k in range(4):
        back.add(cage('rj45'), (0.050 + 0.018 * k, 0.0140, 0.0030)).port(f'pc{k}', 'mgmt', (0.050 + 0.018 * k, 0.0207, 0.0030))
    back.add(cage('usb'), (0.010, 0.0160, 0.0030)).add(cage('video'), (-0.030, 0.0140, 0.0030)).add(inlet('c14'), (-0.130, 0.0070, 0.0036), prefix='ac2-')
    case.add(back, (0, 0, -(d - REAR_LIP) - 0.0004), turn=180)
    for s in (-1, 1):  # cable arm brackets
        case.box('steel_bright', (s * 0.2120, 0.0100, -(d - REAR_LIP)), (0.0100, 0.0220, REAR_LIP), bevel=0.0010, skip='front')
    m.part('chassis', 'chassis', 'Drawer housing with console switch', case, ports='')
    m.part('cover', 'chassis', 'Top cover', lid(st, h, d, latch=False), explode=(0, 0.42, 0))
    drawer = Geo().box('steel_charcoal', (0, 0.0035, -0.012), (0.4200, 0.0040, 0.440))
    drawer.box('steel_black', (0, 0.0008, -0.0040), (0.4820, h - 0.0016, 0.0080), bevel=0.0020)
    drawer.box('plastic_dark', (0, 0.0130, 0), (0.1600, 0.0160, 0.0060), bevel=0.0018, skip='back').panel('led_green', (0.200, 0.020, -0.0038), (0.004, 0.003))
    drawer.box('plastic_dark', (0, 0.0076, -0.060), (0.4100, 0.0060, 0.190), bevel=0.002)
    drawer.panel('keyboard', (-0.045, 0.0138, -0.074), (0.285, 0.114), 'top').panel('plastic_black', (0.150, 0.0138, -0.090), (0.080, 0.064), 'top')
    m.part('drawer', 'management', 'Keyboard and touch pad', drawer, (0, 0, 0), (0, 0, 0.42))
    screen = Geo().box('plastic_black', (0, 0, 0), (0.4100, 0.0100, 0.300), bevel=0.0030).panel('screen', (0, 0.0101, -0.018), (0.370, 0.232), 'top', fit=True)
    m.part('screen', 'management', 'Screen, folded down', screen, (0, 0.0260, -0.060), (0, 0.20, 0.42), inside=True)


@builds('blank-1u')
def blank(m: Model):
    h, d = m.h, m.d
    g = Geo().box('steel_black', (0, 0.0004, -0.0040), (RACK_W, h - 0.0008, 0.0030), bevel=0.0010)
    for y in (0.0004, h - 0.0016):
        g.box('steel_black', (0, y, -0.0065), (0.4420, 0.0012, d - 0.0065))
    for s in (-1, 1):
        for y in (0.0080, h - 0.0080):
            g.cylinder('steel_bright', (s * 0.2330, y, 0), 0.0045, 0.0042, 'z', 10, caps='near').panel('void', (s * 0.2330, y - 0.0005, 0.0002), (0.0050, 0.0010))
    for k in range(3):
        g.box('steel_black', (0, 0.0100 + k * 0.0100, -0.0032), (0.380, 0.0030, 0.0010), bevel=0.0004, skip='back')
    g.box('steel_black', (0, 0, -0.0180), (0.200, h, 0.0020))
    m.part('panel', 'chassis', 'Blanking panel: stops hot air returning to the front', g)


# ---------------------------------------------------------------- cooling

def cabinet_box(w, h, d, mat, *, base='steel_black', z=-0.030, roof=True, back=True) -> Geo:
    """Folded steel cabinet without its front: base plinth, back, sides, roof."""
    g, t = Geo(), 0.0020
    g.box(base, (0, 0, z - 0.020), (w - 0.040, 0.080, d + z - 0.040), skip='under')
    g.box(mat, (0, 0.080, z), (w, 0.030, d + z), bevel=0.003)
    for s in (-1, 1):
        g.box(mat, (s * (w / 2 - t / 2), 0.110, z), (t, h - 0.130, d + z))
        g.box(mat, (s * (w / 2 - 0.020), 0.110, z), (0.036, h - 0.130, 0.040), skip='top under')
    if back:
        g.box(mat, (0, 0.110, -d + t), (w - 2 * t, h - 0.130, t))
    if roof:
        g.box(mat, (0, h - 0.0200, z), (w, 0.0200, d + z), bevel=0.003)
    return g


def door_leaf(w, h, y, mat, *, hinge=1, vent=None, st=ST, t=0.028) -> Geo:
    g = Geo().box(mat, (0, y, -0.002), (w - 0.004, h, t), bevel=0.0040)
    g.box('plastic_black', (hinge * (w / 2 - 0.040), y + h * 0.52, 0), (0.0220, 0.130, 0.0030), bevel=0.001, skip='back').panel(st['touch'], (hinge * (w / 2 - 0.040), y + h * 0.52 + 0.100, 0.0002), (0.010, 0.020))
    if vent:
        kind, y0, y1 = vent
        g.panel(kind, (0, y0, -0.0018), (w - 0.080, y1 - y0))
    return g


@builds('crac')
def crac(m: Model):
    """Warm room air is drawn in at the top, through filters and a chilled coil, and pushed down under the floor."""
    w, h, d = m.w, m.h, m.d
    body = cabinet_box(w, h, d, 'paint_white', roof=False)
    for s in (-1, 1):
        body.box('paint_white', (s * (w / 2 - 0.030), h - 0.020, -0.030), (0.060, 0.020, d - 0.030), bevel=0.003)
    for z in (-0.030, -(d - 0.060)):
        body.box('paint_white', (0, h - 0.020, z), (w - 0.120, 0.020, 0.060), skip='left right')
    body.box('steel_galv', (0, 0.620, -0.040), (w - 0.010, 0.0040, d - 0.060))
    for k in range(3):
        body.panel('void', (0.58 * (k - 1), 0.1104, -0.230), (0.440, 0.440), 'top')
    m.part('cabinet', 'chassis', 'Cabinet', body)
    lw = w / 3
    for k in range(3):
        leaf = door_leaf(lw, h - 0.115, 0.108, 'paint_white', hinge=1 if k < 2 else -1)
        if k == 1:
            leaf.box('plastic_black', (0, 1.420, 0), (0.260, 0.190, 0.0030), bevel=0.001, skip='back').panel('screen', (0, 1.440, 0.0001), (0.220, 0.150), fit=True)
        m.part(f'panel-{k + 1}', 'management' if k == 1 else 'chassis', ('Left', 'Middle', 'Right')[k] + ' access panel' + (' with controls' if k == 1 else ''), leaf, ((k - 1) * lw, 0, 0), ((k - 1) * 0.30, 0, 0.90))
    grille = Geo().panel('louvre_white', (0, 0, 0), (w - 0.122, d - 0.152), 'top')
    m.part('grille', 'chassis', 'Return air grille', grille.box('steel_galv', (0, -0.004, 0), (w - 0.122, 0.0030, d - 0.152)), (0, h - 0.0100, -0.091), (0, 0.45, 0))
    filters = Geo()
    for k in range(6):
        x = (k - 2.5) * (w - 0.10) / 6
        filters.box('plastic_light', (x, 0, 0), ((w - 0.10) / 6 - 0.008, 0.050, d - 0.170), bevel=0.002).panel('louvre_white', (x, 0.0502, -0.012), ((w - 0.10) / 6 - 0.034, d - 0.194), 'top')
    m.part('filters', 'cooling', 'Air filters', filters, (0, h - 0.120, -0.095), (0, 0.28, 0), inside=True)
    coil = Geo()  # an A-shaped coil gives the air more surface to pass through
    for s in (-1, 1):
        z0, z1, y0, y1 = -0.445 + s * 0.035, -0.445 + s * 0.330, 1.760, 0.720
        n = ((y0 - y1) * s, abs(z1 - z0))
        ln = math.hypot(*n)
        nn = (0, n[1] / ln, n[0] / ln)
        ww = w - 0.130
        out = [(-ww / 2, y1, z1), (ww / 2, y1, z1), (ww / 2, y0, z0), (-ww / 2, y0, z0)]
        lg = math.hypot(y0 - y1, z1 - z0)
        uv = [(0, 0), (ww, 0), (ww, lg), (0, lg)]
        coil.face('coil', out, [nn] * 4, uv)
        thick = [(x, y - nn[1] * 0.060, z - nn[2] * 0.060) for x, y, z in out]
        coil.face('coil', thick, [tuple(-v for v in nn)] * 4, uv)
        for sx, a, b in ((-1, 0, 3), (1, 1, 2)):
            coil.face('steel_galv', [out[a], out[b], thick[b], thick[a]], [(sx, 0, 0)] * 4)
    for y, mat in ((0.760, 'cable_blue'), (0.840, 'pipe_red')):
        coil.tube(mat, [(w / 2 - 0.060, 0.130, -0.700), (w / 2 - 0.060, y, -0.700), (w / 2 - 0.060, y, -0.560)], 0.026, 10)
    coil.box('steel_bright', (0, 0.640, -0.060), (w - 0.130, 0.030, d - 0.110), bevel=0.004)
    m.part('coil', 'cooling', 'Chilled water coil, with its drip tray', coil, explode=(0, 0.0, 0.60), inside=True)
    blower = Geo().box('steel_galv', (0, 0.0, 0), (0.500, 0.030, 0.500), bevel=0.003).box('steel_galv', (0, 0.410, 0), (0.500, 0.020, 0.500), bevel=0.003)
    for sx in (-1, 1):
        for z in (0, -0.470):
            blower.box('steel_galv', (sx * 0.235, 0.030, z), (0.030, 0.380, 0.030), skip='top under')
    blower.cylinder('plastic_dark', (0, 0.270, -0.250), 0.210, 0.012, 'y', 28).cylinder('plastic_dark', (0, 0.110, -0.250), 0.210, 0.012, 'y', 28)
    for k in range(9):
        a = math.tau * k / 9
        x0, z0, x1, z1 = 0.110 * math.cos(a), 0.110 * math.sin(a), 0.205 * math.cos(a + 0.55), 0.205 * math.sin(a + 0.55)
        nx, nz = -(z1 - z0), x1 - x0
        ln = math.hypot(nx, nz)
        blower.face('fan_blade', [(x0, 0.110, -0.250 + z0), (x1, 0.110, -0.250 + z1), (x1, 0.260, -0.250 + z1), (x0, 0.260, -0.250 + z0)], [(nx / ln, 0, nz / ln)] * 4)
    blower.cylinder('steel_graphite', (0, 0.400, -0.250), 0.085, 0.140, 'y', 18)
    lay_out(m, 'fan', 'fan', 'Fan', '', blower, [((k - 1) * 0.580, 0.125, -0.180) for k in range(3)], explode=(0, 0, 0.75), inside=True)
    electric = Geo().box('plastic_light', (0, 0, 0), (0.440, 0.560, 0.090), bevel=0.004).box('plastic_dark', (0, 0.390, 0.012), (0.360, 0.070, 0.012), skip='back')
    for k in range(9):
        electric.box('plastic_light', (-0.140 + 0.035 * k, 0.400, 0.018), (0.026, 0.048, 0.008), skip='back').panel('void', (-0.140 + 0.035 * k, 0.420, 0.0182), (0.010, 0.014))
    electric.box('pcb', (0, 0.110, 0.004), (0.320, 0.200, 0.004), skip='back')
    m.part('controls', 'management', 'Controller and breakers', electric, (0, 1.180, -0.050), (0, 0.10, 0.55), inside=True)
    foot(m, w, d, [('power1', 'power', 0.72), ('power2', 'power', -0.72), ('mgmt0', 'mgmt', 0.0)], 'paint_grey', 0.160)


def foot(m: Model, w, d, ports, mat, y, label='Cable entry'):
    """A cover plate at the foot of the rear, where power and control cables enter."""
    g = Geo()
    for pid, kind, x in ports:
        g.box(mat, (-x, y - 0.045, 0), (0.110, 0.090, 0.0016), bevel=0.0005, skip='back')
        r = 0.026 if kind == 'power' else 0.012
        g.cylinder('plastic_black', (-x, y, 0.0060), r, 0.0044, 'z', 14).disc('void', (-x, y, 0.0062), r * 0.62, seg=12)
        m.port(pid, kind, (x, y, -d))
    m.part('cable-entry', 'other', label, g, (0, 0, -d + 0.0062), (0, 0, -0.20), 180)


@builds('in-row-cooler')
def in_row(m: Model):
    """Takes hot air straight from behind the racks and returns it cold to the aisle in front."""
    w, h, d = m.w, m.h, m.d
    body = cabinet_box(w, h, d - 0.034, 'steel_charcoal', z=-0.034, back=False)
    m.part('cabinet', 'chassis', 'Cabinet', body)
    front = perforated_door(w - 0.004, h - 0.070, ST['touch'], y=0.055)
    front.box('plastic_black', (0, 1.380, 0.0), (0.130, 0.170, 0.0070), bevel=0.0015, skip='back').panel('screen', (0, 1.410, 0.0002), (0.108, 0.110), fit=True)
    m.part('door-front', 'chassis', 'Front door with controls', shift_back(front), explode=(-0.42, 0, 0.45))
    lay_out(m, 'fan', 'fan', 'Fan', '', fan(0.250, 0.205, 0.110, ST, seg=26, frame='plastic_dark'), [(0, 1.690 - 0.210 * k, -0.075) for k in range(8)], explode=(0, 0, 0.45), inside=True)
    coil = Geo().box('coil', (0, 0.230, -0.360), (0.250, 1.660, 0.130), top='steel_galv', under='steel_galv', left='steel_galv', right='steel_galv')
    coil.box('steel_bright', (0, 0.150, -0.330), (0.270, 0.030, 0.200), bevel=0.004)
    m.part('coil', 'cooling', 'Chilled water coil, with its drip tray', coil, explode=(0.55, 0, 0), inside=True)
    pipes = Geo()
    for x, y, mat in ((-0.070, 0.420, 'cable_blue'), (0.070, 1.700, 'pipe_red')):
        pipes.tube(mat, [(x, 0.120, -0.640), (x, y, -0.640), (x, y, -0.490)], 0.020, 10)
        pipes.box('nickel', (x, 0.330, -0.610), (0.052, 0.070, 0.060), bevel=0.004).cylinder(ST['hot'], (x, 0.420, -0.640), 0.030, 0.012, 'y', 12)
    m.part('pipes', 'cooling', 'Water pipes and control valve', pipes, explode=(0.80, 0, -0.10), inside=True)
    filters = Geo()
    for k in range(3):
        filters.box('plastic_light', (0, 0.160 + 0.590 * k, 0), (0.264, 0.580, 0.040), bevel=0.002).panel('louvre_white', (0, 0.176 + 0.590 * k, -0.0402), (0.236, 0.548), 'back')
    m.part('filters', 'cooling', 'Air filters', filters, (0, 0, -0.920), (0.55, 0, -0.20), inside=True)
    rear = perforated_door(w - 0.004, h - 0.190, ST['touch'], y=0.175)
    m.part('door-rear', 'chassis', 'Rear door, where hot air enters', rear, (0, 0, -d), (0, 0, -0.55), 180)
    foot(m, w, d, [('power1', 'power', 0.070), ('power2', 'power', -0.070), ('mgmt0', 'mgmt', 0.0)], 'steel_black', 0.115)


def shift_back(g: Geo) -> Geo:
    """Move a finished shape so its furthest point forward is z = 0."""
    return Geo().add(g, (0, 0, -max(p[2] for p in g.pts)))


@builds('rear-door-cooler')
def rear_door(m: Model):
    """A coil in the shape of a rack's rear door. The servers' own fans push their hot air through it."""
    w, h, d = m.w, m.h, m.d
    body = Geo()
    for s in (-1, 1):
        body.box('steel_charcoal', (s * (w / 2 - 0.030), 0.020, -0.010), (0.060, h - 0.020, d - 0.044), bevel=0.004)
    for y in (0.020, h - 0.060):
        body.box('steel_charcoal', (0, y, -0.0104), (w - 0.120, 0.060, d - 0.0450), skip='left right')
    for y in (0.300, 1.000, 1.700):
        body.cylinder('steel_bright', (w / 2 - 0.012, y + 0.080, -0.0060), 0.0060, 0.080, 'y', 10)
    body.box('steel_bright', (0, 0, -0.060), (w - 0.140, 0.0200, 0.060), bevel=0.003)
    body.panel('perf_door', (0, 0.080, -0.0120), (w - 0.120, h - 0.140))
    body.box('steel_charcoal', (0, h * 0.5, 0), (w - 0.120, 0.040, 0.0110), skip='left right back')
    m.part('frame', 'chassis', 'Door frame and hinges', body)
    coil = Geo().box('coil', (0, 0.085, -0.040), (w - 0.128, h - 0.150, 0.080), top='steel_galv', under='steel_galv', left='steel_galv', right='steel_galv')
    m.part('coil', 'cooling', 'Chilled water coil', coil, explode=(0, 0, -0.35), inside=True)
    hoses = Geo()
    for z, mat in ((-0.050, 'cable_blue'), (-0.110, 'pipe_red')):
        hoses.tube(mat, [(w / 2 - 0.090, 0.180, z), (w / 2 - 0.090, 0.055, z), (w / 2 - 0.150, 0.012 + 0.018, z)], 0.0140, 10)
        hoses.cylinder('nickel', (w / 2 - 0.090, 0.230, z), 0.0190, 0.050, 'y', 12)
    m.part('hoses', 'cooling', 'Flexible water hoses', hoses, explode=(0.30, 0, 0), inside=True)
    skin = perforated_door(w - 0.004, h - 0.022, ST['touch'], y=0.020, t=0.030)
    m.part('skin', 'chassis', 'Outer door skin', skin, (0, 0, -d), (0, 0, -0.65), 180)
    m.port('mgmt0', 'mgmt', (-0.20, 0.050, -d + 0.003))
    m.port('power0', 'power', (-0.24, 0.050, -d + 0.003))


# ---------------------------------------------------------------- power

@builds('ups')
def ups(m: Model):
    """Left cabinet turns mains into battery power and back; right cabinet holds the batteries that carry the load meanwhile."""
    w, h, d = m.w, m.h, m.d
    half = w / 2
    for side, s in (('power', -1), ('battery', 1)):
        g = cabinet_box(half - 0.0004, h, d, 'paint_grey', z=-0.032)
        for k in range(2):
            g.box('plastic_black', ((k - 0.5) * 0.270, h - 0.0205, -0.250), (0.230, 0.0204, 0.400), skip='under left right front back')
        m.part(f'{side}-cabinet', 'chassis', 'UPS cabinet' if s < 0 else 'Battery cabinet', g, (s * half / 2, 0, 0))
    door = door_leaf(half - 0.002, h - 0.105, 0.100, 'steel_charcoal', vent=('hex_graphite', 0.180, 1.150))
    door.box('plastic_black', (0, 1.340, 0), (0.300, 0.230, 0.0030), bevel=0.001, skip='back').panel('screen', (0, 1.364, 0.0001), (0.250, 0.180), fit=True)
    m.part('power-door', 'management', 'UPS door with touch screen', door, (-half / 2, 0, 0), (-0.75, 0, 0.55))
    m.part('battery-door', 'chassis', 'Battery cabinet door', door_leaf(half - 0.002, h - 0.105, 0.100, 'steel_charcoal', hinge=-1, vent=('hex_graphite', 0.180, 1.150)), (half / 2, 0, 0), (0.75, 0, 0.55))
    module = Geo().box('steel_galv', (0, 0, -0.012), (0.480, 0.172, 0.640), bevel=0.001).panel('perf_steel', (0, 0.004, -0.0118), (0.470, 0.164))
    for k in range(3):
        module.add(fan(0.130, 0.130, 0.010, ST, seg=18, tab=False, rear=False), ((k - 1) * 0.140, 0.032, -0.0020))
    for s in (-1, 1):
        module.box('steel_bright', (s * 0.225, 0.030, 0), (0.012, 0.110, 0.012), bevel=0.002, skip='back')
    module.panel('led_green', (0, 0.012, -0.0116), (0.030, 0.006)).box(ST['hot'], (0.120, 0.008, -0.004), (0.050, 0.014, 0.008), bevel=0.0015, skip='back')
    lay_out(m, 'module', 'psu', 'Power module', '', module, [(-half / 2, 1.520 - 0.185 * k, -0.060) for k in range(5)], explode=(0, 0, 0.62), inside=True, tail=': one can fail and the rest carry the load')
    bypass = Geo().box('steel_galv', (0, 0, -0.012), (0.480, 0.240, 0.500), bevel=0.001)
    for k in range(3):
        bypass.box('plastic_black', ((k - 1) * 0.145, 0.060, 0), (0.105, 0.150, 0.014), bevel=0.003, skip='back').box('plastic_light', ((k - 1) * 0.145, 0.112, 0.022), (0.026, 0.050, 0.024), bevel=0.003, skip='back')
        bypass.panel(('led_green', 'led_amber', 'led_blue')[k], ((k - 1) * 0.145, 0.220, -0.0118), (0.012, 0.008))
    m.part('bypass', 'psu', 'Bypass switches: feed the room directly while the UPS is serviced', bypass, (-half / 2, 0.500, -0.070), (0, 0, 0.62), inside=True)
    tray_ = Geo().box('steel_galv', (0, 0, 0), (0.560, 0.006, 0.680), skip='')
    for x in range(4):
        for z in range(3):
            tray_.box('plastic_dark', ((x - 1.5) * 0.134, 0.006, -0.020 - 0.220 * z), (0.126, 0.170, 0.205), bevel=0.003)
            for s, c in ((-1, 'touch_wine'), (1, 'plastic_black')):
                tray_.cylinder(c, ((x - 1.5) * 0.134 + s * 0.035, 0.184, -0.050 - 0.220 * z), 0.010, 0.008, 'y', 8, caps='near')
            if x < 3:
                tray_.box('copper', ((x - 1) * 0.134, 0.184, -0.044 - 0.220 * z), (0.066, 0.003, 0.012), skip='under')
    lay_out(m, 'battery', 'battery', 'Battery shelf', '', tray_, [(half / 2, 0.150 + 0.262 * k, -0.080) for k in range(6)], explode=(0, 0, 0.70), inside=True, tail=', 12 blocks')
    breaker = Geo().box('plastic_black', (0, 0, 0), (0.200, 0.110, 0.060), bevel=0.004).box('plastic_light', (0, 0.035, 0.020), (0.030, 0.050, 0.020), bevel=0.003, skip='back')
    m.part('battery-breaker', 'psu', 'Battery breaker', breaker, (half / 2, 1.735, -0.090), (0, 0, 0.85), inside=True)
    foot(m, w, d, [('power1', 'power', 0.450), ('power2', 'power', 0.150), ('power3', 'power', -0.150), ('mgmt0', 'mgmt', -0.450)], 'paint_grey', 0.190)


@builds('floor-pdu')
def floor_pdu(m: Model):
    """A transformer below, a main breaker, and two columns of branch breakers, one for each rack circuit."""
    w, h, d = m.w, m.h, m.d
    body = cabinet_box(w, h, d, 'paint_grey', z=-0.032)
    for k in range(3):
        body.box('plastic_black', ((k - 1) * 0.270, h - 0.0205, -0.160), (0.220, 0.0204, 0.460), skip='under left right front back')
    m.part('cabinet', 'chassis', 'Cabinet', body)
    half = w / 2
    for k, s in enumerate((-1, 1)):
        leaf = door_leaf(half, h - 0.105, 0.100, 'paint_grey', hinge=-s, vent=('louvre_white', 0.170, 0.620))
        if s < 0:
            leaf.box('plastic_black', (0, 1.400, 0), (0.240, 0.180, 0.0030), bevel=0.001, skip='back').panel('screen', (0, 1.418, 0.0001), (0.204, 0.144), fit=True)
        m.part(f'door-{k + 1}', 'management' if s < 0 else 'chassis', 'Left door with power meter' if s < 0 else 'Right door', leaf, (s * half / 2, 0, 0), (s * 0.60, 0, 0.50))
    core = Geo()
    for y in (0.140, 0.560):
        core.box('steel_graphite', (0, y, -0.280), (0.740, 0.090, 0.180), bevel=0.004)
    for k in range(3):
        x = (k - 1) * 0.240
        core.box('steel_graphite', (x, 0.230, -0.310), (0.080, 0.330, 0.120), skip='top under')
        core.cylinder('copper', (x, 0.545, -0.370), 0.108, 0.300, 'y', 24).cylinder('plastic_light', (x, 0.552, -0.370), 0.114, 0.012, 'y', 24).cylinder('plastic_light', (x, 0.252, -0.370), 0.114, 0.012, 'y', 24)
        core.box('copper', (x, 0.640, -0.270), (0.030, 0.120, 0.005))
    m.part('transformer', 'psu', 'Isolation transformer, three phases', core, explode=(0, 0, 0.80), inside=True)
    main = Geo().box('plastic_black', (0, 0, 0), (0.300, 0.200, 0.100), bevel=0.005).box('plastic_light', (0, 0.070, 0.036), (0.040, 0.070, 0.036), bevel=0.004, skip='back').panel('label', (-0.090, 0.150, 0.0003), (0.080, 0.030), fit=True)
    m.part('main-breaker', 'psu', 'Main breaker', main, (0, 0.800, -0.110), (0, 0, 0.70), inside=True)
    panel = Geo().box('plastic_light', (0, 0, 0), (0.360, 0.700, 0.080), bevel=0.004).box('steel_graphite', (0, 0.030, 0.0010), (0.200, 0.640, 0.002), skip='back')
    for r in range(21):
        for s in (-1, 1):
            y = 0.036 + 0.030 * r
            panel.box('plastic_black', (s * 0.048, y, 0.016), (0.088, 0.027, 0.015), skip='back').box('plastic_light', (s * 0.020, y + 0.008, 0.024), (0.018, 0.011, 0.008), skip='back')
    lay_out(m, 'breakers', 'psu', 'Branch breaker panel', '', panel, [(s * 0.205, 1.080, -0.110) for s in (-1, 1)], explode=(0, 0, 0.62), inside=True, tail=', 42 circuits')
    foot(m, w, d, [('power1', 'power', 0.300), ('power2', 'power', -0.300), ('mgmt0', 'mgmt', 0.0)], 'paint_grey', 0.190)


@builds('generator')
def generator(m: Model):
    """Diesel engine and alternator in a weatherproof housing, standing on its own fuel tank."""
    w, h, d = m.w, m.h, m.d
    tank_h, mat = 0.360, 'paint_sand'
    tank = Geo().box('steel_graphite', (0, 0.060, -0.020), (w - 0.040, tank_h - 0.060, d - 0.040), bevel=0.010)
    for s in (-1, 1):
        tank.box('steel_black', (s * (w / 2 - 0.110), 0, -0.120), (0.180, 0.060, d - 0.240))
        for z in (-0.80, -(d - 0.80)):
            tank.box('void', (s * (w / 2 - 0.0195), 0.140, z + 0.150), (0.0010, 0.110, 0.300), skip='left' if s > 0 else 'right')
    tank.cylinder('steel_bright', (w / 2 - 0.180, tank_h + 0.050, -(d - 0.260)), 0.040, 0.055, 'y', 14)
    m.part('tank', 'battery', 'Base fuel tank: hours of running time', tank)
    y0, hh = tank_h, h - tank_h
    roof = Geo().box(mat, (0, h - 0.060, 0), (w, 0.060, d), bevel=0.012)
    m.part('roof', 'chassis', 'Roof', roof, explode=(0, 0.90, 0))
    front = Geo().box(mat, (0, y0, -0.006), (w - 0.012, hh - 0.062, 0.040), bevel=0.006).panel('louvre_white', (0, y0 + 0.200, -0.0055), (w - 0.260, hh - 0.460))
    front.frame(mat, (0, y0 + 0.180, 0), (w - 0.220, hh - 0.420, 0.006), 0.022)
    m.part('front', 'chassis', 'Front wall, where the radiator blows out', front, explode=(0, 0, 0.90))
    back = Geo().box(mat, (0, y0, -0.006), (w - 0.012, hh - 0.062, 0.040), bevel=0.006).panel('louvre_white', (-0.330, y0 + 0.200, -0.0055), (0.640, hh - 0.460))
    back.box('steel_graphite', (0.420, y0 + 0.760, 0), (0.480, 0.600, 0.006), bevel=0.002, skip='back').panel('screen', (0.420, y0 + 1.080, 0.0002), (0.300, 0.190), fit=True)
    for k in range(4):
        back.disc(('led_green', 'led_amber', 'touch_wine', 'plastic_light')[k], (0.300 + 0.080 * k, y0 + 0.960, 0.0003), 0.018, seg=14)
    m.part('rear', 'management', 'Rear wall with control panel', back, (0, 0, -d), (0, 0, -0.90), 180)
    leaves = 4
    lw = (d - 0.100) / leaves
    for s in (-1, 1):
        side = Geo()
        for k in range(leaves):
            z = -0.050 - k * lw
            side.box(mat, (0, 0, z - 0.006), (0.040, hh - 0.064, lw - 0.012), bevel=0.006)
            side.panel('louvre_white' if k in (0, 3) else mat, (0.0202, 0.200, z - lw / 2), (lw - 0.200, 0.900), 'right')
            side.box('plastic_black', (0.0215, 0.900, z - lw + 0.150), (0.0050, 0.050, 0.120), bevel=0.002, skip='left')
            for yy in (0.150, 1.500):
                side.box('steel_bright', (0.0210, yy, z - 0.012), (0.0040, 0.100, 0.024), skip='left')
        m.part(f'side-{"left" if s < 0 else "right"}', 'chassis', f'{"Left" if s < 0 else "Right"} doors, four leaves', side if s > 0 else Geo().add(side, (0, 0, -d), turn=180), (s * (w / 2 - 0.0240), y0, 0), (s * 1.10, 0, 0))
    m_z = -1.150
    eng = Geo()
    eng.box('paint_green', (0, 0.560, m_z), (0.480, 0.420, 1.350), bevel=0.020).box('steel_black', (0, 0.440, m_z - 0.060), (0.360, 0.120, 1.200), bevel=0.020)
    for s in (-1, 1):  # two banks of cylinders
        for k in range(6):
            eng.box('steel_graphite', (s * 0.200, 0.960, m_z - 0.060 - 0.212 * k), (0.240, 0.170, 0.180), bevel=0.014)
        eng.cylinder('pipe_red', (s * 0.355, 1.040, m_z - 0.040), 0.045, 1.240, 'z', 12)
        eng.cylinder('steel_bright', (s * 0.300, 1.330, m_z - 0.420), 0.110, 0.160, 'z', 18).cylinder('steel_graphite', (s * 0.300, 1.330, m_z - 0.180), 0.130, 0.220, 'z', 18)
        eng.cylinder('plastic_light', (s * 0.300, 0.840, m_z - 0.400), 0.050, 0.220, 'y', 12)
    eng.box('aluminium', (0, 1.000, m_z - 0.100), (0.150, 0.200, 1.080), bevel=0.016)
    eng.cylinder('steel_graphite', (0, 0.760, m_z + 0.110), 0.150, 0.110, 'z', 20).cylinder('rubber', (0, 0.760, m_z + 0.060), 0.165, 0.030, 'z', 20)
    m.part('engine', 'other', 'Diesel engine, two banks of six cylinders, turbocharged', eng, explode=(0, 0.35, 0), inside=True)
    rad = Geo().box('steel_graphite', (0, y0 + 0.030, -0.420), (1.300, 1.500, 0.060), bevel=0.010).panel('coil', (0, y0 + 0.130, -0.4198), (1.160, 1.300))
    rad.box('steel_graphite', (0, y0 + 1.530, -0.390), (1.240, 0.110, 0.130), bevel=0.016).cylinder('steel_bright', (0.300, y0 + 1.665, -0.450), 0.040, 0.030, 'y', 12)
    for k in range(8):
        a = math.tau * k / 8
        c, s_ = math.cos(a), math.sin(a)
        p = lambda r, t, z: (r * c - t * s_, y0 + 0.780 + r * s_ + t * c, z)
        rad.face('fan_blade', [p(0.120, -0.050, -0.640), p(0.560, -0.100, -0.660), p(0.560, 0.100, -0.580), p(0.120, 0.050, -0.600)], [(s_ * 0.35, -c * 0.35, 0.87)] * 4)
    rad.cylinder('steel_graphite', (0, y0 + 0.780, -0.580), 0.130, 0.090, 'z', 18).tube('rubber', [(0.420, y0 + 1.540, -0.500), (0.420, y0 + 1.540, -0.950), (0.200, 1.160, -1.200)], 0.036, 8)
    m.part('radiator', 'cooling', 'Radiator and fan', rad, explode=(0, 0, 0.55), inside=True)
    alt = Geo().cylinder('paint_green', (0, 0.800, -2.560), 0.360, 0.900, 'z', 28).cylinder('steel_graphite', (0, 0.800, -2.510), 0.330, 0.050, 'z', 28).cylinder('steel_graphite', (0, 0.800, -3.460), 0.300, 0.060, 'z', 28)
    alt.box('paint_green', (0, 1.130, -2.700), (0.460, 0.320, 0.560), bevel=0.014).panel('label', (0, 1.200, -2.6998), (0.180, 0.080), fit=True)
    for s in (-1, 1):
        alt.box('steel_black', (s * 0.240, 0.370, -2.640), (0.120, 0.120, 0.700), bevel=0.008)
    for k in range(10):
        a = math.tau * k / 10
        alt.disc('void', (0.200 * math.cos(a), 0.800 + 0.200 * math.sin(a), -3.5203), 0.040, 'back', 10)
    m.part('alternator', 'other', 'Alternator: turns the engine into electricity', alt, explode=(0, 0.35, -0.40), inside=True)
    silencer = Geo().cylinder('steel_galv', (0, 2.000, -1.300), 0.170, 1.500, 'z', 22).tube('steel_galv', [(0, 2.000, -2.790), (0, 2.000, -3.150), (0, 2.225, -3.150)], 0.070, 12)
    for s in (-1, 1):
        silencer.tube('steel_galv', [(s * 0.300, 1.330, -1.700), (s * 0.300, 1.760, -1.700), (s * 0.080, 1.940, -1.700)], 0.050, 10)
    m.part('silencer', 'other', 'Exhaust silencer', silencer, explode=(0, 0.60, 0), inside=True)
    batt = Geo()
    for k in range(2):
        batt.box('plastic_black', (0.500, tank_h + 0.010, -3.620 - 0.260 * k), (0.300, 0.220, 0.230), bevel=0.006).cylinder('touch_wine', (0.420, tank_h + 0.248, -3.680 - 0.260 * k), 0.016, 0.020, 'y', 10).cylinder('plastic_light', (0.580, tank_h + 0.248, -3.680 - 0.260 * k), 0.016, 0.020, 'y', 10)
    m.part('starter-batteries', 'battery', 'Starter batteries', batt, explode=(0, 0, -0.75), inside=True)
    breaker = Geo().box('paint_grey', (-0.420, 0.500, -3.700), (0.500, 1.000, 0.420), bevel=0.008).box('plastic_black', (-0.420, 0.900, -4.1198), (0.260, 0.300, 0.030), bevel=0.004, skip='front').box('plastic_light', (-0.420, 1.000, -4.1490), (0.040, 0.100, 0.040), bevel=0.004, skip='front')
    m.part('breaker', 'psu', 'Output breaker', breaker, explode=(0, 0, -0.60), inside=True)
    foot(m, w, d, [('power1', 'power', 0.500), ('power2', 'power', -0.500), ('mgmt0', 'mgmt', 0.0)], 'steel_black', 0.470)


# ---------------------------------------------------------------- devices nobody could identify

def unknown(m: Model):
    """A plain device: we know its height and that it takes power, and the model claims nothing more than that."""
    st, h, d = style('generic') | dict(bezel='plastic_grey', mesh='hex_graphite', cap='plastic_grey', touch='plastic_light', hot='plastic_light', latch='plastic_grey'), m.h, m.d
    rear = -(d - REAR_LIP)
    ph = min(h - 0.0060, 0.0790)
    pw = 0.0560 if ph < 0.05 else 0.0600
    supplies = [(s * 0.1850, 0.0028, -d) for s in (1, -1)]
    case = ears(st, h).add(tray(st, h, d))
    rear_wall(case, st['body'], rear + 0.001, h - 0.0020, [(x, 0.0022, pw + 0.001, ph + 0.001) for x, _, _ in supplies])
    if h > 0.05:
        case.panel(st['perf'], (0, h * 0.50, rear - 0.0004), (0.280, h * 0.38), 'back')
    lan = port_block('rj45', 4, 1, port_kind='eth', pitch=(0.0165, 0.0134))
    case.add(lan, (0.050, 0.0130, rear - 0.0022), turn=180, prefix='lan')
    case.add(Geo().add(cage('rj45')).port('0', 'mgmt', (0, 0.0067, 0)), (-0.030, 0.0130, rear - 0.0022), turn=180, prefix='mgmt')
    m.part('chassis', 'chassis', 'Chassis', case, ports='')
    m.part('cover', 'chassis', 'Top cover', lid(st, h, d, latch=False), explode=(0, 0.30 + h, 0))
    rows = max(1, round(h / 0.0889))
    front = end_caps(st, h, led=False).add(mesh_bezel(st, 0.4360, h, 0.0180, rows=rows, badge=False))
    front.box('plastic_light', (0, h * (0.25 if rows > 1 else 0.5) - min(0.0110, h * 0.28), -0.0030), (0.110, min(0.0220, h * 0.56), 0.0030), bevel=0.0008, skip='back')  # a blank name plate
    m.part('front', 'chassis', 'Front', front, explode=(0, 0, 0.30))
    m.part('inside', 'other', 'Contents not known: identify this device to see inside', Geo().box('plastic_grey', (0, 0, 0), (0.300, h - 0.012, d - 0.320), bevel=0.004), (0, 0.004, -0.080), (0, 0.12 + h * 0.4, 0), inside=True)
    lay_out(m, 'psu', 'psu', 'Power supply', '', psu(pw, ph, 0.180, st, upright=h > 0.05), supplies, explode=(0, 0, -0.26), turn=180, ports=lambda n: f'psu{n}-')


@builds('generic-1u', 'generic-2u', 'generic-4u')
def unknown_rackable(m: Model):
    unknown(m)


@builds('generic-floor')
def unknown_cabinet(m: Model):
    w, h, d = m.w, m.h, m.d
    m.part('cabinet', 'chassis', 'Cabinet', cabinet_box(w, h, d, 'paint_grey', z=-0.034))
    front = door_leaf(w, h - 0.085, 0.082, 'paint_grey', vent=('hex_graphite', 0.180, 0.900), t=0.030)
    front.box('plastic_light', (0, 1.420, 0), (0.200, 0.090, 0.0024), bevel=0.0008, skip='back')
    m.part('door-front', 'chassis', 'Front door', front, explode=(-0.80, 0, 0.45))
    m.part('inside', 'other', 'Contents not known: identify this device to see inside', Geo().box('plastic_grey', (0, 0, 0), (w - 0.120, h - 0.300, d - 0.260), bevel=0.010), (0, 0.140, -0.110), (0, 0, 0.40), inside=True)
    foot(m, w, d, [('power1', 'power', 0.200), ('power2', 'power', -0.200), ('eth0', 'eth', 0.060), ('mgmt0', 'mgmt', -0.060)], 'steel_black', 0.180)
